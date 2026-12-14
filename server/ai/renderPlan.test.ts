// @vitest-environment node
import { describe, expect, it } from "vitest";
import { RESERVATION_TTL_MS } from "./creditMath.js";
import { MAX_GARMENTS, OPENAI_EDITS_TIMEOUT_MS, RENDER_STYLE_VERSION } from "./openai.js";
import {
  GARMENT_READ_DEADLINE_MS,
  isStaleRender,
  needsDraw,
  parseRenderBody,
  parseRenderQuery,
  planGarments,
  redrawClaimKey,
  renderCacheKey,
  renderCost,
  renderRequestHash,
  RENDER_STORE_BUDGET_MS,
} from "./renderPlan.js";
import { RENDER_LEASE_MS } from "./renders.js";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const row = (n: number, category: string, withPhoto = true) => ({
  itemId: ID(n),
  category,
  photoId: withPhoto ? ID(100 + n) : null,
  driveFileId: withPhoto ? `drive${n}0000000000` : null,
});

describe("parseRenderBody", () => {
  it("valid body; ids lowercased and deduped", () => {
    expect(parseRenderBody({ itemIds: [ID(1), ID(2), ID(1)], characterId: "nu" })).toEqual({
      itemIds: [ID(1), ID(2)],
      characterId: "nu",
      redraw: false,
    });
    expect(parseRenderBody({ itemIds: [ID(3)], characterId: "nam", redraw: true })).toEqual({
      itemIds: [ID(3)],
      characterId: "nam",
      redraw: true,
    });
    expect(parseRenderBody({ itemIds: [ID(1).toUpperCase()], characterId: "nu" })?.itemIds).toEqual(
      [ID(1)],
    );
  });

  it("0 or 6 ids, non-uuid, extra key, unknown characterId, non-boolean redraw, non-object -> null", () => {
    const ok = { itemIds: [ID(1)], characterId: "nu" };
    const bad: unknown[] = [
      { ...ok, itemIds: [] },
      { ...ok, itemIds: [1, 2, 3, 4, 5, 6].map(ID) },
      { ...ok, itemIds: ["nope"] },
      { ...ok, itemIds: "x" },
      { ...ok, photoIds: [ID(1)] },
      { ...ok, driveFileId: "x" },
      { ...ok, characterId: "robot" },
      { ...ok, characterId: undefined },
      { ...ok, redraw: "yes" },
      { characterId: "nu" },
      { itemIds: [ID(1)] },
      null,
      [],
      "str",
      7,
    ];
    for (const b of bad) expect(parseRenderBody(b), JSON.stringify(b)).toBeNull();
  });
});

describe("planGarments", () => {
  it("T-040: top+bottom+outer+shoes+accessory -> 5 garments in order top,bottom,outer,shoes,accessory; notShown []", () => {
    const p = planGarments([
      row(1, "accessory"),
      row(2, "shoes"),
      row(3, "top"),
      row(4, "outer"),
      row(5, "bottom"),
    ])!;
    expect(p.garments.map((g) => [g.itemId, g.category])).toEqual([
      [ID(3), "top"],
      [ID(5), "bottom"],
      [ID(4), "outer"],
      [ID(2), "shoes"],
      [ID(1), "accessory"],
    ]);
    expect(p.notShown).toEqual([]);
  });

  it("T-040: top+bottom+shoes+accessory -> 4 garments, accessory last, notShown []", () => {
    const p = planGarments([
      row(1, "accessory"),
      row(2, "shoes"),
      row(3, "top"),
      row(4, "bottom"),
    ])!;
    expect(p.garments.map((g) => g.category)).toEqual(["top", "bottom", "shoes", "accessory"]);
    expect(p.notShown).toEqual([]);
  });

  it("T-040: accessory without a primary photo, or without a drive id -> notShown; dress+accessory(no photo) -> garments [dress]", () => {
    const p = planGarments([row(1, "top"), row(2, "bottom"), row(3, "accessory", false)])!;
    expect(p.garments.map((g) => g.category)).toEqual(["top", "bottom"]);
    expect(p.notShown).toEqual([ID(3)]);
    const noDrive = { ...row(3, "accessory"), driveFileId: null };
    expect(planGarments([row(1, "top"), row(2, "bottom"), noDrive])!.notShown).toEqual([ID(3)]);
    const d = planGarments([row(1, "dress"), row(2, "accessory", false)])!;
    expect(d.garments.map((g) => g.category)).toEqual(["dress"]);
    expect(d.notShown).toEqual([ID(2)]);
  });

  it("dress/set/ao_dai keep their own category; no primary photo or no drive id -> not shown; none left -> garments []", () => {
    for (const c of ["dress", "set", "ao_dai"]) {
      expect(planGarments([row(1, c)])!.garments.map((g) => g.category)).toEqual([c]);
    }
    const p = planGarments([row(1, "top"), row(2, "bottom", false), row(3, "shoes")])!;
    expect(p.garments.map((g) => g.itemId)).toEqual([ID(1), ID(3)]);
    expect(p.notShown).toEqual([ID(2)]);
    const noDrive = { ...row(1, "dress"), driveFileId: null };
    expect(planGarments([noDrive])).toEqual({ garments: [], notShown: [ID(1)] });
    expect(planGarments([row(1, "top", false), row(2, "bottom", false)])).toEqual({
      garments: [],
      notShown: [ID(1), ID(2)],
    });
  });

  it("planGarments: garment keys are exactly itemId, photoId, driveFileId, category", () => {
    const p = planGarments([row(1, "top"), row(2, "bottom")])!;
    for (const g of p.garments) {
      expect(Object.keys(g).sort()).toEqual(["category", "driveFileId", "itemId", "photoId"]);
    }
  });

  it("2 tops, top without bottom, dress+top, 2 shoes, 2 outer, unknown category -> null", () => {
    expect(planGarments([row(1, "top"), row(2, "top")])).toBeNull();
    expect(planGarments([row(1, "top")])).toBeNull();
    expect(planGarments([row(1, "dress"), row(2, "top")])).toBeNull();
    expect(planGarments([row(1, "dress"), row(2, "shoes"), row(3, "shoes")])).toBeNull();
    expect(planGarments([row(1, "dress"), row(2, "outer"), row(3, "outer")])).toBeNull();
    expect(planGarments([row(1, "dress"), row(2, "bikini")])).toBeNull();
  });

  it("no valid outfit gives more than MAX_GARMENTS garments; some outfit gives exactly 5; any 6 items -> null", () => {
    const cats = ["top", "bottom", "dress", "set", "ao_dai", "shoes", "outer", "accessory"];
    let valid = 0;
    let max = 0;
    const walk = (picked: string[], from: number) => {
      if (picked.length >= 1) {
        const p = planGarments(picked.map((c, i) => row(i + 1, c)));
        if (p) {
          valid++;
          max = Math.max(max, p.garments.length);
          expect(p.garments.length).toBeLessThanOrEqual(MAX_GARMENTS);
        } else if (picked.length === 6) {
          expect(p).toBeNull();
        }
      }
      if (picked.length === 6) return;
      for (let i = from; i < cats.length; i++) {
        walk([...picked, cats[i]], i);
        // The same category twice is allowed through `from = i`.
      }
    };
    walk([], 0);
    expect(valid).toBeGreaterThan(10);
    expect(max).toBe(5);
  });
});

