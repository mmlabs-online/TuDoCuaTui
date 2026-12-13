// @vitest-environment node
// F-706.4 structural checks: after the cutover no code path decrypts a BYOK key, and every paid call goes through
// the one runner (credits and spend reserved in one place).
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const aiDir = import.meta.dirname;
const server = path.resolve(aiDir, "..");
const root = path.resolve(server, "..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    if (n === "node_modules") return [];
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const sources = [...walk(server), ...walk(path.join(root, "src"))].filter(
  (f) =>
    /\.(js|ts|tsx)$/.test(f) &&
    !/\.test\.(ts|tsx)$/.test(f) &&
    !f.includes(`${path.sep}test${path.sep}`),
);
const mentioning = (re: RegExp) =>
  sources.filter((f) => re.test(readFileSync(f, "utf8"))).map((f) => path.basename(f));
const read = (name: string) => readFileSync(path.join(aiDir, name), "utf8");

describe("BYOK keys are never sealed, opened or read (F-706.4, F-706.8)", () => {
  it("no non-test file mentions sealKey, openKey, openStoredKey or getSecret; loadSettingsKey does not exist", () => {
    expect(mentioning(/\bopenStoredKey\b|\bopenKey\b|\bsealKey\b/)).toEqual([]);
    expect(mentioning(/\bgetSecret\b/)).toEqual([]);
    expect(mentioning(/\bloadSettingsKey\b/)).toEqual([]);
  });

  it("store.js mentions key_ciphertext only in the clearKey statement", () => {
    const store = read("store.js");
    const hits = store.match(/key_ciphertext/g) ?? [];
    expect(hits).toHaveLength(1);
    expect(store.slice(store.indexOf("async clearKey"))).toContain("key_ciphertext = null");
  });

  it("the settings routes no longer test a key", () => {
    expect(read("routes.js")).not.toMatch(/handleTest|CHECKERS|ai-settings\/test/);
    expect(readFileSync(path.join(server, "api.js"), "utf8")).not.toMatch(/ai-settings\/test/);
  });
});

describe("paid calls go through one runner", () => {
  it("tagPhoto.js, suggestOutfits.js and renderRoute.js use paidCall and take the key from it; neither imports routes.js", () => {
    for (const f of ["tagPhoto.js", "suggestOutfits.js", "renderRoute.js"]) {
      const src = read(f);
      expect(src).toMatch(/runPaidCall\(/);
      expect(src).not.toMatch(/from "\.\/routes\.js"/);
      expect(src).not.toMatch(/\.reserve\(|\.commit\(|\.refund\(|\.settle\(/);
    }
  });

  // characterRoutes.js reserves spend only (no credits): the owner's one-off character generation (F-711.3).
  it("only paidCall.js calls credits.reserve and spend.reserve, plus characterRoutes.js for spend", () => {
    const callers = sources
      .filter((f) => /\b(credits|spend)\.reserve\(/.test(readFileSync(f, "utf8")))
      .map((f) => path.basename(f));
    expect(callers).toEqual(["characterRoutes.js", "paidCall.js"]);
    const credits = sources.filter((f) => /\bcredits\.reserve\(/.test(readFileSync(f, "utf8")));
    expect(credits.map((f) => path.basename(f))).toEqual(["paidCall.js"]);
  });
});

describe("the render request is sent only from the render route (F-711.4)", () => {
  it("openAiRenderCall is referenced only by openai.js and renderRoute.js; handleRender only by api.js and its own file", () => {
    expect(mentioning(/\bopenAiRenderCall\b/).sort()).toEqual(["openai.js", "renderRoute.js"]);
    expect(mentioning(/\bbuildRenderForm\b/).sort()).toEqual(["openai.js"]);
    expect(mentioning(/\bhandleRender\b/).sort()).toEqual(["api.js", "renderRoute.js"]);
    // No client code reaches the model: nothing in src/ names the render route or the edits URL.
    const clientSources = sources.filter((f) => f.startsWith(path.join(root, "src")));
    expect(
      clientSources.filter((f) => /api\/ai\/render|images\/edits/.test(readFileSync(f, "utf8"))),
    ).toEqual([]);
  });

  it("/api/ai/render is matched GET, POST; GET goes to handleRenderLookup, POST to handleRender", () => {
    const api = readFileSync(path.join(server, "api.js"), "utf8");
    expect(api).toMatch(/route: "\/api\/ai\/render", allow: "GET, POST"/);
    expect(api.match(/handleRender\(/g)).toHaveLength(1);
    expect(api.match(/handleRenderLookup\(/g)).toHaveLength(1);
  });

  it("renderLookup.js never names the provider, Drive, slots, limiter, ledger or claim helpers (F-711.5.1)", () => {
    const src = read("renderLookup.js");
    expect(src).not.toMatch(
      /openAiRenderCall|runPaidCall|renderSlots|limiter|readCharacterFile|storeRenderFile|getMedia|claimRender|\.reserve\(|\.commit\(|\.refund\(|appKeys/,
    );
  });

  it("renderRoute.js calls no reserve, commit, refund or settle itself and starts no background work", () => {
    const src = read("renderRoute.js");
    expect(src).not.toMatch(/\.reserve\(|\.commit\(|\.refund\(|\.settle\(/);
    expect(src).not.toMatch(/setInterval|setTimeout|queueMicrotask|setImmediate/);
    expect(src.match(/openAiRenderCall\(/g)).toHaveLength(1);
  });
});
