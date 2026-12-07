import type { AiAvailability } from "@/features/items/aiFill";
import { EDITOR_COPY } from "@/features/items/copy";
import { AI_ERRORS, CREDITS_COPY, SETTINGS_COPY } from "./copy";

const BLOCKED = {
  cap_off: CREDITS_COPY.states.capOff,
  welcome_pending: CREDITS_COPY.states.welcomePending,
  out_of_credit: CREDITS_COPY.states.outOfCredit,
  misconfigured: AI_ERRORS.server_misconfigured,
} as const;

/** The one presenter for "can I use AI now, and what does it cost": Editor, bulk import, outfits and the panel. */
export function AiStateNote({
  availability: a,
  onRetry,
  disclosure,
}: {
  availability: AiAvailability;
  onRetry?: () => void;
  /** Overrides the default provider disclosure (the import flow has its own wording). */
  disclosure?: (provider: string) => string;
}) {
  if (a.kind === "loading") return null;
  if (a.kind === "ready" || a.kind === "no_photo") {
    const text = (disclosure ?? EDITOR_COPY.ai.disclosure)(
      SETTINGS_COPY.providerOptions[a.provider],
    );
    return (
      <small role="status" className="ai-fill-note">
        {CREDITS_COPY.balance(a.total)} · {text}
      </small>
    );
  }
  if (a.kind === "load_error") {
    return (
      <small className="ai-fill-note">
        {EDITOR_COPY.ai.loadFailed}{" "}
        <button type="button" className="ai-fill-link" onClick={onRetry}>
          {EDITOR_COPY.ai.retry}
        </button>
      </small>
    );
  }
  return (
    <small role="alert" className="ai-fill-note">
      {BLOCKED[a.kind]}
    </small>
  );
}