describe("renderCacheKey", () => {
  const base = {
    photoIds: [ID(2), ID(1)],
    characterRef: "nu-v1",
    styleVersion: 1,
    model: "gpt-image-2.6-flare",
  };
  it("64 hex; independent of photo order; changes with each part; no user input", () => {
    const k = renderCacheKey(base);
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(renderCacheKey({ ...base, photoIds: [ID(1), ID(2)] })).toBe(k);
    expect(renderCacheKey({ ...base, photoIds: [ID(1), ID(3)] })).not.toBe(k);
    expect(renderCacheKey({ ...base, photoIds: [ID(1)] })).not.toBe(k);
    expect(renderCacheKey({ ...base, characterRef: "nu-v2" })).not.toBe(k);
    expect(renderCacheKey({ ...base, characterRef: "nam-v1" })).not.toBe(k);
    expect(renderCacheKey({ ...base, styleVersion: 2 })).not.toBe(k);
    expect(renderCacheKey({ ...base, model: "other" })).not.toBe(k);
  });

  it("a fixed known vector (a change here changes every cached render)", () => {
    expect(renderCacheKey(base)).toBe(
      "87f231371479009b700a39c741aa52c5f6bce5a4e49d56955449771a5edc5d20",
    );
  });
});

describe("redrawClaimKey", () => {
  it("64 hex, differs from the base, deterministic, differs per row and base", () => {
    const base = "a".repeat(64);
    const k = redrawClaimKey(base, ID(1));
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(k).not.toBe(base);
    expect(redrawClaimKey(base, ID(1))).toBe(k);
    expect(redrawClaimKey(base, ID(2))).not.toBe(k);
    expect(redrawClaimKey("b".repeat(64), ID(1))).not.toBe(k);
  });
});

describe("renderRequestHash", () => {
  it("independent of itemIds order; differs with characterId and redraw", () => {
    const h = renderRequestHash({ itemIds: [ID(1), ID(2)], characterId: "nu", redraw: false });
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(renderRequestHash({ itemIds: [ID(2), ID(1)], characterId: "nu", redraw: false })).toBe(
      h,
    );
    expect(
      renderRequestHash({ itemIds: [ID(1), ID(2)], characterId: "nam", redraw: false }),
    ).not.toBe(h);
    expect(
      renderRequestHash({ itemIds: [ID(1), ID(2)], characterId: "nu", redraw: true }),
    ).not.toBe(h);
    expect(renderRequestHash({ itemIds: [ID(1)], characterId: "nu", redraw: false })).not.toBe(h);
  });
});

