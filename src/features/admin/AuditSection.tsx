import { useCallback, useEffect, useState } from "react";

import { Btn } from "@/components/Btn";
import type { AdminAuditEntry, AiAdminClient } from "@/data/aiAdmin";
import { auditSummary } from "./audit";
import { ADMIN_COPY as COPY } from "./copy";
import { shortId } from "./credits";
import { dateTimeLabel } from "./format";
import { LoadError, loadError, messageOf, useSingleFlight, type SectionLoad } from "./sectionState";

type AuditData = { entries: AdminAuditEntry[]; nextBefore: string | null };

export function AuditSection({ client }: { client: AiAdminClient }) {
  const [load, setLoad] = useState<SectionLoad<AuditData>>({ state: "loading" });
  const [moreError, setMoreError] = useState<string | null>(null);
  const { busy, run } = useSingleFlight();

  const fetchFirst = useCallback(() => {
    setLoad({ state: "loading" });
    setMoreError(null);
    client.listAudit().then(
      (data) => setLoad({ state: "ready", data }),
      (e) => setLoad(loadError(e)),
    );
  }, [client]);
  useEffect(() => fetchFirst(), [fetchFirst]);

  const more = (before: string) => {
    setMoreError(null);
    void run(async () => {
      try {
        const page = await client.listAudit(before);
        setLoad((l) => {
          if (l.state !== "ready") return l;
          const seen = new Set(l.data.entries.map((e) => e.id));
          return {
            state: "ready",
            data: {
              entries: [...l.data.entries, ...page.entries.filter((e) => !seen.has(e.id))],
              nextBefore: page.nextBefore,
            },
          };
        });
      } catch (e) {
        setMoreError(messageOf(e));
      }
    });
  };

  const next = load.state === "ready" ? load.data.nextBefore : null;
  return (
    <section className="admin-section" aria-labelledby="admin-audit-title">
      <div className="admin-section-head">
        <h3 id="admin-audit-title">{COPY.audit.title}</h3>
        {load.state === "ready" && (
          <Btn className="admin-btn" disabled={busy} onClick={fetchFirst}>
            {COPY.refresh}
          </Btn>
        )}
      </div>
      {load.state === "loading" && <p className="ai-settings-hint">{COPY.loading}</p>}
      {load.state === "error" && <LoadError load={load} onRetry={fetchFirst} />}
      {load.state === "ready" && load.data.entries.length === 0 && (
        <p className="ai-settings-hint">{COPY.audit.empty}</p>
      )}
      {load.state === "ready" &&
        load.data.entries.map((e) => (
          <div className="admin-key-row" key={e.id} data-audit-id={e.id}>
            <div className="admin-key-info">
              <b>{auditSummary(e)}</b>
              <span className="admin-key-hint">
                {dateTimeLabel(e.createdAt)} ·{" "}
                <span className="admin-id" title={e.actorUserId}>
                  {COPY.audit.actor(shortId(e.actorUserId))}
                </span>
                {e.targetUserId && (
                  <>
                    {" "}
                    ·{" "}
                    <span className="admin-id" title={e.targetUserId}>
                      {COPY.audit.target(shortId(e.targetUserId))}
                    </span>
                  </>
                )}
              </span>
            </div>
          </div>
        ))}
      {moreError && (
        <p role="alert" className="admin-key-status admin-key-error">
          {moreError}
        </p>
      )}
      {next !== null && (
        <Btn className="admin-btn" disabled={busy} onClick={() => more(next)}>
          {COPY.audit.more}
        </Btn>
      )}
    </section>
  );
}
