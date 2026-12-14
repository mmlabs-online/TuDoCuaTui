import { useCallback, useEffect, useId, useState } from "react";

import { Btn } from "@/components/Btn";
import { Confirm } from "@/components/Confirm";
import { Icon } from "@/components/Icon";
import { Modal } from "@/components/Modal";
import { AiAdminError, type AdminDeletionPreview, type AiAdminClient } from "@/data/aiAdmin";
import { bytesLabel } from "./accounts";
import { ADMIN_COPY as COPY } from "./copy";
import { confirmMatches, deletionView } from "./deletion";
import { dateTimeLabel } from "./format";
import { LoadError, loadError, messageOf, useSingleFlight, type SectionLoad } from "./sectionState";

const D = COPY.deletion;

function TypedDeleteDialog({
  userId,
  preview,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  userId: string;
  preview: AdminDeletionPreview;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (typed: string) => void;
}) {
  const [typed, setTyped] = useState("");
  const inputId = useId();
  const matches = confirmMatches(typed, preview.confirmIdentifier, userId);
  const { items, photos, renders, renderBytes } = preview.counts;
  return (
    <Modal onClose={onClose}>
      <div className="confirm-content">
        <span className="danger-icon">
          <Icon name="trash" />
        </span>
        <h2>{D.dialog.title}</h2>
        <form
          className="admin-typed-confirm"
          onSubmit={(e) => {
            e.preventDefault();
            if (matches && !busy) onSubmit(typed);
          }}
        >
          <p>{D.dialog.counts(items, photos, renders, bytesLabel(renderBytes))}</p>
          <p className="admin-typed-warn">{D.dialog.irreversible}</p>
          <p>{D.dialog.grace}</p>
          <p>{D.dialog.identityUntouched}</p>
          <p>{D.dialog.typePrompt}</p>
          <code className="admin-typed-id">{preview.confirmIdentifier}</code>
          <label htmlFor={inputId} className="admin-typed-label">
            {D.dialog.inputLabel}
          </label>
          <input
            id={inputId}
            className="admin-typed-input"
            data-autofocus
            value={typed}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => setTyped(e.target.value)}
          />
          {error && (
            <p role="alert" className="admin-key-error">
              {error}
            </p>
          )}
          <div className="admin-typed-actions">
            <Btn type="button" onClick={onClose}>
              {D.dialog.cancel}
            </Btn>
            <Btn type="submit" kind="danger-fill" disabled={!matches || busy}>
              {D.dialog.confirm}
            </Btn>
          </div>
        </form>
      </div>
    </Modal>
  );
}

/** Delete-account panel of the account detail (F-1204.2). Fails closed: no button until the preview is loaded. */
export function DeleteAccountPanel({
  client,
  userId,
  onChanged,
}: {
  client: AiAdminClient;
  userId: string;
  onChanged: () => void;
}) {
  const [load, setLoad] = useState<SectionLoad<AdminDeletionPreview>>({ state: "loading" });
  const [dialog, setDialog] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const { busy, run } = useSingleFlight();

  const fetchPreview = useCallback(
    (quiet = false) => {
      if (!quiet) setLoad({ state: "loading" });
      client.getDeletion(userId).then(
        (data) => setLoad({ state: "ready", data }),
        (e) => setLoad(loadError(e)),
      );
    },
    [client, userId],
  );
  useEffect(() => fetchPreview(), [fetchPreview]);

  const setDeletion = (deletion: AdminDeletionPreview["deletion"]) =>
    setLoad((l) => (l.state === "ready" ? { state: "ready", data: { ...l.data, deletion } } : l));

  const schedule = (typed: string) =>
    run(async () => {
      setDialogError(null);
      try {
        const r = await client.scheduleDeletion(userId, typed);
        setDialog(false);
        setStatus(null);
        setDeletion({
          state: "scheduled",
          scheduledAt: r.purgeAfter,
          purgeAfter: r.purgeAfter,
          finishedAt: null,
        });
        fetchPreview(true);
        onChanged();
      } catch (e) {
        if (e instanceof AiAdminError && e.code === "account_protected") {
          setDialog(false);
          fetchPreview(true);
        } else setDialogError(messageOf(e));
      }
    });

  const cancel = () =>
    run(async () => {
      setStatus(null);
      try {
        await client.cancelDeletion(userId);
        setDeletion(null);
        setStatus({ kind: "ok", text: D.cancelled });
        fetchPreview(true);
        onChanged();
      } catch (e) {
        setStatus({ kind: "error", text: messageOf(e) });
        if (e instanceof AiAdminError && e.code === "deletion_too_late") fetchPreview(true);
      }
    });

  const view = deletionView(load);
  const reasonLine =
    view.kind === "protected" ? view.reason : "protected" in view ? view.protected : null;
  return (
    <section className="admin-danger-zone" aria-label={D.title}>
      <h4>{D.title}</h4>
      {load.state === "error" && <LoadError load={load} onRetry={() => fetchPreview()} />}
      {view.kind !== "hidden" && <p className="ai-settings-hint">{D.hint}</p>}
      {reasonLine && (
        <p className="ai-settings-hint" data-protected={reasonLine}>
          {D.protected[reasonLine]}
        </p>
      )}
      {view.kind === "available" && (
        <div className="admin-key-actions">
          <Btn
            kind="danger-fill"
            className="admin-btn"
            disabled={busy}
            onClick={() => {
              setDialogError(null);
              setDialog(true);
            }}
          >
            {D.open}
          </Btn>
        </div>
      )}
      {view.kind === "scheduled" && (
        <>
          <p role="status" className="admin-danger-banner">
            {D.scheduled(dateTimeLabel(view.purgeAfter))}
          </p>
          {view.protected !== "self" && (
            <div className="admin-key-actions">
              <Btn className="admin-btn" disabled={busy} onClick={() => setCancelling(true)}>
                {D.cancel.open}
              </Btn>
            </div>
          )}
        </>
      )}
      {view.kind === "purging" && (
        <p role="status" className="admin-danger-banner">
          {D.purging}
        </p>
      )}
      {status && (
        <p
          role={status.kind === "ok" ? "status" : "alert"}
          className={`admin-key-status ${status.kind === "error" ? "admin-key-error" : ""}`}
        >
          {status.text}
        </p>
      )}
      {dialog && load.state === "ready" && (
        <TypedDeleteDialog
          userId={userId}
          preview={load.data}
          busy={busy}
          error={dialogError}
          onClose={() => setDialog(false)}
          onSubmit={(t) => void schedule(t)}
        />
      )}
      {cancelling && (
        <Confirm
          icon="ai"
          kind="primary"
          title={D.cancel.title}
          body={D.cancel.body}
          confirmLabel={D.cancel.confirm}
          cancelLabel={D.cancel.keep}
          onCancel={() => setCancelling(false)}
          onConfirm={() => {
            setCancelling(false);
            void cancel();
          }}
        />
      )}
    </section>
  );
}
