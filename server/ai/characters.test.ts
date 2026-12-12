// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { subfoldersQuery, taggedFilesQuery } from "../drive.js";
import { CHARACTER_TAG } from "./characterStore.js";
import {
  buildCharacterPrompt,
  CHARACTER_IDS,
  CHARACTER_STYLE,
  CHARACTERS,
  characterCacheRef,
  isCharacterId,
  parseCharacterCacheRef,
  promptVersionOf,
} from "./characters.js";
import { checkRenderMeta } from "./renders.js";
import { KIND_CEILINGS } from "./spendPrices.js";

const serverDir = path.resolve(import.meta.dirname, "..");
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    if (n === "node_modules") return [];
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const src = (name: string) => readFileSync(path.join(import.meta.dirname, name), "utf8");

describe("characters", () => {
  it("CHARACTER_IDS is frozen ['nu','nam']; every id matches ^[a-z0-9]{1,32}$; CHARACTERS and entries frozen", () => {
    expect([...CHARACTER_IDS]).toEqual(["nu", "nam"]);
    expect(Object.isFrozen(CHARACTER_IDS)).toBe(true);
    expect(Object.isFrozen(CHARACTERS)).toBe(true);
    for (const c of CHARACTERS) {
      expect(Object.isFrozen(c)).toBe(true);
      expect(c.id).toMatch(/^[a-z0-9]{1,32}$/);
      expect(Number.isInteger(c.promptVersion) && c.promptVersion >= 1).toBe(true);
    }
    expect(isCharacterId("nu")).toBe(true);
    for (const bad of ["NU", "x", "", "nu-v1", null, undefined, 1, "__proto__"]) {
      expect(isCharacterId(bad), String(bad)).toBe(false);
    }
  });

  it("characterCacheRef: {nu,1}->'nu-v1', {nam,1000000}->'nam-v1000000'; accepted by checkRenderMeta; invalid -> null", () => {
    expect(characterCacheRef({ id: "nu", version: 1 })).toBe("nu-v1");
    const big = characterCacheRef({ id: "nam", version: 1000000 });
    expect(big).toBe("nam-v1000000");
    for (const ref of ["nu-v1", big as string]) {
      expect(() =>
        checkRenderMeta({
          cacheKey: "a".repeat(64),
          photoIds: ["00000000-0000-4000-8000-000000000001"],
          characterRefId: ref,
          styleVersion: 1,
          model: "m",
        }),
      ).not.toThrow();
    }
    for (const bad of [
      { id: "x", version: 1 },
      { id: "NU", version: 1 },
      { id: "", version: 1 },
      { id: "nu", version: 0 },
      { id: "nu", version: 1000001 },
      { id: "nu", version: 1.5 },
      { id: "nu", version: "2" },
      { id: "nu", version: NaN },
    ]) {
      expect(characterCacheRef(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("parseCharacterCacheRef round-trips; 'nu-v0', 'nu-v01', 'x-v1', 'nu', 'nu-v1-v2' -> null", () => {
    for (const c of [
      { id: "nu", version: 1 },
      { id: "nam", version: 42 },
    ]) {
      expect(parseCharacterCacheRef(characterCacheRef(c))).toEqual(c);
    }
    for (const bad of ["nu-v0", "nu-v01", "x-v1", "nu", "nu-v1-v2", "nu-v1000001", "", 5]) {
      expect(parseCharacterCacheRef(bad), String(bad)).toBeNull();
    }
  });

  it("buildCharacterPrompt(id) = CHARACTER_STYLE + description; ASCII only; UTF-8 bytes within the token ceiling; unknown id throws", () => {
    for (const c of CHARACTERS) {
      const p = buildCharacterPrompt(c.id);
      expect(p).toBe(`${CHARACTER_STYLE} ${c.description}`);
      expect(p).toMatch(/^[\x20-\x7e]+$/);
      expect(Buffer.byteLength(p, "utf8")).toBeLessThanOrEqual(
        KIND_CEILINGS.character_ref.textInputTokens,
      );
      expect(promptVersionOf(c.id)).toBe(c.promptVersion);
    }
    expect(() => buildCharacterPrompt("zz")).toThrow();
    expect(() => buildCharacterPrompt("__proto__")).toThrow();
  });

  it("static: the string image[] appears in no server source file except openai.js; character modules never read a body", () => {
    const files = walk(serverDir).filter((f) => f.endsWith(".js"));
    const holders = files.filter((f) => readFileSync(f, "utf8").includes("image[]"));
    expect(holders.map((f) => path.basename(f))).toEqual(["openai.js"]);
    for (const f of ["characterRoutes.js", "characterStore.js", "characters.js"]) {
      expect(src(f), f).not.toMatch(/readBody|readJson|formData|multipart/i);
    }
  });

  it("static: character modules do not import renders.js and never mention tryon_renders or deleteRenderFiles", () => {
    for (const f of ["characterRoutes.js", "characterStore.js", "characters.js"]) {
      expect(src(f), f).not.toMatch(/renders\.js|tryon_renders|deleteRenderFiles/);
    }
  });

  it("CHARACTER_TAG 'tudo-character' is not matched by taggedFilesQuery(root) or subfoldersQuery(root)", () => {
    expect(CHARACTER_TAG).toBe("tudo-character");
    const root = "rootfolder0123456789";
    for (const q of [taggedFilesQuery(root), subfoldersQuery(root)]) {
      expect(q).not.toContain(`value='${CHARACTER_TAG}'`);
    }
  });
});
