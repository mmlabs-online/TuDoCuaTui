// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MAX_GARMENTS } from "./openai.js";
import { checkRenderMeta, RENDER_MAX_PHOTOS } from "./renders.js";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const base = () => ({
  cacheKey: "a".repeat(64),
  photoIds: [ID(1), ID(2)],
  characterRefId: "char_1",
  styleVersion: 1,
  model: "gpt-image-2.6-flare",
});
const bad = (patch: Record<string, unknown>) =>
  expect(() => checkRenderMeta({ ...base(), ...patch } as any)).toThrow(/render_bad_input/);

describe("checkRenderMeta", () => {
  it("RENDER_MAX_PHOTOS equals MAX_GARMENTS", () => {
    expect(RENDER_MAX_PHOTOS).toBe(MAX_GARMENTS);
  });

  it("accepts 1-5 distinct uuids, hex64 key, valid character/style/model", () => {
    for (const n of [1, 2, 3, 4, 5]) {
      const photoIds = Array.from({ length: n }, (_, i) => ID(i + 1));
      expect(() => checkRenderMeta({ ...base(), photoIds })).not.toThrow();
    }
  });

  it("rejects 0 or 6 photo ids, duplicate ids, non-uuid id, upper-case or short key, style 0, model with spaces, empty character id", () => {
    bad({ photoIds: [] });
    bad({ photoIds: [1, 2, 3, 4, 5, 6].map(ID) });
    bad({ photoIds: [ID(1), ID(1)] });
    bad({ photoIds: ["nope"] });
    bad({ cacheKey: "A".repeat(64) });
    bad({ cacheKey: "a".repeat(63) });
    bad({ styleVersion: 0 });
    bad({ styleVersion: 1.5 });
    bad({ model: "gpt image" });
    bad({ characterRefId: "" });
  });
});
