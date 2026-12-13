import type { RenderLookup, RenderRequest, RenderResult } from "@/data/aiRender";
import type { AiLoad } from "@/features/items/aiFill";

export type RenderAction = "render" | "redraw";
export type BlockedReason =
  | "ai_off"
  | "cap_off"
  | "welcome_pending"
  | "out_of_credit"
  | "not_configured"
  | "nothing_to_draw"
  | "tryon_off";

export type RenderAvailability =
  | { kind: "loading" | "load_error" | "checking" }
  | { kind: "free"; renderId: string }
  | { kind: Exclude<BlockedReason, "not_configured"> }
  | { kind: "ready"; cost: number; total: number };

/** What a tap would do. A cost of 0 is checked first and never depends on the credit gates (D59 (4)). */
export function aiRenderAvailability(
  load: AiLoad,
  lookup: RenderLookup | null,
  action: RenderAction,
): RenderAvailability {
  if (lookup === null) return { kind: "checking" };
  if (action === "render" && lookup.cost === 0) {
    return lookup.renderId !== null
      ? { kind: "free", renderId: lookup.renderId }
      : { kind: "nothing_to_draw" };
  }
  if (load.state === "loading") return { kind: "loading" };
  if (load.state === "error") return { kind: "load_error" };
  const { view } = load;
  if (!view.render.enabled) return { kind: "tryon_off" };
  if (view.render.provider === null) return { kind: "ai_off" };
  if (view.render.capReached) return { kind: "cap_off" };
  const cost = action === "redraw" ? view.costs.outfit_render : lookup.cost;
  const total = view.balance.total;
  if (total < cost)
    return { kind: view.welcome === "pending" ? "welcome_pending" : "out_of_credit" };
  return { kind: "ready", cost, total };
}

export interface TryOnSelection {
  itemIds: string[];
  characterId: string;
}

type Previous = { renderId: string; stale: boolean } | null;

interface ReadyState {
  kind: "ready";
  seq: number;
  selection: TryOnSelection;
  lookup: RenderLookup;
}

interface DoneState {
  kind: "done";
  seq: number;
  selection: TryOnSelection;
  renderId: string;
  stale: boolean;
  notShown: string[];
  cached: boolean;
  source: "lookup" | "render";
  /** The lookup from before the render (availability input for redraw). Its `renderId`/`cost` may be stale: read `done.renderId`. */
  lookup: RenderLookup;
}

type Back = ReadyState | DoneState;

export type TryOnState =
  | { kind: "idle"; seq: number }
  | { kind: "looking"; seq: number; selection: TryOnSelection }
  | ReadyState
  | {
      kind: "needs_notice";
      seq: number;
      intent: RenderRequest;
      cost: number;
      notice: boolean;
      back: Back;
      previous: Previous;
    }
  | {
      kind: "generating";
      seq: number;
      intent: RenderRequest;
      cost: number;
      back: Back;
      previous: Previous;
    }
  | DoneState
  | { kind: "failed"; seq: number; phase: "lookup"; selection: TryOnSelection }
  | {
      kind: "failed";
      seq: number;
      phase: "render";
      intent: RenderRequest;
      cost: number;
      code: string;
      status: number;
      requestId?: string;
      keyKept: boolean;
      back: Back;
      previous: Previous;
    }
  | { kind: "blocked"; seq: number; selection: TryOnSelection; reason: BlockedReason };

interface TapPayload {
  availability: RenderAvailability;
  noticeAccepted: boolean;
}

export type TryOnEvent =
  | { type: "OPEN"; selection: TryOnSelection }
  | { type: "CLOSE" }
  | { type: "LOOKUP_OK"; seq: number; lookup: RenderLookup }
  | { type: "LOOKUP_FAILED"; seq: number; code: string }
  | ({ type: "TAP_RENDER" } & TapPayload)
  | ({ type: "TAP_REDRAW" } & TapPayload)
  | ({ type: "TAP_RETRY" } & TapPayload)
  | { type: "ACCEPT_NOTICE" }
  | { type: "DECLINE_NOTICE" }
  | { type: "RENDER_OK"; seq: number; result: RenderResult }
  | {
      type: "RENDER_FAILED";
      seq: number;
      code: string;
      status: number;
      requestId?: string;
      keyKept: boolean;
    };

export const initialTryOn: TryOnState = { kind: "idle", seq: 0 };

const sameSelection = (a: TryOnSelection, b: TryOnSelection) =>
  a.characterId === b.characterId &&
  a.itemIds.length === b.itemIds.length &&
  [...a.itemIds].sort().join("\n") === [...b.itemIds].sort().join("\n");

const toDone = (
  seq: number,
  selection: TryOnSelection,
  r: { renderId: string; stale: boolean; notShown: string[] },
  cached: boolean,
  source: "lookup" | "render",
  lookup: RenderLookup,
): DoneState => ({ kind: "done", seq, selection, ...r, cached, source, lookup });

const BLOCKING: ReadonlySet<string> = new Set([
  "ai_off",
  "cap_off",
  "welcome_pending",
  "out_of_credit",
  "nothing_to_draw",
]);

