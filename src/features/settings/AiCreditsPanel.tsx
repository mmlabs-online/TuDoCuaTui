import { useEffect, useState } from "react";

import { Btn } from "@/components/Btn";
import { Confirm } from "@/components/Confirm";
import { Icon } from "@/components/Icon";
import { Modal } from "@/components/Modal";
import type { AiCreditsClient } from "@/data/aiCredits";
import { AiSettingsError, type AiSettingsClient } from "@/data/aiSettings";
import { aiAvailability } from "@/features/items/aiFill";
import { useAiLoad } from "@/features/items/useAiLoad";
import { AiStateNote } from "./AiStateNote";
import { CREDITS_COPY as CREDITS, SETTINGS_COPY as COPY, aiErrorMessage } from "./copy";

type Status = { kind: "ok" | "error"; text: string } | null;

/** Read-only "AI & credit" panel. The only action is deleting a BYOK key that is still stored (D52). */
export function AiCreditsPanel({
  credits,
  settings,
  onClose,
}: {
  credits: Pick<AiCreditsClient, "get">;
  settings: Pick<AiSettingsClient, "get" | "deleteKey">;
  onClose: () => void;
}) {
  const { load, retry } = useAiLoad(credits);
  const [hasOldKey, setHasOldKey] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  useEffect(() => {
    let live = true;
    // A failed read hides the row silently: the row is only a convenience.
    settings.get().then(
      (v) => live && setHasOldKey(!!v?.hasKey),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [settings]);

  const deleteKey = async () => {
    setBusy(true);
    setStatus(null);
    try {
      await settings.deleteKey();
      setHasOldKey(false);
      setStatus({ kind: "ok", text: CREDITS.oldKey.deleted });
    } catch (e) {
      const text =
        e instanceof AiSettingsError
          ? aiErrorMessage(e.code, e.requestId)
          : aiErrorMessage("internal");
      setStatus({ kind: "error", text });
    } finally {
      setBusy(false);
    }
  };

  const view = load.state === "loaded" ? load.view : null;
  const availability = aiAvailability(load, true, "photo_fill");
  const P = CREDITS.panel;
  return (
    <Modal onClose={onClose}>
      <div className="modal-header">
        <div>
          <p className="eyebrow">{COPY.eyebrow}</p>
          <h2>{P.title}</h2>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label={COPY.close}>
          <Icon name="close" />
        </button>
      </div>
      <div className="ai-settings-body">
        {load.state === "loading" && <p>{COPY.loading}</p>}
        {view && (
          <dl className="credit-rows">
            <div>
              <dt>{P.total}</dt>
              <dd>{view.balance.total}</dd>
            </div>
            <div>
              <dt>{P.monthly(CREDITS.period(view.balance.period))}</dt>
              <dd>{view.balance.monthly}</dd>
            </div>
            <div>
              <dt>{P.lasting}</dt>
              <dd>{view.balance.lasting}</dd>
            </div>
            <div>
              <dt>{P.photoFill}</dt>
              <dd>{CREDITS.cost(view.costs.photo_fill)}</dd>
            </div>
            <div>
              <dt>{P.suggest}</dt>
              <dd>{CREDITS.cost(view.costs.suggest)}</dd>
            </div>
            {view.provider && (
              <div>
                <dt>{P.provider}</dt>
                <dd>{COPY.providerOptions[view.provider]}</dd>
              </div>
            )}
          </dl>
        )}
        {availability.kind !== "ready" && availability.kind !== "no_photo" && (
          <AiStateNote availability={availability} onRetry={retry} />
        )}
        {hasOldKey && (
          <div className="ai-settings-status">
            <span>{CREDITS.oldKey.label}</span>
            <Btn kind="danger" disabled={busy} onClick={() => setConfirmDelete(true)}>
              {CREDITS.oldKey.button}
            </Btn>
          </div>
        )}
        {status && (
          <div
            role={status.kind === "ok" ? "status" : "alert"}
            className={`ai-settings-status ${status.kind === "error" ? "ai-settings-error" : ""}`}
          >
            {status.text}
          </div>
        )}
      </div>
      {confirmDelete && (
        <Confirm
          title={CREDITS.oldKey.confirm.title}
          body={CREDITS.oldKey.confirm.body}
          confirmLabel={CREDITS.oldKey.confirm.confirm}
          cancelLabel={CREDITS.oldKey.confirm.cancel}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false);
            void deleteKey();
          }}
        />
      )}
    </Modal>
  );
}
