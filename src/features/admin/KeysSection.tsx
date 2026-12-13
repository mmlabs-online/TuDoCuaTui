import { useCallback, useEffect, useRef, useState } from "react";

import { Btn } from "@/components/Btn";
import { Confirm } from "@/components/Confirm";
import { AiAdminError, type AiAdminClient } from "@/data/aiAdmin";
import { validateApiKeyFormat } from "@/shared/ai/validate";
import { ADMIN_KEY_PROVIDERS, type AdminKeyProvider } from "./adminProviders";
import { ADMIN_COPY as COPY, PROVIDER_LABELS, adminErrorMessage } from "./copy";

type Load = "loading" | "ready" | { error: string; code: string };
type Status = { kind: "ok" | "error"; text: string };

const messageOf = (e: unknown) =>
  e instanceof AiAdminError
    ? adminErrorMessage(e.code, e.requestId)
    : adminErrorMessage("internal");

// A value the browser filled itself is never a key.
const isAutofilled = (el: HTMLInputElement | null) => {
  try {
    return !!el?.matches(":autofill");
  } catch {
    return false;
  }
};

export function KeysSection({
  client,
  canEditKeys,
}: {
  client: AiAdminClient;
  canEditKeys: boolean;
}) {
  const [load, setLoad] = useState<Load>("loading");
  const [hints, setHints] = useState<Partial<Record<AdminKeyProvider, string>>>({});
  const [editing, setEditing] = useState<AdminKeyProvider | null>(null);
  const [value, setValue] = useState("");
  const [confirmFor, setConfirmFor] = useState<AdminKeyProvider | null>(null);
  const [status, setStatus] = useState<Partial<Record<AdminKeyProvider, Status>>>({});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const fetchKeys = useCallback(() => {
    setLoad("loading");
    client.listKeys().then(
      (keys) => {
        setHints(Object.fromEntries(keys.map((k) => [k.provider, k.keyHint])));
        setLoad("ready");
      },
      (e) =>
        setLoad({ error: messageOf(e), code: e instanceof AiAdminError ? e.code : "internal" }),
    );
  }, [client]);
  useEffect(fetchKeys, [fetchKeys]);

  const run = async (provider: AdminKeyProvider, fn: () => Promise<Status>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setStatus((s) => ({ ...s, [provider]: undefined }));
    try {
      const result = await fn();
      setStatus((s) => ({ ...s, [provider]: result }));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const save = (provider: AdminKeyProvider) => {
    const key = value.trim();
    // The key leaves component state whether the call succeeds or fails.
    setValue("");
    setEditing(null);
    return run(provider, async () => {
      try {
        const hint = await client.putKey(provider, key);
        setHints((h) => ({ ...h, [provider]: hint }));
        return { kind: "ok", text: COPY.keys.savedOk };
      } catch (e) {
        return { kind: "error", text: messageOf(e) };
      }
    });
  };
  const test = (provider: AdminKeyProvider) =>
    run(provider, async () => {
      try {
        await client.testKey(provider);
        return { kind: "ok", text: COPY.keys.testOk };
      } catch (e) {
        return { kind: "error", text: COPY.keys.testFailed + messageOf(e) };
      }
    });
  const onSave = (provider: AdminKeyProvider) => {
    if (isAutofilled(inputRef.current)) {
      setValue("");
      setEditing(null);
      setStatus((s) => ({
        ...s,
        [provider]: { kind: "error", text: adminErrorMessage("invalid_key_format") },
      }));
    } else if (hints[provider]) setConfirmFor(provider);
    else void save(provider);
  };

  const formatBad = value !== "" && !validateApiKeyFormat(value).ok;

  return (
    <section className="admin-section" aria-labelledby="admin-keys-title">
      <div className="admin-section-head">
        <h3 id="admin-keys-title">{COPY.keys.title}</h3>
      </div>
      {!canEditKeys && <p className="ai-settings-hint">{COPY.keys.ownerOnly}</p>}
      {load === "loading" && <p className="ai-settings-hint">{COPY.loading}</p>}
      {typeof load === "object" && (
        <div role="alert" className="ai-settings-status ai-settings-error">
          <span>{load.error}</span>
          {load.code !== "forbidden" && (
            <Btn className="admin-btn" onClick={fetchKeys}>
              {COPY.retry}
            </Btn>
          )}
        </div>
      )}
      {load === "ready" &&
        ADMIN_KEY_PROVIDERS.map((provider) => {
          const hint = hints[provider];
          const st = status[provider];
          const label = PROVIDER_LABELS[provider];
          return (
            <div className="admin-key-row" key={provider} data-provider={provider}>
              <div className="admin-key-info">
                <b>{label}</b>
                <span className="admin-key-hint" title={hint}>
                  {hint ? COPY.keys.saved(hint) : COPY.keys.none}
                </span>
              </div>
              <div className="admin-key-actions">
                {canEditKeys && (
                  <Btn
                    className="admin-btn"
                    disabled={busy}
                    onClick={() => {
                      setValue("");
                      setEditing(provider);
                    }}
                  >
                    {hint ? COPY.keys.replace : COPY.keys.set}
                  </Btn>
                )}
                <Btn
                  className="admin-btn"
                  disabled={busy || !hint}
                  onClick={() => void test(provider)}
                >
                  {COPY.keys.test}
                </Btn>
              </div>
              {canEditKeys && editing === provider && (
                <div className="admin-key-edit">
                  <input
                    ref={inputRef}
                    type="password"
                    name={`ai-key-${provider}`}
                    aria-label={COPY.keys.inputLabel(label)}
                    autoComplete="new-password"
                    autoFocus
                    spellCheck={false}
                    value={value}
                    placeholder={COPY.keys.placeholder}
                    onChange={(e) => {
                      if (isAutofilled(e.target)) return;
                      setValue(e.target.value);
                    }}
                  />
                  {formatBad && (
                    <small role="alert" className="admin-key-error">
                      {adminErrorMessage("invalid_key_format")}
                    </small>
                  )}
                  <div className="admin-key-actions">
                    <Btn
                      kind="primary"
                      className="admin-btn"
                      disabled={busy || value === "" || formatBad}
                      onClick={() => onSave(provider)}
                    >
                      {COPY.keys.save}
                    </Btn>
                    <Btn
                      className="admin-btn"
                      onClick={() => {
                        setValue("");
                        setEditing(null);
                      }}
                    >
                      {COPY.keys.cancel}
                    </Btn>
                  </div>
                </div>
              )}
              {st && (
                <p
                  role={st.kind === "ok" ? "status" : "alert"}
                  className={`admin-key-status ${st.kind === "error" ? "admin-key-error" : ""}`}
                >
                  {st.text}
                </p>
              )}
            </div>
          );
        })}
      {confirmFor && (
        <Confirm
          icon="ai"
          kind="primary"
          title={COPY.keys.confirm.title(PROVIDER_LABELS[confirmFor])}
          body={COPY.keys.confirm.body}
          confirmLabel={COPY.keys.confirm.confirm}
          cancelLabel={COPY.keys.confirm.cancel}
          onCancel={() => {
            setConfirmFor(null);
            setValue("");
            setEditing(null);
          }}
          onConfirm={() => {
            const provider = confirmFor;
            setConfirmFor(null);
            void save(provider);
          }}
        />
      )}
    </section>
  );
}
