import { useCallback, useEffect, useState } from "react";

import { Btn } from "@/components/Btn";
import { AiAdminError, type AdminSpend, type AiAdminClient } from "@/data/aiAdmin";
import { ADMIN_COPY as COPY, adminErrorMessage } from "./copy";
import { formatUsd, periodLabel, spendLevel, spendPercent } from "./format";

type Load = "loading" | { spend: AdminSpend } | { error: string; code: string };

export function SpendSection({ client }: { client: AiAdminClient }) {
  const [load, setLoad] = useState<Load>("loading");

  const fetchSpend = useCallback(() => {
    setLoad("loading");
    client.spend().then(
      (spend) => setLoad({ spend }),
      (e) => {
        const code = e instanceof AiAdminError ? e.code : "internal";
        setLoad({
          error: adminErrorMessage(code, e instanceof AiAdminError ? e.requestId : undefined),
          code,
        });
      },
    );
  }, [client]);
  useEffect(fetchSpend, [fetchSpend]);

  return (
    <section className="admin-section" aria-labelledby="admin-spend-title">
      <div className="admin-section-head">
        <h3 id="admin-spend-title">{COPY.spend.title}</h3>
        {load !== "loading" && (
          <Btn className="admin-btn" onClick={fetchSpend}>
            {COPY.refresh}
          </Btn>
        )}
      </div>
      {load === "loading" && <p className="ai-settings-hint">{COPY.loading}</p>}
      {typeof load === "object" && "error" in load && (
        <div role="alert" className="ai-settings-status ai-settings-error">
          <span>{load.error}</span>
          {load.code !== "forbidden" && (
            <Btn className="admin-btn" onClick={fetchSpend}>
              {COPY.retry}
            </Btn>
          )}
        </div>
      )}
      {typeof load === "object" && "spend" in load && <Meter spend={load.spend} />}
    </section>
  );
}

function Meter({ spend }: { spend: AdminSpend }) {
  const { spentMicroUsd: spent, capMicroUsd: cap } = spend;
  const percent = spendPercent(spent, cap);
  const level = spendLevel(spent, cap);
  return (
    <div className="admin-spend">
      <p className="ai-settings-hint">{COPY.spend.month(periodLabel(spend.period))}</p>
      <p className="admin-spend-amount">
        <b>{COPY.spend.amount(formatUsd(spent), formatUsd(cap))}</b>
        <span>{COPY.spend.percent(percent)}</span>
      </p>
      <div
        className="admin-meter"
        role="progressbar"
        aria-label={COPY.spend.bar}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div
          className={`admin-meter-fill ${level === "full" ? "admin-meter-full" : ""}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      {spent === 0 && <p className="ai-settings-hint">{COPY.spend.none}</p>}
      {level === "warn" && <p className="ai-settings-hint">{COPY.spend.warn}</p>}
      {level === "full" && <p className="ai-settings-hint admin-off">{COPY.spend.full}</p>}
    </div>
  );
}
