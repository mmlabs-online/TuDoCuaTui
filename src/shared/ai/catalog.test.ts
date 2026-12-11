import { describe, expect, it } from "vitest";
import {
  AI_MODELS,
  AI_PROVIDERS,
  MODEL_ID_PATTERN,
  RETIRED_MODEL_ALIASES,
  currentModelId,
  defaultModelOf,
} from "./catalog";

describe("catalog", () => {
  it("providers are exactly claude and gemini", () => {
    expect([...AI_PROVIDERS]).toEqual(["claude", "gemini"]);
  });

  it("claude has exactly the three models, Haiku is the default", () => {
    expect(AI_MODELS.claude.map((m) => m.id)).toEqual([
      "claude-opus-5-5",
      "claude-sonnet-5-5",
      "claude-haiku-5-5",
    ]);
    expect(AI_MODELS.claude.filter((m) => m.isDefault).map((m) => m.id)).toEqual([
      "claude-haiku-5-5",
    ]);
    expect(defaultModelOf("claude")).toBe("claude-haiku-5-5");
  });

  it("gemini has exactly the current models, 3.5 Flash-Lite default", () => {
    expect(AI_MODELS.gemini.map((m) => m.id)).toEqual([
      "gemini-3.8-flash",
      "gemini-3.5-flash-lite",
      "gemini-2.5-flash-lite",
    ]);
    expect(AI_MODELS.gemini.filter((m) => m.isDefault).map((m) => m.id)).toEqual([
      "gemini-3.5-flash-lite",
    ]);
    expect(defaultModelOf("gemini")).toBe("gemini-3.5-flash-lite");
    for (const m of AI_MODELS.gemini) {
      expect(Object.keys(RETIRED_MODEL_ALIASES.gemini)).not.toContain(m.id);
    }
  });

  it("currentModelId maps retired ids", () => {
    expect(currentModelId("gemini", "gemini-2.5-flash")).toBe("gemini-3.5-flash-lite");
    expect(currentModelId("gemini", "gemini-2.5-pro")).toBe("gemini-3.8-flash");
    for (const id of [
      "gemini-3.8-flash",
      "gemini-3.5-flash-lite",
      "gemini-2.5-flash-lite",
      "gemini-unknown",
      "toString",
      "__proto__",
      "constructor",
      "",
    ]) {
      expect(currentModelId("gemini", id)).toBe(id);
    }
    expect(currentModelId("claude", "gemini-2.5-flash")).toBe("gemini-2.5-flash");
    for (const p of AI_PROVIDERS) {
      const ids = AI_MODELS[p].map((m) => m.id);
      for (const target of Object.values(RETIRED_MODEL_ALIASES[p])) expect(ids).toContain(target);
    }
  });

  it("ids are unique and match the DB CHECK pattern", () => {
    for (const p of AI_PROVIDERS) {
      const ids = AI_MODELS[p].map((m) => m.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(id).toMatch(MODEL_ID_PATTERN);
      expect(AI_MODELS[p].filter((m) => m.isDefault).length).toBeLessThanOrEqual(1);
    }
  });
});
