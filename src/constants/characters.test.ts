import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// @ts-expect-error the server module is plain JavaScript without declarations
import { estimateMicroUsd } from "../../server/ai/spendPrices.js";
import {
  CHARACTER_REF_COST_MICRO_USD,
  characterLabel,
  isTryOnCharacterId,
  TRYON_CHARACTERS,
} from "./characters";

describe("try-on characters", () => {
  it("ids are nu, nam in that order; labels are the Vietnamese names", () => {
    expect(TRYON_CHARACTERS.map((c) => c.id)).toEqual(["nu", "nam"]);
    expect(TRYON_CHARACTERS.map((c) => c.label)).toEqual(["Nhân vật nữ", "Nhân vật nam"]);
  });

  it("isTryOnCharacterId rejects unknown values; characterLabel(unknown) is null", () => {
    expect(isTryOnCharacterId("nu")).toBe(true);
    expect(isTryOnCharacterId("nam")).toBe(true);
    for (const v of ["tre-em", "", null, undefined, 1, {}])
      expect(isTryOnCharacterId(v)).toBe(false);
    expect(characterLabel("nu")).toBe("Nhân vật nữ");
    expect(characterLabel("tre-em")).toBeNull();
  });

  it("client ids equal the ids in server/ai/characters.js", () => {
    const text = readFileSync("server/ai/characters.js", "utf8");
    const serverIds = [...text.matchAll(/^\s*id:\s*"([^"]+)"/gm)].map((m) => m[1]);
    expect(serverIds).toEqual(TRYON_CHARACTERS.map((c) => c.id));
  });

  it("CHARACTER_REF_COST_MICRO_USD equals the server estimate for character_ref", () => {
    expect(CHARACTER_REF_COST_MICRO_USD).toBe(
      estimateMicroUsd("openai", "gpt-image-2.6-flare", "character_ref"),
    );
  });
});
