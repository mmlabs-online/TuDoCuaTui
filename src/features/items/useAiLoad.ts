import { useCallback, useEffect, useRef, useState } from "react";

import type { AiCreditsClient } from "@/data/aiCredits";
import { AiSettingsError } from "@/data/aiSettings";
import type { AiLoad } from "./aiFill";

const codeOf = (e: unknown) => (e instanceof AiSettingsError ? e.code : "internal");

/**
 * Loads the user's credit view. `retry` goes back to loading; `refresh` reloads in place (after a paid call)
 * so the UI does not flash. A response that is not the latest request is ignored.
 */
export function useAiLoad(credits: Pick<AiCreditsClient, "get"> | undefined) {
  const [load, setLoad] = useState<AiLoad>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);

  const fetchNow = useCallback(() => {
    if (!credits) return () => {};
    const mine = ++seq.current;
    let live = true;
    credits.get().then(
      (view) => live && mine === seq.current && setLoad({ state: "loaded", view }),
      (e) => live && mine === seq.current && setLoad({ state: "error", code: codeOf(e) }),
    );
    return () => {
      live = false;
    };
  }, [credits]);

  useEffect(() => fetchNow(), [fetchNow, attempt]);

  const retry = () => {
    setLoad({ state: "loading" });
    setAttempt((a) => a + 1);
  };
  // Not tied to the effect's lifetime: an unmounted caller only sets state on a dead hook, which is a no-op.
  const refresh = () => {
    void fetchNow();
  };
  return { load, retry, refresh };
}
