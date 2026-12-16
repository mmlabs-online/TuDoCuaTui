// @vitest-environment node
import { describe, expect, it } from "vitest";
import { estimateMicroUsd } from "./spendPrices.js";
import { kindTargets, SHARED_IMAGE, SHARED_TEXT, SUGGEST_MODELS } from "./shared.js";

const COMBOS = [
  ["claude", true],
  ["claude", false],
  ["gemini", true],
  ["gemini", false],
] as const;

describe("kindTargets", () => {
  it("claude: suggest is [claude sonnet, gemini 3.8 flash]; gemini reverses; other kinds have one target", () => {
    const claude = {
      provider: "claude",
      model: "claude-sonnet-5-5",
    };
    const gemini = { provider: "gemini", model: "gemini-3.8-flash" };
    expect(SUGGEST_MODELS).toEqual({ claude: claude.model, gemini: gemini.model });
    const c = kindTargets({ provider: "claude", claudeReady: true });
    expect(c.suggest).toEqual([claude, gemini]);
    expect(c.photo_fill).toEqual([SHARED_TEXT]);
    expect(c.outfit_render).toEqual([SHARED_IMAGE]);
    expect(kindTargets({ provider: "gemini", claudeReady: true }).suggest).toEqual([
      gemini,
      claude,
    ]);
  });

  it("not ready: suggest is exactly [gemini 3.8 flash] for claude and gemini; other kinds unchanged", () => {
    for (const provider of ["claude", "gemini"] as const) {
      const t = kindTargets({ provider, claudeReady: false });
      expect(t.suggest).toEqual([{ provider: "gemini", model: "gemini-3.8-flash" }]);
      expect(t.suggest.some((x) => x.provider === "claude")).toBe(false);
      expect(t.photo_fill).toEqual([SHARED_TEXT]);
      expect(t.outfit_render).toEqual([SHARED_IMAGE]);
    }
  });

  it("is deeply frozen", () => {
    for (const [provider, claudeReady] of COMBOS) {
      const t = kindTargets({ provider, claudeReady });
      expect(Object.isFrozen(t)).toBe(true);
      for (const list of Object.values(t)) {
        expect(Object.isFrozen(list)).toBe(true);
        for (const x of list) expect(Object.isFrozen(x)).toBe(true);
      }
    }
  });

  it("every target of every kind is priced for that kind (D53: unpriced models are refused)", () => {
    for (const [p, claudeReady] of COMBOS) {
      for (const [kind, list] of Object.entries(kindTargets({ provider: p, claudeReady }))) {
        for (const t of list) {
          expect(
            estimateMicroUsd(t.provider, t.model, kind),
            `${p} ${kind} ${t.provider}`,
          ).not.toBeNull();
        }
      }
    }
  });
});
