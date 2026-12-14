import { useCallback, useEffect, useState } from "react";

import { Btn } from "@/components/Btn";
import { Confirm } from "@/components/Confirm";
import {
  AI_PRICE_KINDS,
  AiAdminError,
  type AiAdminClient,
  type AiConfigView,
} from "@/data/aiAdmin";
import {
  buildInput,
  capRaise,
  diffConfig,
  draftFromView,
  parseCapUsdInput,
  parsePriceInput,
  zeroPriceKinds,
  type AiConfigDraft,
  type DiffEntry,
} from "./aiConfig";
import { ADMIN_COPY as COPY, aiConfigErrorMessage } from "./copy";
import { formatUsd } from "./format";
import { LoadError, loadError, messageOf, useSingleFlight, type SectionLoad } from "./sectionState";

const C = COPY.aiConfig;
type Status = { kind: "ok" | "error"; text: string };
type Step = "none" | "confirm" | "zero";

export function AiConfigSection({ client }: { client: AiAdminClient }) {
  const [load, setLoad] = useState<SectionLoad<AiConfigView>>({ state: "loading" });
  const [draft, setDraft] = useState<AiConfigDraft | null>(null);
  const [step, setStep] = useState<Step>("none");
  const [status, setStatus] = useState<Status | null>(null);
  const { busy, run } = useSingleFlight();

  const fetchConfig = useCallback(() => {
    setLoad({ state: "loading" });
    client.getAiConfig().then(
      (data) => {
        setDraft(draftFromView(data));
        setLoad({ state: "ready", data });
      },
      (e) => setLoad(loadError(e)),
    );
  }, [client]);
  useEffect(fetchConfig, [fetchConfig]);

  const view = load.state === "ready" ? load.data : null;
  const input = view && draft ? buildInput(draft, view) : null;
  const diff = view && input ? diffConfig(view, input) : [];
  const raiseBlocked = !!view && !!input && !view.canRaiseCap && capRaise(view, input);
  const canSave = !!input && diff.length > 0 && !raiseBlocked && !busy;

  const label = (e: DiffEntry) => {
    if (e.field === "cap") return C.capField;
    if (e.field === "tryOn") return C.tryOnField;
    return C.priceLabels[e.field];
  };
  const value = (e: DiffEntry, v: number | boolean) =>
    e.field === "cap"
      ? formatUsd(v as number)
      : typeof v === "boolean"
        ? v
          ? C.tryOnOn
          : C.tryOnOff
        : String(v);

  const send = () => {
    setStep("none");
    if (!view || !input) return;
    setStatus(null);
    void run(async () => {
      try {
        const data = await client.putAiConfig(input);
        setDraft(draftFromView(data));
        setLoad({ state: "ready", data });
        setStatus({ kind: "ok", text: C.saved });
      } catch (e) {
        setStatus({
          kind: "error",
          text:
            e instanceof AiAdminError
              ? aiConfigErrorMessage(e.code, e.field, e.reason, view, e.requestId)
              : messageOf(e),
        });
        if (e instanceof AiAdminError && (e.status === 400 || e.status === 403)) {
          // Keep the typed values; only refresh the bounds and canRaiseCap.
          client.getAiConfig().then(
            (data) => setLoad({ state: "ready", data }),
            () => {},
          );
        }
      }
    });
  };

  const edit = (fn: (d: AiConfigDraft) => AiConfigDraft) => {
    setStatus(null);
    setDraft((d) => (d ? fn(d) : d));
  };

  return (
    <section className="admin-section" aria-labelledby="admin-ai-config-title">
      <div className="admin-section-head">
        <h3 id="admin-ai-config-title">{C.title}</h3>
      </div>
      {load.state === "loading" && <p className="ai-settings-hint">{COPY.loading}</p>}
      {load.state === "error" && <LoadError load={load} onRetry={fetchConfig} />}
      {load.state === "ready" && view && draft && (
        <>
          {AI_PRICE_KINDS.map((k) => (
            <div className="admin-field" key={k}>
              <label htmlFor={`admin-ai-price-${k}`}>{C.priceLabels[k]}</label>
              <input
                id={`admin-ai-price-${k}`}
                inputMode="numeric"
                autoComplete="off"
                value={draft.prices[k]}
                onChange={(e) =>
                  edit((d) => ({ ...d, prices: { ...d.prices, [k]: e.target.value } }))
                }
              />
              {parsePriceInput(draft.prices[k], view.priceMax) === null && (
                <small role="alert" className="admin-key-error">
                  {C.priceInvalid(C.priceLabels[k], view.priceMax)}
                </small>
              )}
            </div>
          ))}
          <div className="admin-field">
            <label htmlFor="admin-ai-cap">{C.capLabel}</label>
            <input
              id="admin-ai-cap"
              inputMode="decimal"
              autoComplete="off"
              value={draft.cap}
              onChange={(e) => edit((d) => ({ ...d, cap: e.target.value }))}
            />
            {parseCapUsdInput(draft.cap, view.capCeilingMicroUsd) === null ? (
              <small role="alert" className="admin-key-error">
                {C.capInvalid(formatUsd(view.capCeilingMicroUsd))}
              </small>
            ) : (
              <small className="admin-hint">{C.capHint(formatUsd(view.capCeilingMicroUsd))}</small>
            )}
            {raiseBlocked && (
              <small role="alert" className="admin-key-error">
                {C.capOwnerOnly}
              </small>
            )}
            {input && input.capMicroUsd < view.capMicroUsd && (
              <small className="admin-hint">{C.capLowerHint}</small>
            )}
          </div>
          <label className="admin-check">
            <input
              type="checkbox"
              checked={draft.tryOnEnabled}
              onChange={(e) => edit((d) => ({ ...d, tryOnEnabled: e.target.checked }))}
            />
            {C.tryOnLabel}
          </label>
          <div className="admin-key-actions">
            <Btn
              kind="primary"
              className="admin-btn"
              disabled={!canSave}
              onClick={() => setStep("confirm")}
            >
              {C.save}
            </Btn>
          </div>
          {status && (
            <p
              role={status.kind === "ok" ? "status" : "alert"}
              className={`admin-key-status ${status.kind === "error" ? "admin-key-error" : ""}`}
            >
              {status.text}
            </p>
          )}
          {step === "confirm" && input && (
            <Confirm
              icon="ai"
              kind="primary"
              title={C.confirm.title}
              body={diff
                .map((e) => C.confirm.line(label(e), value(e, e.from), value(e, e.to)))
                .join(C.confirm.join)}
              confirmLabel={C.confirm.confirm}
              cancelLabel={C.confirm.cancel}
              onCancel={() => setStep("none")}
              onConfirm={() => (zeroPriceKinds(view, input).length > 0 ? setStep("zero") : send())}
            />
          )}
          {step === "zero" && input && (
            <Confirm
              icon="ai"
              kind="primary"
              title={C.zeroConfirm.title}
              body={C.zeroConfirm.body(
                zeroPriceKinds(view, input)
                  .map((k) => C.priceLabels[k])
                  .join(C.zeroConfirm.join),
              )}
              confirmLabel={C.zeroConfirm.confirm}
              cancelLabel={C.zeroConfirm.cancel}
              onCancel={() => setStep("none")}
              onConfirm={send}
            />
          )}
        </>
      )}
    </section>
  );
}
