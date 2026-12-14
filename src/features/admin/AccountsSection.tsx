import { useCallback, useEffect, useMemo, useState } from "react";

import { Btn } from "@/components/Btn";
import type { AdminAccount, AiAdminClient } from "@/data/aiAdmin";
import { AccountDetail } from "./AccountDetail";
import { SORT_KEYS, bytesLabel, dayLabel, sortAccounts, type SortKey } from "./accounts";
import { ADMIN_COPY as COPY } from "./copy";
import { shortId } from "./credits";
import { LoadError, loadError, useSingleFlight, type SectionLoad } from "./sectionState";

const A = COPY.accounts;

export function AccountsSection({
  client,
  onAddCredits,
}: {
  client: AiAdminClient;
  onAddCredits: (userId: string) => void;
}) {
  const [load, setLoad] = useState<SectionLoad<{ accounts: AdminAccount[]; next: string | null }>>({
    state: "loading",
  });
  const [sort, setSort] = useState<SortKey>("lastActive");
  const [selected, setSelected] = useState<string | null>(null);
  const [moreFailed, setMoreFailed] = useState(false);
  const { busy, run } = useSingleFlight();

  const fetchFirst = useCallback(() => {
    setLoad({ state: "loading" });
    client.listAccounts().then(
      (p) => setLoad({ state: "ready", data: { accounts: p.accounts, next: p.nextCursor } }),
      (e) => setLoad(loadError(e)),
    );
  }, [client]);
  useEffect(() => fetchFirst(), [fetchFirst]);

  const loadMore = (cursor: string) =>
    run(async () => {
      setMoreFailed(false);
      try {
        const p = await client.listAccounts(cursor);
        setLoad((l) =>
          l.state === "ready"
            ? {
                state: "ready",
                data: { accounts: [...l.data.accounts, ...p.accounts], next: p.nextCursor },
              }
            : l,
        );
      } catch {
        setMoreFailed(true);
      }
    });

  const data = load.state === "ready" ? load.data : null;
  const sorted = useMemo(() => (data ? sortAccounts(data.accounts, sort) : []), [data, sort]);
  const current = data?.accounts.find((a) => a.userId === selected) ?? null;

  return (
    <section className="admin-section" aria-labelledby="admin-accounts-title">
      <div className="admin-section-head">
        <h3 id="admin-accounts-title">{A.title}</h3>
      </div>
      {load.state === "loading" && <p className="ai-settings-hint">{COPY.loading}</p>}
      {load.state === "error" && <LoadError load={load} onRetry={fetchFirst} />}
      {data && current && (
        <AccountDetail
          client={client}
          account={current}
          onBack={() => setSelected(null)}
          onAddCredits={onAddCredits}
          onChanged={() =>
            client.getAccount(current.userId).then(
              (d) =>
                setLoad((l) =>
                  l.state === "ready"
                    ? {
                        state: "ready",
                        data: {
                          ...l.data,
                          accounts: l.data.accounts.map((x) =>
                            x.userId === d.account.userId ? d.account : x,
                          ),
                        },
                      }
                    : l,
                ),
              () => {},
            )
          }
        />
      )}
      {data && !current && (
        <>
          <div className="admin-account-sort" role="group" aria-label={A.sortLabel}>
            {SORT_KEYS.map((k) => (
              <Btn
                key={k}
                className="admin-btn admin-chip"
                kind={sort === k ? "primary" : "secondary"}
                aria-pressed={sort === k}
                onClick={() => setSort(k)}
              >
                {A.sort[k]}
              </Btn>
            ))}
          </div>
          <p className="admin-hint">{A.sortHint}</p>
          {sorted.length === 0 && <p className="ai-settings-hint">{A.empty}</p>}
          {sorted.map((a) => {
            const who = a.email ?? shortId(a.userId);
            return (
              <button
                type="button"
                className="admin-account-row"
                key={a.userId}
                data-user-id={a.userId}
                title={a.userId}
                aria-label={A.open(who)}
                onClick={() => setSelected(a.userId)}
              >
                <b className="admin-account-who">{who}</b>
                <span className="admin-account-meta">
                  <span>
                    {a.lastActiveOn ? A.lastActive(dayLabel(a.lastActiveOn)) : A.neverActive}
                  </span>
                  <span>{A.credits(a.credits.total)}</span>
                  <span>{bytesLabel(a.renderBytes)}</span>
                </span>
              </button>
            );
          })}
          {moreFailed && (
            <p role="alert" className="admin-key-error">
              {A.moreFailed}
            </p>
          )}
          {data.next && (
            <Btn className="admin-btn" disabled={busy} onClick={() => void loadMore(data.next!)}>
              {A.more}
            </Btn>
          )}
        </>
      )}
    </section>
  );
}