/** The only path from a tap to `generating`. A paid tap needs the notice (and a redraw its cost confirmation) first. */
function startPaid(
  state: TryOnState,
  intent: RenderRequest,
  availability: RenderAvailability,
  noticeAccepted: boolean,
  forceConfirm: boolean,
  back: Back,
  previous: Previous,
): TryOnState {
  if (availability.kind === "ready") {
    const { cost } = availability;
    if (noticeAccepted && !forceConfirm) {
      return { kind: "generating", seq: state.seq + 1, intent, cost, back, previous };
    }
    return {
      kind: "needs_notice",
      seq: state.seq,
      intent,
      cost,
      notice: !noticeAccepted,
      back,
      previous,
    };
  }
  if (BLOCKING.has(availability.kind)) {
    return {
      kind: "blocked",
      seq: state.seq,
      selection: selectionOf(intent),
      reason: availability.kind as BlockedReason,
    };
  }
  return state; // loading, load_error, checking, free: nothing to start
}

const selectionOf = (i: RenderRequest): TryOnSelection => ({
  itemIds: i.itemIds,
  characterId: i.characterId,
});

const intentOf = (s: TryOnSelection, redraw: boolean): RenderRequest => ({
  itemIds: s.itemIds,
  characterId: s.characterId,
  redraw,
});

const BLOCKING_RENDER_CODES: Record<string, BlockedReason> = {
  credits_exhausted: "out_of_credit",
  welcome_pending: "welcome_pending",
  ai_cap_reached: "cap_off",
  not_configured: "not_configured",
  tryon_off: "tryon_off",
};

export function tryOnReducer(state: TryOnState, event: TryOnEvent): TryOnState {
  switch (event.type) {
    case "OPEN": {
      if (
        state.kind === "generating" &&
        sameSelection(selectionOf(state.intent), event.selection)
      ) {
        return state;
      }
      return { kind: "looking", seq: state.seq + 1, selection: event.selection };
    }
    case "CLOSE":
      return { kind: "idle", seq: state.seq };
    case "LOOKUP_OK": {
      if (state.kind !== "looking" || event.seq !== state.seq) return state;
      const { selection } = state;
      const { lookup } = event;
      if (lookup.cost === 0) {
        return lookup.renderId !== null
          ? toDone(
              state.seq,
              selection,
              { ...lookup, renderId: lookup.renderId },
              true,
              "lookup",
              lookup,
            )
          : { kind: "blocked", seq: state.seq, selection, reason: "nothing_to_draw" };
      }
      return { kind: "ready", seq: state.seq, selection, lookup };
    }
    case "LOOKUP_FAILED": {
      if (state.kind !== "looking" || event.seq !== state.seq) return state;
      if (event.code === "not_configured") {
        return {
          kind: "blocked",
          seq: state.seq,
          selection: state.selection,
          reason: "not_configured",
        };
      }
      return { kind: "failed", seq: state.seq, phase: "lookup", selection: state.selection };
    }
    case "TAP_RENDER": {
      if (state.kind !== "ready") return state;
      const { availability } = event;
      if (availability.kind === "free") {
        return toDone(
          state.seq,
          state.selection,
          { ...state.lookup, renderId: availability.renderId },
          true,
          "lookup",
          state.lookup,
        );
      }
      return startPaid(
        state,
        intentOf(state.selection, false),
        availability,
        event.noticeAccepted,
        false,
        state,
        null,
      );
    }
    case "TAP_REDRAW": {
      let back: Back;
      let previous: Previous;
      if (state.kind === "done") {
        back = state;
        previous = { renderId: state.renderId, stale: state.stale };
      } else if (state.kind === "ready" && state.lookup.renderId !== null) {
        back = state;
        previous = { renderId: state.lookup.renderId, stale: state.lookup.stale };
      } else {
        return state;
      }
      return startPaid(
        state,
        intentOf(back.selection, true),
        event.availability,
        event.noticeAccepted,
        true,
        back,
        previous,
      );
    }
    case "TAP_RETRY": {
      if (state.kind !== "failed") return state;
      if (state.phase === "lookup") {
        return { kind: "looking", seq: state.seq + 1, selection: state.selection };
      }
      const { intent, cost, back, previous } = state;
      if (state.keyKept) {
        return event.noticeAccepted
          ? { kind: "generating", seq: state.seq + 1, intent, cost, back, previous }
          : { kind: "needs_notice", seq: state.seq, intent, cost, notice: true, back, previous };
      }
      return startPaid(
        state,
        intent,
        event.availability,
        event.noticeAccepted,
        intent.redraw,
        back,
        previous,
      );
    }
    case "ACCEPT_NOTICE": {
      if (state.kind !== "needs_notice") return state;
      const { intent, cost, back, previous } = state;
      return { kind: "generating", seq: state.seq + 1, intent, cost, back, previous };
    }
    case "DECLINE_NOTICE":
      return state.kind === "needs_notice" ? { ...state.back, seq: state.seq } : state;
    case "RENDER_OK": {
      if (state.kind !== "generating" || event.seq !== state.seq) return state;
      const selection = selectionOf(state.intent);
      const { result } = event;
      if (result.renderId === null) {
        return { kind: "blocked", seq: state.seq, selection, reason: "nothing_to_draw" };
      }
      return toDone(
        state.seq,
        selection,
        { renderId: result.renderId, stale: result.stale, notShown: result.notShown },
        result.cached,
        "render",
        state.back.lookup,
      );
    }
    case "RENDER_FAILED": {
      if (state.kind !== "generating" || event.seq !== state.seq) return state;
      const reason = BLOCKING_RENDER_CODES[event.code];
      if (reason) {
        return { kind: "blocked", seq: state.seq, selection: selectionOf(state.intent), reason };
      }
      const { intent, cost, back, previous } = state;
      return {
        kind: "failed",
        seq: state.seq,
        phase: "render",
        intent,
        cost,
        code: event.code,
        status: event.status,
        requestId: event.requestId,
        keyKept: event.keyKept,
        back,
        previous,
      };
    }
    default:
      return state;
  }
}
