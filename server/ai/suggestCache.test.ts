// @vitest-environment node
import { describe, expect, it } from "vitest";
import { hashJson } from "./paidCall.js";
import {
  cacheOccasion,
  isUsableCached,
  SUGGEST_CACHE_VERSION,
  suggestFingerprint,
  weatherBucket,
} from "./suggestCache.js";

const item = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: "Áo dài đỏ",
  category: "top",
  colors: ["do"],
  seasons: ["winter"],
  material: "cotton",
  wear_count: 0,
  last_worn: null,
  ...over,
});
const ROWS = [item("a"), item("b", { name: null, material: null })];

describe("weatherBucket", () => {
  it("'c1h0r0:winter'; each flag and the season change the bucket", () => {
    const w = { cold: true, hot: false, rain: false };
    expect(weatherBucket("winter", w)).toBe("c1h0r0:winter");
    const all = [
      weatherBucket("winter", { ...w, cold: false }),
      weatherBucket("winter", { ...w, hot: true }),
      weatherBucket("winter", { ...w, rain: true }),
      weatherBucket("summer", w),
    ];
    expect(new Set([...all, "c1h0r0:winter"]).size).toBe(5);
  });
});

describe("cacheOccasion", () => {
  it("null -> 'none'; each of the five ids passes through", () => {
    expect(cacheOccasion(null)).toBe("none");
    for (const o of ["di_lam", "di_choi", "hen_ho", "du_tiec", "du_lich"])
      expect(cacheOccasion(o)).toBe(o);
  });
});

describe("suggestFingerprint", () => {
  const fp = (rows: unknown[]) => suggestFingerprint(rows as never);
  it("64-hex; changes with id, name, category, colors, seasons, material, added or removed item", () => {
    const base = fp(ROWS);
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    const changes = [
      [item("c"), ROWS[1]],
      [item("a", { name: "x" }), ROWS[1]],
      [item("a", { category: "dress" }), ROWS[1]],
      [item("a", { colors: ["xanh"] }), ROWS[1]],
      [item("a", { seasons: ["summer"] }), ROWS[1]],
      [item("a", { material: "len" }), ROWS[1]],
      [ROWS[0]],
      [...ROWS, item("c")],
    ];
    for (const c of changes) expect(fp(c)).not.toBe(base);
  });

  it("BUG-018: cache version is 3 and a v2 fingerprint no longer matches", () => {
    expect(SUGGEST_CACHE_VERSION).toBe(3);
    const items = [...ROWS]
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((r) => ({
        id: r.id,
        category: r.category,
        colors: r.colors,
        seasons: r.seasons,
        material: r.material,
        name: r.name,
      }));
    expect(fp(ROWS)).not.toBe(hashJson({ v: 2, items }));
    expect(fp(ROWS)).toBe(hashJson({ v: 3, items }));
  });

  it("colours change it, order does not, [] equals the old two-argument value", () => {
    const base = fp(ROWS);
    const withC = (c: string[]) => suggestFingerprint(ROWS as never, c);
    expect(withC([])).toBe(base);
    expect(withC(["navy"])).not.toBe(base);
    expect(withC(["navy"])).not.toBe(withC(["trang"]));
    expect(withC(["navy", "trang"])).not.toBe(withC(["navy"]));
    expect(withC(["trang", "navy"])).toBe(withC(["navy", "trang"]));
  });

  it("unchanged by wear_count, last_worn and by row order", () => {
    const base = fp(ROWS);
    expect(fp([item("a", { wear_count: 9, last_worn: "2026-11-18" }), ROWS[1]])).toBe(base);
    expect(fp([...ROWS].reverse())).toBe(base);
  });

  it("NFC and NFD diacritics give different fingerprints; null name and material are hashed as null", () => {
    const nfc = "Áo dài đỏ".normalize("NFC");
    const nfd = "Áo dài đỏ".normalize("NFD");
    expect(fp([item("a", { name: nfc })])).not.toBe(fp([item("a", { name: nfd })]));
    expect(fp([item("a", { name: null, material: null })])).not.toBe(fp([item("a")]));
  });
});

describe("isUsableCached", () => {
  const rows = [{ id: "a" }, { id: "b" }];
  it("true when every itemId is loaded; false for a missing array, a foreign id, a non-object", () => {
    expect(isUsableCached({ outfits: [{ itemIds: ["a", "b"], reason: "x" }] }, rows)).toBe(true);
    expect(isUsableCached({ outfits: [] }, rows)).toBe(true);
    expect(isUsableCached({}, rows)).toBe(false);
    expect(isUsableCached({ outfits: [{ itemIds: ["a", "z"] }] }, rows)).toBe(false);
    expect(isUsableCached({ outfits: [{ reason: "x" }] }, rows)).toBe(false);
    for (const v of [null, "x", 3, []]) expect(isUsableCached(v, rows)).toBe(false);
  });
});
