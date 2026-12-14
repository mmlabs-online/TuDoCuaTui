import { describe, expect, it } from "vitest";

import type { TagSuggestion } from "@/data/aiTagging";
import type { CreditView } from "@/data/aiCredits";
import { AI_ERRORS } from "@/features/settings/copy";
import {
  aiAvailability,
  aiErrorText,
  batchCost,
  fillEmpty,
  photoSourceFor,
  suggestionToFields,
  undoFill,
  type AiFields,
} from "./aiFill";
import { blankItem } from "./blankItem";
import { EDITOR_COPY } from "./copy";

const sugg = (o: Partial<TagSuggestion> = {}): TagSuggestion => ({
  name: null,
  category: null,
  colors: [],
  seasons: [],
  material: null,
  brand: null,
  tags: [],
  ...o,
});

describe("suggestionToFields", () => {
  it("maps category ids to labels; null, unknown and retired ids give none", () => {
    expect(suggestionToFields(sugg({ category: "top" })).category).toBe("Áo");
    expect(suggestionToFields(sugg({ category: "ao_dai" })).category).toBe("Áo dài");
    for (const c of [null, "zzz", "bag", "__proto__", "constructor"]) {
      expect(suggestionToFields(sugg({ category: c })).category).toBeUndefined();
    }
  });

  it("maps colours and seasons, dropping unknown and duplicates", () => {
    const f = suggestionToFields(
      sugg({ colors: ["trang", "xyz", "trang", "__proto__"], seasons: ["winter", "nope"] }),
    );
    expect(f.colors).toEqual(["Trắng"]);
    expect(f.seasons).toEqual(["Đông"]);
    expect(suggestionToFields(sugg({ colors: ["xyz"] })).colors).toBeUndefined();
  });

  it("trims strings and drops empty ones", () => {
    const f = suggestionToFields(sugg({ brand: "  Zara ", material: "   ", name: "" }));
    expect(f.brand).toBe("Zara");
    expect(f.material).toBeUndefined();
    expect(f.name).toBeUndefined();
  });

  it("drops a name over 120 code points and keeps one of exactly 120", () => {
    expect(suggestionToFields(sugg({ name: "a".repeat(121) })).name).toBeUndefined();
    const ok = "Á".repeat(120);
    expect(suggestionToFields(sugg({ name: ok })).name).toBe(ok);
  });

  it("normalises to NFC", () => {
    const f = suggestionToFields(sugg({ name: "Áo" }));
    expect(f.name).toBe("Áo");
  });

  it("cleans tags: trimmed, empty / comma-containing dropped, deduped", () => {
    const f = suggestionToFields(sugg({ tags: [" đi làm ", "", "a, b", "đi làm", "dự tiệc"] }));
    expect(f.tags).toEqual(["đi làm", "dự tiệc"]);
  });
});

describe("fillEmpty", () => {
  const fields: AiFields = {
    name: "Áo AI",
    category: "Đầm",
    colors: ["Trắng"],
    seasons: ["Hạ"],
    material: "Cotton",
    brand: "Zara",
    tags: ["đi làm"],
  };
  const opts = { categoryFillable: true };

  it("fills every empty field", () => {
    const { patch, previous } = fillEmpty(blankItem(), fields, opts);
    expect(patch).toEqual(fields);
    expect(previous).toEqual({
      name: "",
      category: "Áo",
      colors: [],
      seasons: [],
      material: "",
      brand: "",
      tags: [],
    });
  });

  it("treats a whitespace-only string as empty", () => {
    const { patch } = fillEmpty(
      { ...blankItem(), name: "  ", brand: " ", material: "\t" },
      fields,
      opts,
    );
    expect(patch).toMatchObject({ name: "Áo AI", brand: "Zara", material: "Cotton" });
  });

  it("never overwrites typed values", () => {
    const item = {
      ...blankItem(),
      name: "Áo của tôi",
      brand: "Uniqlo",
      material: "Linen",
      colors: ["Đen"],
      seasons: ["Xuân"],
      tags: ["x"],
    };
    expect(fillEmpty(item, fields, opts)).toEqual({
      patch: { category: "Đầm" },
      previous: { category: "Áo" },
    });
  });

  it("fills category only when fillable", () => {
    expect(
      fillEmpty(blankItem(), fields, { categoryFillable: false }).patch.category,
    ).toBeUndefined();
  });

  it("skips fields with no suggestion and never touches other fields", () => {
    const item = {
      ...blankItem(),
      size: "M",
      location: "Tủ",
      price: 5,
      notes: "n",
      photo: "data:x",
    };
    const { patch } = fillEmpty(item, { name: "A" }, opts);
    expect(patch).toEqual({ name: "A" });
    expect(Object.keys(fillEmpty(item, fields, opts).patch).sort()).toEqual([
      "brand",
      "category",
      "colors",
      "material",
      "name",
      "seasons",
      "tags",
    ]);
  });

  it("returns an empty patch when there is nothing to fill", () => {
    expect(fillEmpty(blankItem(), {}, opts)).toEqual({ patch: {}, previous: {} });
  });
});

