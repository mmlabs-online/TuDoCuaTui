// @vitest-environment node
import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  AiConfigError,
  initAi,
  loadAiConfig,
  loadClaudeSuggestReady,
  loadSuggestProvider,
} from "./config.js";

const valid = randomBytes(32).toString("base64");

describe("loadAiConfig", () => {
  it("unset or empty is off, a valid value is on", () => {
    expect(loadAiConfig({})).toEqual({ mode: "off" });
    expect(loadAiConfig({ AI_KEK: "" })).toEqual({ mode: "off" });
    expect(loadAiConfig({ AI_KEK: valid })).toEqual({ mode: "on", kekB64: valid });
  });

  it("malformed values throw naming AI_KEK, never the value", () => {
    const bad = [
      valid.slice(0, 43),
      randomBytes(33).toString("base64"),
      randomBytes(31).toString("base64"),
      valid.slice(0, 10) + " " + valid.slice(11),
      "-_" + valid.slice(2),
    ];
    for (const v of bad) {
      let msg = "";
      try {
        loadAiConfig({ AI_KEK: v });
      } catch (e) {
        expect(e).toBeInstanceOf(AiConfigError);
        msg = (e as Error).message;
      }
      expect(msg).toContain("AI_KEK");
      expect(msg).not.toContain(v);
    }
  });
});

describe("loadSuggestProvider", () => {
  it("unset -> claude; claude; gemini", () => {
    expect(loadSuggestProvider({})).toBe("claude");
    expect(loadSuggestProvider({ TUDO_SUGGEST_PROVIDER: "claude" })).toBe("claude");
    expect(loadSuggestProvider({ TUDO_SUGGEST_PROVIDER: "gemini" })).toBe("gemini");
  });

  it('"", "Claude", " claude", "openai" -> AiConfigError naming the variable, never the value', () => {
    for (const v of ["", "Claude", " claude", "openai"]) {
      let err: unknown;
      try {
        loadSuggestProvider({ TUDO_SUGGEST_PROVIDER: v });
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(AiConfigError);
      const msg = (err as Error).message;
      expect(msg).toContain("TUDO_SUGGEST_PROVIDER");
      if (v === "openai") expect(msg).not.toContain(v);
    }
  });
});

describe("initAi", () => {
  const kek = {} as never;
  const deps = () => ({ importKek: vi.fn(async () => kek) });

  it("valid -> configured", async () => {
    const d = deps();
    const env: Record<string, string | undefined> = { AI_KEK: valid };
    expect(await initAi(env, d)).toEqual({
      ai: { kek, suggestProvider: "claude", claudeSuggestReady: false },
      lines: ["ai configured", "claude suggestions off (TUDO_CLAUDE_SUGGEST_READY not set)"],
    });
    expect(d.importKek).toHaveBeenCalledWith(valid);
    expect("AI_KEK" in env).toBe(false);
  });

  it("unset or empty -> not configured, no import", async () => {
    for (const env of [{}, { AI_KEK: "" }] as Record<string, string | undefined>[]) {
      const d = deps();
      expect(await initAi(env, d)).toEqual({ ai: null, lines: ["ai not configured"] });
      expect(d.importKek).not.toHaveBeenCalled();
      expect("AI_KEK" in env).toBe(false);
    }
  });

  it("malformed throws AiConfigError, and AI_KEK is removed", async () => {
    const env: Record<string, string | undefined> = { AI_KEK: "not-a-kek" };
    await expect(initAi(env, deps())).rejects.toBeInstanceOf(AiConfigError);
    expect("AI_KEK" in env).toBe(false);
  });

  it("returns the suggest provider; an invalid one throws even when AI_KEK is unset, and AI_KEK is removed", async () => {
    const d = deps();
    const on = await initAi({ AI_KEK: valid, TUDO_SUGGEST_PROVIDER: "gemini" }, d);
    expect(on.ai).toEqual({ kek, suggestProvider: "gemini", claudeSuggestReady: false });
    for (const env of [
      { TUDO_SUGGEST_PROVIDER: "bogus" },
      { AI_KEK: valid, TUDO_SUGGEST_PROVIDER: "" },
    ] as Record<string, string | undefined>[]) {
      const d2 = deps();
      await expect(initAi(env, d2)).rejects.toBeInstanceOf(AiConfigError);
      expect("AI_KEK" in env).toBe(false);
      expect(d2.importKek).not.toHaveBeenCalled();
    }
  });

  it("ready '1' -> claudeSuggestReady true, no off line", async () => {
    const r = await initAi({ AI_KEK: valid, TUDO_CLAUDE_SUGGEST_READY: "1" }, deps());
    expect(r.ai).toEqual({ kek, suggestProvider: "claude", claudeSuggestReady: true });
    expect(r.lines).toEqual(["ai configured"]);
  });

  it("an invalid ready value throws even when AI_KEK is unset, AI_KEK is removed, no import", async () => {
    for (const env of [
      { TUDO_CLAUDE_SUGGEST_READY: "0" },
      { AI_KEK: valid, TUDO_CLAUDE_SUGGEST_READY: "" },
    ] as Record<string, string | undefined>[]) {
      const d2 = deps();
      await expect(initAi(env, d2)).rejects.toBeInstanceOf(AiConfigError);
      expect("AI_KEK" in env).toBe(false);
      expect(d2.importKek).not.toHaveBeenCalled();
    }
  });
});

describe("loadClaudeSuggestReady", () => {
  it("unset -> false; '1' -> true", () => {
    expect(loadClaudeSuggestReady({})).toBe(false);
    expect(loadClaudeSuggestReady({ TUDO_CLAUDE_SUGGEST_READY: "1" })).toBe(true);
  });

  it("anything else throws a fixed message with no value", () => {
    for (const v of ["", "0", "true", "TRUE", "1 ", " 1", "yes"]) {
      let msg = "";
      try {
        loadClaudeSuggestReady({ TUDO_CLAUDE_SUGGEST_READY: v });
      } catch (e) {
        expect(e).toBeInstanceOf(AiConfigError);
        msg = (e as Error).message;
      }
      expect(msg).toBe("TUDO_CLAUDE_SUGGEST_READY must be unset or 1");
    }
  });
});
