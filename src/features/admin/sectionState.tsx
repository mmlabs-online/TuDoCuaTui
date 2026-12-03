import { useCallback, useEffect, useRef, useState } from "react";

import { Btn } from "@/components/Btn";
import { AiAdminError } from "@/data/aiAdmin";
import { ADMIN_COPY as COPY, adminErrorMessage } from "./copy";

export type SectionLoad<T> =
  | { state: "loading" }
  | { state: "error"; error: string; code: string }
  | { state: "ready"; data: T };

export const messageOf = (e: unknown) =>
  e instanceof AiAdminError
    ? adminErrorMessage(e.code, e.requestId)
    : adminErrorMessage("internal");

export const loadError = (e: unknown): SectionLoad<never> => ({
  state: "error",
  error: messageOf(e),
  code: e instanceof AiAdminError ? e.code : "internal",
});

export function LoadError({
  load,
  onRetry,
}: {
  load: { error: string; code: string };
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="ai-settings-status ai-settings-error">
      <span>{load.error}</span>
      {load.code !== "forbidden" && (
        <Btn className="admin-btn" onClick={onRetry}>
          {COPY.retry}
        </Btn>
      )}
    </div>
  );
}

/** Runs one async action at a time; calls made while one is in flight are ignored. */
export function useSingleFlight() {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = useCallback(async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }, []);
  return { busy, run };
}
