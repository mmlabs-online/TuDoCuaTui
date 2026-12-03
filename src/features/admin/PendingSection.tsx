import { useCallback, useEffect, useState } from "react";

import { Btn } from "@/components/Btn";
import { Confirm } from "@/components/Confirm";
import { AiAdminError, type AdminPendingAccount, type AiAdminClient } from "@/data/aiAdmin";
import { ADMIN_COPY as COPY } from "./copy";
import { shortId } from "./credits";
import { dateLabel } from "./format";
import { LoadError, loadError, messageOf, useSingleFlight, type SectionLoad } from "./sectionState";

type Status = { kind: "ok" | "error"; text: string };

export function PendingSection({
  client,
  onAddCredits,
}: {
  client: AiAdminClient;
  onAddCredits: (userId: string) => void;
}) {
  const [load, setLoad] = useState<SectionLoad<AdminPendingAccount[]>>({ state: "loading" });
  const [confirmFor, setConfirmFor] = useState<AdminPendingAccount | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const { busy, run } = useSingleFlight();

  const fetchPending = useCallback(
    (quiet = false) => {
      if (!quiet) setLoad({ state: "loading" });
      client.listPending().then(
        (data) => setLoad({ state: "ready", data }),
        (e) => setLoad(loadError(e)),
      );
    },
    [client],
  );
  useEffect(() => fetchPending(), [fetchPending]);

  const approve = (acc: AdminPendingAccount) => {
    setStatus(null);
    void run(async () => {
      try {
        const r = await client.approvePending(acc.userId);
        setLoad((l) =>
          l.state === "ready"
            ? { state: "ready", data: l.data.filter((a) => a.userId !== acc.userId) }
            : l,
        );
        setStatus({ kind: "ok", text: COPY.pending.approved(r.amount) });
      } catch (e) {
        if (e instanceof AiAdminError && e.code === "not_found") {
          setStatus({ kind: "error", text: COPY.pending.notFound });
          fetchPending(true);
        } else setStatus({ kind: "error", text: messageOf(e) });
      }
    });
  };

  return (
    <section className="admin-section" aria-labelledby="admin-pending-title">
      <div className="admin-section-head">
        <h3 id="admin-pending-title">{COPY.pending.title}</h3>
        {load.state === "ready" && (
          <Btn className="admin-btn" disabled={busy} onClick={() => fetchPending()}>
            {COPY.refresh}
          </Btn>
        )}
      </div>
      {load.state === "loading" && <p className="ai-settings-hint">{COPY.loading}</p>}
      {load.state === "error" && <LoadError load={load} onRetry={() => fetchPending()} />}
      {load.state === "ready" && load.data.length === 0 && (
        <p className="ai-settings-hint">{COPY.pending.empty}</p>
      )}
      {load.state === "ready" &&
        load.data.map((acc) => (
          <div className="admin-key-row" key={acc.userId} data-user-id={acc.userId}>
            <div className="admin-key-info">
              <b className="admin-id" title={acc.userId}>
                {shortId(acc.userId)}
              </b>
              <span className="admin-key-hint">
                {COPY.pending.signedUp(dateLabel(acc.createdAt))} ·{" "}
                {COPY.pending.amount(acc.amount)}
              </span>
            </div>
            <div className="admin-key-actions">
              <Btn
                kind="primary"
                className="admin-btn"
                disabled={busy}
                onClick={() => setConfirmFor(acc)}
              >
                {COPY.pending.approve}
              </Btn>
              <Btn className="admin-btn" disabled={busy} onClick={() => onAddCredits(acc.userId)}>
                {COPY.pending.addCredits}
              </Btn>
            </div>
          </div>
        ))}
      {status && (
        <p
          role={status.kind === "ok" ? "status" : "alert"}
          className={`admin-key-status ${status.kind === "error" ? "admin-key-error" : ""}`}
        >
          {status.text}
        </p>
      )}
      {confirmFor && (
        <Confirm
          icon="ai"
          kind="primary"
          title={COPY.pending.confirm.title(shortId(confirmFor.userId), confirmFor.amount)}
          body={confirmFor.userId}
          confirmLabel={COPY.pending.confirm.confirm}
          cancelLabel={COPY.pending.confirm.cancel}
          onCancel={() => setConfirmFor(null)}
          onConfirm={() => {
            const acc = confirmFor;
            setConfirmFor(null);
            approve(acc);
          }}
        />
      )}
    </section>
  );
}
