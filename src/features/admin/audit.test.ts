import { describe, expect, it } from "vitest";

import type { AdminAuditEntry } from "@/data/aiAdmin";
import { auditSummary } from "./audit";
import { ADMIN_COPY } from "./copy";

const e = (action: string, o: Partial<AdminAuditEntry> = {}): AdminAuditEntry => ({
  id: "1",
  createdAt: "2026-12-13T10:00:00Z",
  actorUserId: "a",
  action,
  targetUserId: null,
  oldValue: null,
  newValue: null,
  ...o,
});

describe("auditSummary", () => {
  it("one Vietnamese line per action", () => {
    expect(auditSummary(e("ai_key.replaced", { newValue: { provider: "claude" } }))).toBe(
      "Đã thay key Claude",
    );
    expect(auditSummary(e("ai_key.deleted", { newValue: { provider: "openai" } }))).toBe(
      "Đã xoá key OpenAI",
    );
    expect(
      auditSummary(
        e("credit_settings.updated", {
          oldValue: { welcomeAmount: 300, monthlyAmount: 100 },
          newValue: { welcomeAmount: 400, monthlyAmount: 150 },
        }),
      ),
    ).toBe(
      "Đã đổi cài đặt tặng credit: chào mừng 300, hằng tháng 100 → chào mừng 400, hằng tháng 150",
    );
    expect(auditSummary(e("welcome.approved", { newValue: { amount: 300 } }))).toBe(
      "Đã duyệt tài khoản mới (300 credit)",
    );
    expect(auditSummary(e("credits.manual_added", { newValue: { amount: 50 } }))).toBe(
      "Đã cộng 50 credit",
    );
    expect(
      auditSummary(e("character.generated", { newValue: { character: "nu", version: 2 } })),
    ).toMatch(/^Đã tạo ảnh gốc .+ \(v2\)$/);
  });

  it("account deletion lines show the purge date-time in UTC+7; a missing or invalid value gives ?", () => {
    const at = "2026-12-21T20:00:00.000Z";
    expect(auditSummary(e("account.delete_scheduled", { newValue: { purgeAfter: at } }))).toBe(
      "Đã lên lịch xoá tài khoản (lúc 22/12/2026 03:00)",
    );
    expect(auditSummary(e("account.delete_cancelled", { oldValue: { purgeAfter: at } }))).toBe(
      "Đã huỷ lịch xoá tài khoản (dự kiến 22/12/2026 03:00)",
    );
    expect(auditSummary(e("account.delete_completed", { newValue: { items: 3 } }))).toBe(
      "Đã xoá xong dữ liệu tài khoản",
    );
    expect(auditSummary(e("account.delete_scheduled"))).toContain("?");
    expect(
      auditSummary(e("account.delete_cancelled", { oldValue: { purgeAfter: "nope" } })),
    ).toContain("?");
    expect(auditSummary(e("account.delete_scheduled", { newValue: { purgeAfter: 5 } }))).toContain(
      "?",
    );
  });

  it("key actions show only the provider, nothing else from the values", () => {
    const s = auditSummary(
      e("ai_key.replaced", { newValue: { provider: "gemini", keyHint: "••••abcd", k: "SECRET" } }),
    );
    expect(s).toBe("Đã thay key Gemini");
  });

  it("unknown action returns the raw name; missing or odd values never throw", () => {
    expect(auditSummary(e("future.thing"))).toBe("future.thing");
    for (const action of Object.keys(ADMIN_COPY.audit.actions)) {
      expect(() => auditSummary(e(action))).not.toThrow();
      expect(() =>
        auditSummary(
          e(action, {
            oldValue: { welcomeAmount: "x" },
            newValue: { provider: 5, amount: NaN, character: 1 },
          }),
        ),
      ).not.toThrow();
      expect(auditSummary(e(action)).length).toBeGreaterThan(0);
    }
  });
});
