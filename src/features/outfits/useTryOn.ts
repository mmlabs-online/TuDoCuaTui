import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AiCharacter, AiRenderClient } from "@/data/aiRender";
import { ApiError } from "@/data/apiErrors";
import { AiSettingsError } from "@/data/aiSettings";
import type { AiLoad } from "@/features/items/aiFill";
import { createRenderOpKeys, renderFingerprint, renderOutcome } from "./renderOpKeys";
import {
  aiRenderAvailability,
  initialTryOn,
  tryOnReducer,
  type RenderAvailability,
  type TryOnEvent,
  type TryOnSelection,
  type TryOnState,
} from "./tryOn";
import { loadNoticeAccepted, saveNoticeAccepted } from "./tryOnPrefs";

/** A render that takes longer than this gets a "still working" line; nothing is sent again. */
export const TRYON_SLOW_MS = 120_000;

export type TryOnImage =
  | { kind: "none" }
  | { kind: "loading" }
  | { kind: "ready"; url: string }
  | { kind: "failed" };

/** One `characters()` read per modal (free, read-only). */
export function useTryOnCharacters(client?: AiRenderClient) {
  const [status, setStatus] = useState<"loading" | "failed" | "loaded">("loading");
  const [list, setList] = useState<AiCharacter[]>([]);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!client) return;
    const ac = new AbortController();
    client.characters(ac.signal).then(
      (l) => {
        if (ac.signal.aborted) return;
        setList(l);
        setStatus("loaded");
      },
      () => {
        if (!ac.signal.aborted) setStatus("failed");
      },
    );
    return () => ac.abort();
  }, [client, attempt]);
  const retry = useCallback(() => {
    setStatus("loading");
    setAttempt((a) => a + 1);
  }, []);
  return { status, list, retry };
}

export const selectionKey = (s: TryOnSelection) =>
  `${s.characterId}|${[...s.itemIds].sort().join(",")}`;

/** The render whose picture the panel shows (the old one stays visible while a redraw runs). */
function shownRenderId(s: TryOnState): string | null {
  switch (s.kind) {
    case "done":
      return s.renderId;
    case "needs_notice":
    case "generating":
      return s.previous?.renderId ?? null;
    case "failed":
      return s.phase === "render" ? (s.previous?.renderId ?? null) : null;
    default:
      return null;
  }
}

export interface UseTryOnArgs {
  client: AiRenderClient;
  selection: TryOnSelection | null;
  load: AiLoad;
  onSpent: () => void;
  onBusy: (delta: number) => void;
}

