import { describe, expect, it } from "vitest";

import { AI_CLIENT_ERROR_CODES, AI_ERROR_STATUS } from "@/shared/ai/errors";
import { AI_ERRORS, CREDITS_COPY, SETTINGS_COPY, aiErrorMessage } from "./copy";

describe("settings copy", () => {
  it("has a non-empty message for every AI error code", () => {
    for (const code of [...Object.keys(AI_ERROR_STATUS), ...AI_CLIENT_ERROR_CODES]) {
      expect(aiErrorMessage(code).length).toBeGreaterThan(0);
      expect(Object.prototype.hasOwnProperty.call(AI_ERRORS, code)).toBe(true);
    }
  });
  it("adds the request id to internal errors and falls back for unknown codes", () => {
    expect(aiErrorMessage("internal", "r1")).toContain("r1");
    expect(aiErrorMessage("conflict")).toBe(AI_ERRORS.internal);
  });
  it("does not mention server-only names", () => {
    const all = JSON.stringify([AI_ERRORS, SETTINGS_COPY]);
    expect(all).not.toContain("AI_KEK");
    expect(all).not.toContain("ai_settings");
  });

  describe("CREDITS_COPY", () => {
    it("state messages are distinct, non-empty and NFC", () => {
      const v = Object.values(CREDITS_COPY.states);
      expect(new Set(v).size).toBe(v.length);
      for (const s of v) {
        expect(s.length).toBeGreaterThan(0);
        expect(s).toBe(s.normalize("NFC"));
      }
      expect(CREDITS_COPY.states.capOff).toBe(AI_ERRORS.ai_cap_reached);
    });
    it("period is a string split, not a Date", () => {
      expect(CREDITS_COPY.period("2026-01")).toBe("01/2026");
      expect(CREDITS_COPY.period("2026-12")).toBe("12/2026");
      expect(CREDITS_COPY.period("oops")).toBe("oops");
    });
    it("cost, balance and batch texts", () => {
      expect(CREDITS_COPY.cost(1)).toBe("· 1 credit");
      expect(CREDITS_COPY.balance(5)).toBe("Còn 5 credit");
      expect(CREDITS_COPY.batch(3, 2)).toBe("3 ảnh × 2 credit = 6 credit");
    });
    it("has no key-form strings", () => {
      expect(JSON.stringify([SETTINGS_COPY, CREDITS_COPY])).not.toMatch(/API key|Dán/);
    });
  });
});
