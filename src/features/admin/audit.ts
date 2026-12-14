import { characterLabel } from "@/constants/characters";
import type { AdminAuditEntry } from "@/data/aiAdmin";
import { isAdminKeyProvider } from "./adminProviders";
import { ADMIN_COPY, PROVIDER_LABELS } from "./copy";
import { dateTimeLabel } from "./format";

const A = ADMIN_COPY.audit;

const num = (v: Record<string, unknown> | null, k: string): string => {
  const x = v?.[k];
  return typeof x === "number" && Number.isFinite(x) ? String(x) : A.noValue;
};
const provider = (v: Record<string, unknown> | null): string => {
  const p = v?.provider;
  return isAdminKeyProvider(p) ? PROVIDER_LABELS[p] : A.noValue;
};

/** `purgeAfter` as UTC+7 date-time; missing or invalid gives the no-value mark. */
const when = (v: Record<string, unknown> | null): string => {
  const x = v?.purgeAfter;
  return (typeof x === "string" && dateTimeLabel(x)) || A.noValue;
};

/** One Vietnamese line for an audit entry. Reads values defensively; key actions show only the provider. */
export function auditSummary(e: AdminAuditEntry): string {
  const { oldValue: o, newValue: n } = e;
  switch (e.action) {
    case "ai_key.replaced":
      return A.actions["ai_key.replaced"](provider(n));
    case "ai_key.deleted":
      return A.actions["ai_key.deleted"](provider(n));
    case "credit_settings.updated":
      return A.actions["credit_settings.updated"](
        A.settings(num(o, "welcomeAmount"), num(o, "monthlyAmount")),
        A.settings(num(n, "welcomeAmount"), num(n, "monthlyAmount")),
      );
    case "welcome.approved":
      return A.actions["welcome.approved"](num(n, "amount"));
    case "credits.manual_added":
      return A.actions["credits.manual_added"](num(n, "amount"));
    case "character.generated": {
      const c = typeof n?.character === "string" ? n.character : "";
      return A.actions["character.generated"](
        (c && characterLabel(c)) || c || A.noValue,
        `v${num(n, "version")}`,
      );
    }
    case "account.delete_scheduled":
      return A.actions["account.delete_scheduled"](when(n));
    case "account.delete_cancelled":
      return A.actions["account.delete_cancelled"](when(o));
    case "account.delete_completed":
      return A.actions["account.delete_completed"]();
    default:
      return A.unknown(e.action);
  }
}
