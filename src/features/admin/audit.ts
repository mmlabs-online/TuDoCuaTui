import { characterLabel } from "@/constants/characters";
import type { AdminAuditEntry } from "@/data/aiAdmin";
import { isAdminKeyProvider } from "./adminProviders";
import { ADMIN_COPY, PROVIDER_LABELS } from "./copy";

const A = ADMIN_COPY.audit;

const num = (v: Record<string, unknown> | null, k: string): string => {
  const x = v?.[k];
  return typeof x === "number" && Number.isFinite(x) ? String(x) : A.noValue;
};
const provider = (v: Record<string, unknown> | null): string => {
  const p = v?.provider;
  return isAdminKeyProvider(p) ? PROVIDER_LABELS[p] : A.noValue;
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
    default:
      return A.unknown(e.action);
  }
}