describe("undoFill", () => {
  const record = {
    patch: { name: "Áo AI", colors: ["Trắng"] },
    previous: { name: "", colors: [] },
  };

  it("restores every filled key", () => {
    const item = { ...blankItem(), name: "Áo AI", colors: ["Trắng"] };
    expect(undoFill(item, record)).toEqual({ name: "", colors: [] });
  });

  it("leaves a field the user edited after the fill", () => {
    const item = { ...blankItem(), name: "Tôi sửa", colors: ["Trắng"] };
    expect(undoFill(item, record)).toEqual({ colors: [] });
  });

  it("returns an empty patch when everything was edited", () => {
    const item = { ...blankItem(), name: "x", colors: ["Đen"] };
    expect(undoFill(item, record)).toEqual({});
  });
});

describe("aiAvailability", () => {
  const view = (o: Partial<CreditView> = {}, total = 5): CreditView => ({
    balance: { period: "2026-12", monthly: total, lasting: 0, total },
    welcome: "approved",
    capReached: false,
    costs: { photo_fill: 1, suggest: 2, outfit_render: 13 },
    provider: "gemini",
    render: { provider: "openai", capReached: false, enabled: true },
    ...o,
  });
  const loaded = (v: CreditView) => ({ state: "loaded" as const, view: v });
  const kind = (v: CreditView, photo = true, a: "photo_fill" | "suggest" = "photo_fill") =>
    aiAvailability(loaded(v), photo, a).kind;

  it("maps the load state", () => {
    expect(aiAvailability({ state: "loading" }, true, "photo_fill").kind).toBe("loading");
    expect(
      aiAvailability({ state: "error", code: "server_misconfigured" }, true, "photo_fill").kind,
    ).toBe("misconfigured");
    expect(aiAvailability({ state: "error", code: "network" }, true, "photo_fill").kind).toBe(
      "load_error",
    );
  });

  it("ready from credits alone (no settings view involved)", () => {
    expect(aiAvailability(loaded(view()), true, "photo_fill")).toEqual({
      kind: "ready",
      total: 5,
      cost: 1,
      provider: "gemini",
    });
  });

  it("suggest uses costs.suggest", () => {
    expect(aiAvailability(loaded(view()), true, "suggest")).toMatchObject({ cost: 2 });
    expect(kind(view({}, 1), true, "suggest")).toBe("out_of_credit");
  });

  it("order: provider null beats cap; cap beats pending and short", () => {
    expect(kind(view({ provider: null, capReached: true }))).toBe("misconfigured");
    expect(kind(view({ capReached: true, welcome: "pending" }, 0))).toBe("cap_off");
  });

  it("pending blocks only when short; approved short is out_of_credit", () => {
    expect(kind(view({ welcome: "pending" }, 0))).toBe("welcome_pending");
    expect(kind(view({ welcome: "approved" }, 0))).toBe("out_of_credit");
    expect(kind(view({ welcome: "pending" }, 1))).toBe("ready");
  });

  it("total === cost is ready", () => {
    expect(kind(view({}, 1))).toBe("ready");
  });

  it("no_photo only when not blocked", () => {
    expect(kind(view(), false)).toBe("no_photo");
    expect(kind(view({}, 0), false)).toBe("out_of_credit");
    expect(kind(view({ capReached: true }), false)).toBe("cap_off");
  });
});

describe("batchCost", () => {
  it("n = 0", () => {
    expect(batchCost(0, 1, 5)).toEqual({ need: 0, affordable: 0 });
  });
  it("balance covers the batch", () => {
    expect(batchCost(3, 1, 5)).toEqual({ need: 3, affordable: 3 });
  });
  it("short balance: floor(total / cost)", () => {
    expect(batchCost(5, 2, 5)).toEqual({ need: 10, affordable: 2 });
    expect(batchCost(3, 1, 2)).toEqual({ need: 3, affordable: 2 });
  });
  it("cost 0 affords everything", () => {
    expect(batchCost(4, 0, 0)).toEqual({ need: 0, affordable: 4 });
  });
});

describe("photoSourceFor", () => {
  it("data: and blob: photos are their own source", () => {
    expect(photoSourceFor("data:image/jpeg;base64,xx", null)).toBe("data:image/jpeg;base64,xx");
    expect(photoSourceFor("blob:http://x/1", null)).toBe("blob:http://x/1");
  });
  it("a stored photo uses the loaded blob URL, null while pending", () => {
    const p = "/api/photos/22222222-2222-4222-8222-222222222222";
    expect(photoSourceFor(p, "blob:http://x/2")).toBe("blob:http://x/2");
    expect(photoSourceFor(p, null)).toBeNull();
  });
  it("no photo -> null", () => {
    expect(photoSourceFor("", "blob:http://x/2")).toBeNull();
  });
});

describe("aiErrorText", () => {
  it("not_configured reads as a server problem; rate_limited uses the editor copy", () => {
    expect(aiErrorText("not_configured")).toBe(AI_ERRORS.server_misconfigured);
    expect(aiErrorText("rate_limited")).toBe(EDITOR_COPY.ai.rateLimited);
  });
  it("maps credits_exhausted, welcome_pending, ai_cap_reached", () => {
    expect(aiErrorText("credits_exhausted")).toBe(AI_ERRORS.credits_exhausted);
    expect(aiErrorText("welcome_pending")).toBe(AI_ERRORS.welcome_pending);
    expect(aiErrorText("ai_cap_reached")).toBe(AI_ERRORS.ai_cap_reached);
  });
  it("falls back to the settings copy", () => {
    expect(aiErrorText("ai_busy")).toBe("AI đang bận, thử lại sau vài giây");
    expect(aiErrorText("internal", "r9")).toBe("Lỗi máy chủ (mã r9)");
  });
});
