import { describe, expect, it } from "vitest";

import { ADMIN_ERROR_CODES } from "@/data/aiAdmin";
import { AI_ERROR_STATUS } from "@/shared/ai/errors";
import { ADMIN_COPY, ADMIN_ERRORS, adminErrorMessage, aiConfigErrorMessage } from "./copy";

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
      "account_protected",
      "confirm_mismatch",
      "deletion_too_late",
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
  it("deletion copy block is complete and states the safeguards", () => {
    const d = ADMIN_COPY.deletion;
    for (const t of [
      d.title,
      d.hint,
      d.open,
      d.purging,
      d.cancelled,
      d.dialog.title,
      d.dialog.confirm,
    ])
      expect(t.length).toBeGreaterThan(0);
    expect(Object.keys(d.protected)).toEqual(["owner", "self", "admin"]);
    expect(d.dialog.irreversible).toContain("hoàn tác");
    expect(d.dialog.identityUntouched).toContain("Identity");
    expect(d.dialog.grace).toContain("7 ngày");
    expect(d.dialog.counts(1, 2, 3, "4 KB")).toContain("4 KB");
    expect(d.scheduled("22/12/2026 03:00")).toContain("22/12/2026 03:00");
    expect(Object.keys(ADMIN_COPY.audit.actions)).toEqual(
      expect.arrayContaining([
        "account.delete_scheduled",
        "account.delete_cancelled",
        "account.delete_completed",
      ]),
    );
  });
  it("accounts copy block is complete", () => {
    const a = ADMIN_COPY.accounts;
    for (const t of [
      a.title,
      a.empty,
      a.more,
      a.moreFailed,
      a.sortHint,
      a.back,
      a.notFound,
      a.noEmail,
    ])
      expect(t.length).toBeGreaterThan(0);
    expect(Object.keys(a.sort)).toEqual(["lastActive", "credits", "storage"]);
    expect(Object.keys(a.welcome)).toEqual(["approved", "pending", "none"]);
    expect(Object.keys(a.history.bucket)).toEqual(["welcome", "monthly", "manual"]);
    expect(a.sort.storage).toBe("Dung lượng");
    expect(a.fields.storage).toBe("Dung lượng render");
  });
  it("audit copy block is complete", () => {
    const a = ADMIN_COPY.audit;
    for (const t of [a.title, a.empty, a.more, a.moreFailed, a.noValue])
      expect(t.length).toBeGreaterThan(0);
    expect(Object.keys(a.actions).sort()).toEqual([
      "account.delete_cancelled",
      "account.delete_completed",
      "account.delete_scheduled",
      "ai_key.deleted",
      "ai_key.replaced",
      "character.generated",
      "credit_settings.updated",
      "credits.manual_added",
      "welcome.approved",
    ]);
  });
  it("aiConfig copy complete; aiConfigErrorMessage maps every field x reason and unknown codes fall back to the generic message", () => {
    const c = ADMIN_COPY.aiConfig;
    const texts = [
      c.title,
      ...Object.values(c.priceLabels),
      c.capLabel,
      c.capLowerHint,
      c.capOwnerOnly,
      c.tryOnLabel,
      c.tryOnOn,
      c.tryOnOff,
      c.save,
      c.saved,
      c.confirm.title,
      c.confirm.confirm,
      c.confirm.cancel,
      c.zeroConfirm.title,
      c.zeroConfirm.confirm,
      c.zeroConfirm.cancel,
      ...Object.values(c.errors),
    ];
    for (const t of texts) expect(t.length).toBeGreaterThan(0);
    const b = { priceMax: 100, capCeilingMicroUsd: 20_000_000 };
    const pairs: [string, string][] = [
      ["body", "shape"],
      ["prices.photo_fill", "priceInvalid"],
      ["prices.suggest", "priceInvalid"],
      ["prices.outfit_render", "priceInvalid"],
      ["capMicroUsd", "capInvalid"],
      ["tryOnEnabled", "flagInvalid"],
    ];
    const seen = new Set<string>();
    for (const [f, r] of pairs) {
      const m = aiConfigErrorMessage("invalid_input", f, r, b);
      expect(m.length).toBeGreaterThan(0);
      seen.add(m);
    }
    expect(seen.size).toBe(pairs.length - 0);
    expect(aiConfigErrorMessage("invalid_input", "prices.suggest", "priceInvalid", b)).toContain(
      "0 đến 100",
    );
    expect(aiConfigErrorMessage("invalid_input", "capMicroUsd", "capInvalid", b)).toContain(
      "$20.00",
    );
    expect(aiConfigErrorMessage("forbidden", undefined, undefined, b)).toBe(c.capOwnerOnly);
    expect(aiConfigErrorMessage("invalid_input", "zzz", "yyy", b)).toBe(c.errors.invalidShape);
    expect(aiConfigErrorMessage("nope", undefined, undefined, b)).toBe(
      adminErrorMessage("internal"),
    );
  });
});
