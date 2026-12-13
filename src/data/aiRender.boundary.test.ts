// @vitest-environment node
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const src = path.join(root, "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const rel = (f: string) => path.relative(root, f);
const code = () => walk(src).filter((f) => !/\.test\.(ts|tsx)$/.test(f));
const text = (f: string) => readFileSync(f, "utf8");

describe("try-on render boundary (R1, D59)", () => {
  it("only src/data/aiRender.ts names the render routes", () => {
    const hits = code()
      .filter((f) => /\/ai\/render|\/renders\//.test(text(f)))
      .map(rel);
    expect(hits).toEqual(["src/data/aiRender.ts"]);
  });
  it("nothing in src names images/edits or the literal api/ai/render", () => {
    const hits = code()
      .filter((f) => /images\/edits|api\/ai\/render/.test(text(f)))
      .map(rel);
    expect(hits).toEqual([]);
  });
  it("no fetch( in src/features (except auth/identityClient.ts) or src/components", () => {
    const hits = code()
      .filter((f) => /^src\/(features|components)\//.test(rel(f)))
      .filter((f) => rel(f) !== "src/features/auth/identityClient.ts")
      .filter((f) => text(f).includes("fetch("))
      .map(rel);
    expect(hits).toEqual([]);
  });
});