export function useTryOn({ client, selection, load, onSpent, onBusy }: UseTryOnArgs) {
  const [state, setState] = useState<TryOnState>(initialTryOn);
  const stateRef = useRef<TryOnState>(initialTryOn);
  const [opKeys] = useState(() => createRenderOpKeys());
  const mounted = useRef(true);
  const lookupAc = useRef<AbortController | null>(null);
  const spentRef = useRef(onSpent);
  const relooked = useRef(new Set<string>());
  const [imageAttempt, setImageAttempt] = useState(0);
  const [image, setImage] = useState<TryOnImage>({ kind: "none" });
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    spentRef.current = onSpent;
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      lookupAc.current?.abort();
    };
  }, []);

  // The only place a request starts: from the call stack of a dispatch, never from an effect (A26).
  const dispatch = useMemo(() => {
    function runLookup(seq: number, sel: TryOnSelection) {
      lookupAc.current?.abort();
      const ac = new AbortController();
      lookupAc.current = ac;
      client.lookup(sel, ac.signal).then(
        (lookup) => {
          if (!ac.signal.aborted) run({ type: "LOOKUP_OK", seq, lookup });
        },
        (e) => {
          if (ac.signal.aborted) return;
          run({
            type: "LOOKUP_FAILED",
            seq,
            code: e instanceof AiSettingsError ? e.code : "internal",
          });
        },
      );
    }

    async function send(s: Extract<TryOnState, { kind: "generating" }>) {
      let fp: string | null = null;
      try {
        fp = await renderFingerprint(s.intent);
        const key = opKeys.keyFor(fp);
        // No signal: a paid POST is never aborted (A20).
        const result = await client.render(s.intent, key);
        opKeys.settle(fp, "definitive");
        run({ type: "RENDER_OK", seq: s.seq, result });
      } catch (e) {
        const outcome = fp === null ? "definitive" : renderOutcome(e);
        if (fp !== null) opKeys.settle(fp, outcome);
        const known = e instanceof AiSettingsError;
        run({
          type: "RENDER_FAILED",
          seq: s.seq,
          code: known ? e.code : fp === null ? "internal" : "network",
          status: known ? e.status : 0,
          requestId: known ? e.requestId : undefined,
          keyKept: outcome === "unknown",
        });
      } finally {
        spentRef.current();
      }
    }

    function run(event: TryOnEvent) {
      if (!mounted.current) return;
      const prev = stateRef.current;
      const next = tryOnReducer(prev, event);
      if (next === prev) return;
      stateRef.current = next;
      setState(next);
      if (next.kind === "looking" && (prev.kind !== "looking" || prev.seq !== next.seq)) {
        runLookup(next.seq, next.selection);
      } else if (next.kind === "generating") {
        void send(next);
      }
    }
    return run;
  }, [client, opKeys]);

  const open = () => {
    if (selection) dispatch({ type: "OPEN", selection });
  };
  const close = () => dispatch({ type: "CLOSE" });

  // A character or item change re-checks the cost of an open panel (a free read); it never renders.
  useEffect(() => {
    const k = stateRef.current.kind;
    if (selection && k !== "idle" && k !== "generating") dispatch({ type: "OPEN", selection });
  }, [selection, dispatch]);

  // A selection that changed while a render was generating was skipped above. When the panel finishes
  // (done or failed) and its selection no longer matches the card, re-run the free lookup; never render.
  const finishedKind = state.kind === "done" || state.kind === "failed" ? state.kind : null;
  useEffect(() => {
    const s = stateRef.current;
    if (!selection || (s.kind !== "done" && s.kind !== "failed")) return;
    const shown = s.kind === "done" || s.phase === "lookup" ? s.selection : s.back.selection;
    if (selectionKey(shown) !== selectionKey(selection)) dispatch({ type: "OPEN", selection });
  }, [finishedKind, selection, dispatch]);

  const tapRender = () => {
    const s = stateRef.current;
    if (s.kind !== "ready") return;
    dispatch({
      type: "TAP_RENDER",
      availability: aiRenderAvailability(load, s.lookup, "render"),
      noticeAccepted: loadNoticeAccepted(),
    });
  };
  const tapRedraw = () => {
    const s = stateRef.current;
    if (s.kind !== "done" && s.kind !== "ready") return;
    dispatch({
      type: "TAP_REDRAW",
      availability: aiRenderAvailability(load, s.lookup, "redraw"),
      noticeAccepted: loadNoticeAccepted(),
    });
  };
  const tapRetry = () => {
    const s = stateRef.current;
    if (s.kind !== "failed") return;
    const availability: RenderAvailability =
      s.phase === "render"
        ? aiRenderAvailability(load, s.back.lookup, s.intent.redraw ? "redraw" : "render")
        : { kind: "checking" };
    dispatch({ type: "TAP_RETRY", availability, noticeAccepted: loadNoticeAccepted() });
  };
  const accept = () => {
    const s = stateRef.current;
    if (s.kind === "needs_notice" && s.notice) saveNoticeAccepted();
    dispatch({ type: "ACCEPT_NOTICE" });
  };
  const decline = () => dispatch({ type: "DECLINE_NOTICE" });
  const retryImage = () => setImageAttempt((a) => a + 1);

  const availability =
    state.kind === "ready" ? aiRenderAvailability(load, state.lookup, "render") : null;
  const redrawAvailability =
    state.kind === "done" ? aiRenderAvailability(load, state.lookup, "redraw") : null;

  // The picture, fetched with the bearer as a blob URL (D48); revoked on change and on unmount.
  const shownId = shownRenderId(state);
  useEffect(() => {
    if (shownId === null) {
      setImage({ kind: "none" });
      return;
    }
    const ac = new AbortController();
    let url: string | null = null;
    setImage({ kind: "loading" });
    client.image(shownId, ac.signal).then(
      (blob) => {
        if (ac.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setImage({ kind: "ready", url });
      },
      (e) => {
        if (ac.signal.aborted) return;
        const s = stateRef.current;
        if (
          e instanceof ApiError &&
          e.status === 404 &&
          s.kind === "done" &&
          s.source === "lookup" &&
          s.renderId === shownId &&
          !relooked.current.has(shownId)
        ) {
          relooked.current.add(shownId);
          dispatch({ type: "OPEN", selection: s.selection });
          return;
        }
        setImage({ kind: "failed" });
      },
    );
    return () => {
      ac.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [client, dispatch, shownId, imageAttempt]);

  const generatingSeq = state.kind === "generating" ? state.seq : null;
  useEffect(() => {
    setSlow(false);
    if (generatingSeq === null) return;
    const t = setTimeout(() => setSlow(true), TRYON_SLOW_MS);
    return () => clearTimeout(t);
  }, [generatingSeq]);

  const busy = state.kind === "generating";
  useEffect(() => {
    if (!busy) return;
    onBusy(1);
    return () => onBusy(-1);
  }, [busy, onBusy]);

  return {
    state,
    availability,
    redrawAvailability,
    image,
    slow,
    open,
    close,
    tapRender,
    tapRedraw,
    tapRetry,
    accept,
    decline,
    retryImage,
  };
}
