import { useEffect, useRef, useState } from "react";

import { Btn } from "@/components/Btn";
import { Confirm } from "@/components/Confirm";
import { AiAdminError, type AiAdminClient } from "@/data/aiAdmin";
import { ADMIN_COPY as COPY } from "./copy";
import { newRequestKey, normalizeUserId, parseAmount } from "./credits";
import { messageOf, useSingleFlight } from "./sectionState";

type Status = { kind: "ok" | "error"; text: string };
// Failures where the grant may or may not have been stored: the retry must reuse the key.
const UNCERTAIN = new Set(["network", "internal", "db_unavailable", "unauthorized"]);

export function CreditsSection({
  client,
  prefill,
}: {
  client: AiAdminClient;
  prefill: { userId: string; nonce: number } | null;
}) {
  const [userRaw, setUserRaw] = useState("");
  const [amountRaw, setAmountRaw] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const keyRef = useRef<string | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const { busy, run } = useSingleFlight();

  useEffect(() => {
    if (!prefill) return;
    setUserRaw(prefill.userId);
    keyRef.current = null;
    setStatus(null);
    amountRef.current?.focus();
    sectionRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [prefill]);

  const userId = normalizeUserId(userRaw);
  const amount = parseAmount(amountRaw);
  const canSubmit = userId !== null && amount !== null && !busy;

  const useMine = () => {
    setStatus(null);
    void run(async () => {
      try {
        setUserRaw((await client.me()).id);
        keyRef.current = null;
      } catch (e) {
        setStatus({ kind: "error", text: messageOf(e) });
      }
    });
  };

  const submit = () => {
    if (userId === null || amount === null) return;
    const key = (keyRef.current ??= newRequestKey());
    setStatus(null);
    void run(async () => {
      try {
        const r = await client.addCredits(userId, amount, key);
        keyRef.current = null;
        setAmountRaw("");
        setStatus({ kind: "ok", text: COPY.credits.done(r.amount) });
      } catch (e) {
        const code = e instanceof AiAdminError ? e.code : "internal";
        if (code === "grant_key_mismatch") keyRef.current = null;
        const text = messageOf(e);
        setStatus({
          kind: "error",
          text: UNCERTAIN.has(code) ? `${text} ${COPY.credits.retryHint}` : text,
        });
      }
    });
  };

  return (
    <section className="admin-section" aria-labelledby="admin-credits-title" ref={sectionRef}>
      <div className="admin-section-head">
        <h3 id="admin-credits-title">{COPY.credits.title}</h3>
      </div>
      <div className="admin-field">
        <label htmlFor="admin-credit-user">{COPY.credits.userLabel}</label>
        <input
          id="admin-credit-user"
          className="admin-id"
          placeholder={COPY.credits.userPlaceholder}
          autoCapitalize="off"
          autoComplete="off"
          spellCheck={false}
          value={userRaw}
          onChange={(e) => {
            keyRef.current = null;
            setStatus(null);
            setUserRaw(e.target.value);
          }}
        />
        {userRaw.trim() !== "" && userId === null && (
          <small role="alert" className="admin-key-error">
            {COPY.credits.badUser}
          </small>
        )}
        <div>
          <Btn className="admin-btn admin-chip" disabled={busy} onClick={useMine}>
            {COPY.credits.mine}
          </Btn>
        </div>
      </div>
      <div className="admin-field">
        <label htmlFor="admin-credit-amount">{COPY.credits.amountLabel}</label>
        <input
          id="admin-credit-amount"
          ref={amountRef}
          inputMode="numeric"
          autoComplete="off"
          value={amountRaw}
          onChange={(e) => {
            keyRef.current = null;
            setStatus(null);
            setAmountRaw(e.target.value);
          }}
        />
        {amountRaw.trim() !== "" && amount === null && (
          <small role="alert" className="admin-key-error">
            {COPY.credits.badAmount}
          </small>
        )}
      </div>
      <p className="admin-hint">{COPY.credits.hint}</p>
      <div className="admin-key-actions">
        <Btn
          kind="primary"
          className="admin-btn"
          disabled={!canSubmit}
          onClick={() => setConfirming(true)}
        >
          {COPY.credits.submit}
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
      {confirming && userId !== null && amount !== null && (
        <Confirm
          icon="ai"
          kind="primary"
          title={COPY.credits.confirm.title(amount)}
          body={COPY.credits.confirm.body(userId)}
          confirmLabel={COPY.credits.confirm.confirm}
          cancelLabel={COPY.credits.confirm.cancel}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            submit();
          }}
        />
      )}
    </section>
  );
}
