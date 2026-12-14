import { useEffect, useId, useMemo } from "react";
import { Btn } from "@/components/Btn";
import { Icon } from "@/components/Icon";
import type { AiRenderClient } from "@/data/aiRender";
import type { AiLoad } from "@/features/items/aiFill";
import { TRYON_COPY as COPY } from "@/features/outfits/copy";
import { CREDITS_COPY, aiErrorMessage } from "@/features/settings/copy";
import type { Item } from "@/types/item";
import type { BlockedReason, TryOnSelection } from "./tryOn";
import { selectionKey, useTryOn } from "./useTryOn";

interface Props {
  client: AiRenderClient;
  pieces: Item[];
  characterId: string | null;
  characterName: string;
  load: AiLoad;
  onSpent: () => void;
  onCreditsRetry: () => void;
  onBusy: (delta: number) => void;
}

export function TryOnPanel({
  client,
  pieces,
  characterId,
  characterName,
  load,
  onSpent,
  onCreditsRetry,
  onBusy,
}: Props) {
  const titleId = useId();
  const ids = pieces.map((p) => p.id);
  const key = characterId === null ? "" : selectionKey({ itemIds: ids, characterId });
  // Memoised by key so a re-render with the same pieces never looks like a selection change.
  // Deps are [key] on purpose: `ids` is rebuilt every render and `key` already encodes it.
  const selection = useMemo<TryOnSelection | null>(
    () => (characterId === null ? null : { itemIds: ids, characterId }),
    [key],
  );
  const t = useTryOn({ client, selection, load, onSpent, onBusy });
  const { state, availability, redrawAvailability, image } = t;
  // The panel is shown only on an expanded card ("Xem chi tiết", free): it checks the cost at once (a free read,
  // never a render), and again once a character becomes available.
  const idle = state.kind === "idle";
  useEffect(() => {
    if (idle && selection) t.open();
    // Deps exclude `t`: its open() is rebuilt every render and reads the latest selection itself.
  }, [idle, selection]);

  const names = (list: string[]) =>
    list.flatMap((id) => {
      const p = pieces.find((x) => x.id === id);
      return p ? [p.name || p.category] : [];
    });
  const notShown = (list: string[]) =>
    list.length > 0 ? <p className="outfit-render-note">{COPY.notShown(names(list))}</p> : null;

  const total = load.state === "loaded" ? load.view.balance.total : 0;
  const blockedNote = (reason: BlockedReason, cost: number | null) => {
    if (reason === "ai_off") return COPY.blocked.aiOff;
    if (reason === "cap_off") return CREDITS_COPY.states.capOff;
    if (reason === "welcome_pending") return CREDITS_COPY.states.welcomePending;
    if (reason === "not_configured") return COPY.blocked.notConfigured;
    if (reason === "nothing_to_draw") return COPY.blocked.nothingToDraw;
    if (reason === "tryon_off") return COPY.blocked.tryOnOff;
    return cost !== null && total > 0
      ? COPY.blocked.short(total, cost)
      : CREDITS_COPY.states.outOfCredit;
  };
  const blocked = (reason: BlockedReason, cost: number | null) => (
    <>
      {reason !== "nothing_to_draw" && reason !== "tryon_off" && (
        <Btn kind="secondary" disabled>
          {COPY.open}
        </Btn>
      )}
      <p className="outfit-render-note" role="alert">
        {blockedNote(reason, cost)}
      </p>
    </>
  );

  const frame = (dim: boolean, skeleton: boolean) => {
    if (image.kind === "failed") {
      return (
        <div className="outfit-render-actions">
          <p className="outfit-render-error" role="alert">
            {COPY.image.failed}
          </p>
          <button className="text-btn" onClick={t.retryImage}>
            {COPY.retry}
          </button>
        </div>
      );
    }
    if (image.kind === "ready") {
      return (
        <div className={"outfit-render-frame" + (dim ? " outfit-render-frame--stale" : "")}>
          <img
            src={image.url}
            alt={COPY.image.alt(characterName)}
            width={1024}
            height={1536}
            decoding="async"
          />
        </div>
      );
    }
    if (!skeleton && image.kind === "none") return null;
    return (
      <div className="outfit-render-frame" aria-hidden="true">
        <div className="outfit-render-skeleton" />
      </div>
    );
  };

  let body: React.ReactNode = null;
  switch (state.kind) {
    case "looking":
      body = (
        <Btn kind="secondary" disabled>
          {COPY.checking}
        </Btn>
      );
      break;
    case "ready":
      if (availability?.kind === "ready") {
        body = (
          <>
            <Btn kind="secondary" onClick={t.tapRender}>
              <Icon name="image" />
              {COPY.withCost(availability.cost)}
            </Btn>
            {notShown(state.lookup.notShown)}
          </>
        );
      } else if (availability?.kind === "free") {
        body = (
          <Btn kind="secondary" onClick={t.tapRender}>
            {COPY.viewSaved}
          </Btn>
        );
      } else if (availability?.kind === "load_error") {
        body = (
          <>
            <Btn kind="secondary" disabled>
              {COPY.open}
            </Btn>
            <div className="outfit-render-actions">
              <p className="outfit-render-note" role="alert">
                {COPY.creditsFailed}
              </p>
              <button className="text-btn" onClick={onCreditsRetry}>
                {COPY.retry}
              </button>
            </div>
          </>
        );
      } else if (
        availability &&
        availability.kind !== "checking" &&
        availability.kind !== "loading"
      ) {
        body = blocked(availability.kind, state.lookup.cost);
      } else {
        body = (
          <Btn kind="secondary" disabled>
            {COPY.checking}
          </Btn>
        );
      }
      break;
    case "blocked":
      body = blocked(state.reason, null);
      break;
    case "needs_notice":
      body = (
        <>
          {state.previous && frame(false, false)}
          <div className="outfit-render-notice" role="dialog" aria-labelledby={titleId}>
            {state.notice && (
              <>
                <b id={titleId}>{COPY.notice.title}</b>
                <p>{COPY.notice.body}</p>
              </>
            )}
            {state.intent.redraw && (
              <p id={state.notice ? undefined : titleId}>{COPY.redraw.confirm(state.cost)}</p>
            )}
            <div className="outfit-render-actions outfit-render-actions--stack">
              <Btn kind="primary" onClick={t.accept}>
                {state.notice ? COPY.notice.accept(state.cost) : COPY.redraw.label(state.cost)}
              </Btn>
              <Btn kind="secondary" onClick={t.decline}>
                {state.notice ? COPY.notice.later : COPY.redraw.cancel}
              </Btn>
            </div>
          </div>
        </>
      );
      break;
    case "generating":
      body = (
        <>
          {frame(true, true)}
          <p className="outfit-render-note" role="status" aria-busy="true">
            {COPY.generating}
          </p>
          {t.slow && <p className="outfit-render-note">{COPY.slow}</p>}
        </>
      );
      break;
    case "done":
      body = (
        <>
          {frame(false, true)}
          {(state.source === "lookup" || state.cached) && (
            <p className="outfit-render-note">{COPY.cached}</p>
          )}
          {state.stale && <p className="outfit-render-note">{COPY.stale}</p>}
          {notShown(state.notShown)}
          {redrawAvailability?.kind === "ready" ? (
            <Btn kind="secondary" onClick={t.tapRedraw}>
              {COPY.redraw.label(redrawAvailability.cost)}
            </Btn>
          ) : (
            // Too few credits for a redraw: show it off, with why. When the feature is off it stays hidden.
            (redrawAvailability?.kind === "out_of_credit" ||
              redrawAvailability?.kind === "welcome_pending") && (
              <>
                <Btn kind="secondary" disabled>
                  {COPY.redraw.label(load.state === "loaded" ? load.view.costs.outfit_render : 0)}
                </Btn>
                <p className="outfit-render-note" role="alert">
                  {blockedNote(
                    redrawAvailability.kind,
                    load.state === "loaded" ? load.view.costs.outfit_render : null,
                  )}
                </p>
              </>
            )
          )}
        </>
      );
      break;
    case "failed":
      body =
        state.phase === "lookup" ? (
          <div className="outfit-render-actions">
            <p className="outfit-render-error" role="alert">
              {COPY.lookupFailed}
            </p>
            <button className="text-btn" onClick={t.tapRetry}>
              {COPY.retry}
            </button>
          </div>
        ) : (
          <>
            {state.previous && frame(false, false)}
            <p className="outfit-render-error" role="alert">
              {COPY.failed} {aiErrorMessage(state.code, state.requestId)}
            </p>
            <p className="outfit-render-note">{state.keyKept ? COPY.retryFree : COPY.noCharge}</p>
            <Btn kind="secondary" onClick={t.tapRetry}>
              {COPY.retry}
            </Btn>
          </>
        );
      break;
    default:
      break;
  }

  if (state.kind === "idle") {
    // No character to draw on yet (the modal explains why): the paid action is visible but off.
    body = (
      <Btn kind="secondary" disabled>
        {COPY.open}
      </Btn>
    );
  }

  return <div className="outfit-render">{body}</div>;
}