describe("isStaleRender", () => {
  const cur = { characterRef: "nu-v1", styleVersion: 1, model: "m" };
  const r = { character_ref_id: "nu-v1", style_version: 1, model: "m" };
  it("false on equal ref/style/model; true when any one differs", () => {
    expect(isStaleRender(r, cur)).toBe(false);
    expect(isStaleRender({ ...r, character_ref_id: "nu-v2" }, cur)).toBe(true);
    expect(isStaleRender({ ...r, style_version: 2 }, cur)).toBe(true);
    expect(isStaleRender({ ...r, model: "x" }, cur)).toBe(true);
  });
});

describe("T-040 style version", () => {
  it("RENDER_STYLE_VERSION is 3; a render drawn under style 2 is stale and keyed differently", () => {
    expect(RENDER_STYLE_VERSION).toBe(3);
    const cur = { characterRef: "nu-v1", styleVersion: RENDER_STYLE_VERSION, model: "m" };
    const r = { character_ref_id: "nu-v1", style_version: 2, model: "m" };
    expect(isStaleRender(r, cur)).toBe(true);
    const k = { photoIds: [ID(1)], characterRef: "nu-v1", model: "m" };
    expect(renderCacheKey({ ...k, styleVersion: RENDER_STYLE_VERSION })).not.toBe(
      renderCacheKey({ ...k, styleVersion: 2 }),
    );
  });
});

describe("render timing", () => {
  it("GARMENT_READ_DEADLINE_MS + OPENAI_EDITS_TIMEOUT_MS + RENDER_STORE_BUDGET_MS < RENDER_LEASE_MS < RESERVATION_TTL_MS", () => {
    expect(
      GARMENT_READ_DEADLINE_MS + OPENAI_EDITS_TIMEOUT_MS + RENDER_STORE_BUDGET_MS,
    ).toBeLessThan(RENDER_LEASE_MS);
    expect(RENDER_LEASE_MS).toBeLessThan(RESERVATION_TTL_MS);
  });
});

describe("parseRenderQuery (F-711.5.1)", () => {
  const A = ID(1);
  const B = ID(2);
  it("valid: same result as parseRenderBody({itemIds, characterId}) (lowercased, deduped, redraw false)", () => {
    const up = A.toUpperCase();
    const q = `items=${up},${B},${A}&character=nu`;
    expect(parseRenderQuery(q)).toEqual({ itemIds: [A, B], characterId: "nu", redraw: false });
    expect(parseRenderQuery(q)).toEqual(
      parseRenderBody({ itemIds: [up, B, A], characterId: "nu" }),
    );
    expect(parseRenderQuery(`character=nam&items=${A}`)).toEqual({
      itemIds: [A],
      characterId: "nam",
      redraw: false,
    });
  });

  it("rejects: missing items or character, empty items, '', 6 ids, a non-uuid, trailing comma, unknown character, repeated key, unknown key, percent-encoded junk", () => {
    const six = Array.from({ length: 6 }, (_, i) => ID(i + 1)).join(",");
    const bad = [
      "",
      `items=${A}`,
      "character=nu",
      "items=&character=nu",
      `items=${six}&character=nu`,
      `items=${A},not-a-uuid&character=nu`,
      `items=${A},&character=nu`,
      `items=${A}&character=other`,
      `items=${A}&items=${B}&character=nu`,
      `items=${A}&character=nu&character=nam`,
      `items=${A}&character=nu&redraw=1`,
      `items=${A}&character=nu&userId=${B}`,
      `items=${A}%2C${B}%2C%2C&character=nu`,
      `items=${A}%2Cx%00&character=nu`,
    ];
    for (const q of bad) expect(parseRenderQuery(q), q).toBeNull();
  });
});

describe("needsDraw and renderCost (F-711.5.1, F-1201.1)", () => {
  const g = [{}];
  it("needsDraw: no garments false; latest and no redraw false; latest + redraw true; no latest true", () => {
    expect(needsDraw({ garments: [], latest: null }, { redraw: false })).toBe(false);
    expect(needsDraw({ garments: [], latest: { id: "x" } }, { redraw: true })).toBe(false);
    expect(needsDraw({ garments: g, latest: { id: "x" } }, { redraw: false })).toBe(false);
    expect(needsDraw({ garments: g, latest: { id: "x" } }, { redraw: true })).toBe(true);
    expect(needsDraw({ garments: g, latest: null }, { redraw: false })).toBe(true);
  });

  it("renderCost uses the given price, incl. 0 (a price-0 render still needs a draw)", () => {
    expect(renderCost({ garments: [], latest: null }, { redraw: false }, 13)).toBe(0);
    expect(renderCost({ garments: g, latest: { id: "x" } }, { redraw: false }, 13)).toBe(0);
    expect(renderCost({ garments: g, latest: { id: "x" } }, { redraw: true }, 13)).toBe(13);
    expect(renderCost({ garments: g, latest: null }, { redraw: false }, 5)).toBe(5);
    expect(renderCost({ garments: g, latest: null }, { redraw: false }, 0)).toBe(0);
    expect(needsDraw({ garments: g, latest: null }, { redraw: false })).toBe(true);
  });
});
