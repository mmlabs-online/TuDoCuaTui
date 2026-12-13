import { describe, expect, it } from "vitest";

import { ADMIN_ERROR_CODES } from "@/data/aiAdmin";
import { AI_ERROR_STATUS } from "@/shared/ai/errors";
import { ADMIN_COPY, ADMIN_ERRORS, adminErrorMessage } from "./copy";

describe("admin copy", () => {
  it("has a message for every admin and AI error code", () => {
    for (const code of [...ADMIN_ERROR_CODES, ...Object.keys(AI_ERROR_STATUS), "network"]) {
      expect(adminErrorMessage(code).length).toBeGreaterThan(0);
    }
    expect(adminErrorMessage("forbidden")).toBe(ADMIN_ERRORS.forbidden);
    for (const code of [
      "invalid_input",
      "unknown_user",
      "grant_key_mismatch",
      "conflict",
      "photos_unavailable",
      "character_store_failed",
    ] as const) {
      expect(adminErrorMessage(code)).toBe(ADMIN_ERRORS[code]);
      expect(adminErrorMessage(code)).not.toBe(adminErrorMessage("internal"));
    }
  });
  it("falls back to the generic message for an unknown code", () => {
    expect(adminErrorMessage("nope")).toBe(adminErrorMessage("internal"));
  });
  it("keeps server-only names out of the copy", () => {
    const text = JSON.stringify([ADMIN_COPY, ADMIN_ERRORS]);
    for (const secret of ["AI_KEK", "ai_app_keys", "TUDO_OWNER_SUB"]) {
      expect(text).not.toContain(secret);
    }
  });
  it("audit copy block is complete", () => {
    const a = ADMIN_COPY.audit;
    for (const t of [a.title, a.empty, a.more, a.moreFailed, a.noValue])
      expect(t.length).toBeGreaterThan(0);
    expect(Object.keys(a.actions).sort()).toEqual([
      "ai_key.deleted",
      "ai_key.replaced",
      "character.generated",
      "credit_settings.updated",
      "credits.manual_added",
      "welcome.approved",
    ]);
  });
});
