import { useCallback, useEffect, useState } from "react";

import { Btn } from "@/components/Btn";
import type { AdminGrantSettings, AiAdminClient } from "@/data/aiAdmin";
import { parseAmount } from "./credits";
import { ADMIN_COPY as COPY } from "./copy";
import { LoadError, loadError, messageOf, useSingleFlight, type SectionLoad } from "./sectionState";

type Status = { kind: "ok" | "error"; text: string };

export function GrantSettingsSection({ client }: { client: AiAdminClient }) {
  const [load, setLoad] = useState<SectionLoad<AdminGrantSettings>>({ state: "loading" });
  const [welcome, setWelcome] = useState("");
  const [monthly, setMonthly] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const { busy, run } = useSingleFlight();

  const fetchSettings = useCallback(() => {
    setLoad({ state: "loading" });
    client.getGrantSettings().then(
      (data) => {
        setWelcome(String(data.welcomeAmount));
        setMonthly(String(data.monthlyAmount));
        setLoad({ state: "ready", data });
      },
      (e) => setLoad(loadError(e)),
    );
  }, [client]);
  useEffect(fetchSettings, [fetchSettings]);

  const w = parseAmount(welcome);
  const m = parseAmount(monthly);
  const base = load.state === "ready" ? load.data : null;
  const changed = !!base && (w !== base.welcomeAmount || m !== base.monthlyAmount);
  const canSave = w !== null && m !== null && changed && !busy;

  const save = () => {
    if (w === null || m === null) return;
    setStatus(null);
    void run(async () => {
      try {
        const data = await client.putGrantSettings({ welcomeAmount: w, monthlyAmount: m });
        setWelcome(String(data.welcomeAmount));
        setMonthly(String(data.monthlyAmount));
        setLoad({ state: "ready", data });
        setStatus({ kind: "ok", text: COPY.grants.saved });
      } catch (e) {
        setStatus({ kind: "error", text: messageOf(e) });
      }
    });
  };

  const field = (
    id: string,
    label: string,
    value: string,
    parsed: number | null,
    set: (v: string) => void,
  ) => (
    <div className="admin-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(e) => {
          setStatus(null);
          set(e.target.value);
        }}
      />
      {parsed === null && (
        <small role="alert" className="admin-key-error">
          {COPY.credits.badAmount}
        </small>
      )}
    </div>
  );

  return (
    <section className="admin-section" aria-labelledby="admin-grants-title">
      <div className="admin-section-head">
        <h3 id="admin-grants-title">{COPY.grants.title}</h3>
      </div>
      {load.state === "loading" && <p className="ai-settings-hint">{COPY.loading}</p>}
      {load.state === "error" && <LoadError load={load} onRetry={fetchSettings} />}
      {load.state === "ready" && (
        <>
          {field("admin-grant-welcome", COPY.grants.welcome, welcome, w, setWelcome)}
          {field("admin-grant-monthly", COPY.grants.monthly, monthly, m, setMonthly)}
          <p className="admin-hint">{COPY.grants.hint}</p>
          <div className="admin-key-actions">
            <Btn kind="primary" className="admin-btn" disabled={!canSave} onClick={save}>
              {COPY.grants.save}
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
        </>
      )}
    </section>
  );
}
