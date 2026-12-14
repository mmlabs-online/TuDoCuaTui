import { useCallback, useEffect, useState } from "react";

import { Btn } from "@/components/Btn";
import { Confirm } from "@/components/Confirm";
import {
  AiAdminError,
  type AdminAccount,
  type AdminAccountDetail,
  type AiAdminClient,
} from "@/data/aiAdmin";
import { bytesLabel, dayLabel, noticeLabel, welcomeLabel } from "./accounts";
import { ADMIN_COPY as COPY } from "./copy";
import { DeleteAccountPanel } from "./DeleteAccountPanel";
import { shortId } from "./credits";
import { dateLabel, periodLabel } from "./format";
import { LoadError, loadError, messageOf, useSingleFlight, type SectionLoad } from "./sectionState";

const A = COPY.accounts;
const GRANT_LIMIT = 100;

type Status = { kind: "ok" | "error"; text: string };

export function AccountDetail({
  client,
  account,
  onBack,
  onAddCredits,
  onChanged,
}: {
  client: AiAdminClient;
  account: AdminAccount;
  onBack: () => void;
  onAddCredits: (userId: string) => void;
  onChanged: () => void;
}) {
  const [load, setLoad] = useState<SectionLoad<AdminAccountDetail>>({ state: "loading" });
  const [confirm, setConfirm] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const { busy, run } = useSingleFlight();

  const fetchDetail = useCallback(
    (quiet = false) => {
      if (!quiet) setLoad({ state: "loading" });
      client.getAccount(account.userId).then(
        (data) => setLoad({ state: "ready", data }),
        (e) => setLoad(loadError(e)),
      );
    },
    [client, account.userId],
  );
  useEffect(() => fetchDetail(), [fetchDetail]);

  const approve = () =>
    run(async () => {
      setStatus(null);
      try {
        const r = await client.approvePending(account.userId);
        setStatus({ kind: "ok", text: COPY.pending.approved(r.amount) });
        fetchDetail(true);
        onChanged();
      } catch (e) {
        if (e instanceof AiAdminError && e.code === "not_found") {
          setStatus({ kind: "error", text: COPY.pending.notFound });
          fetchDetail(true);
        } else setStatus({ kind: "error", text: messageOf(e) });
      }
    });

  const back = (
    <Btn className="admin-btn" onClick={onBack}>
      ← {A.back}
    </Btn>
  );
  if (load.state === "loading") {
    return (
      <div>
        {back}
        <p className="ai-settings-hint">{COPY.loading}</p>
      </div>
    );
  }
  if (load.state === "error") {
    return (
      <div>
        {back}
        <LoadError
          load={load.code === "not_found" ? { ...load, error: A.notFound } : load}
          onRetry={() => fetchDetail()}
        />
      </div>
    );
  }

  const { account: a, grants } = load.data;
  const welcomeGrant = grants.find((g) => g.bucket === "welcome");
  const rows: [string, string][] = [
    [A.fields.id, a.userId],
    [A.fields.email, a.email ?? A.noEmail],
    [A.fields.firstSeen, dayLabel(a.firstSeenOn)],
    [A.fields.lastActive, dayLabel(a.lastActiveOn)],
    [A.fields.items, String(a.itemCount)],
    [A.fields.photos, A.photoCount(a.photoCount, a.photoCap)],
    [A.fields.renders, String(a.renderCount)],
    [A.fields.storage, bytesLabel(a.renderBytes)],
    [A.fields.monthly, String(a.credits.monthly)],
    [A.fields.lasting, String(a.credits.lasting)],
    [A.fields.total, String(a.credits.total)],
    [A.fields.welcome, welcomeLabel(a.welcome)],
    [A.fields.notice, noticeLabel(a.aiNoticeAccepted)],
  ];

  return (
    <div className="admin-account-detail" data-user-id={a.userId}>
      {back}
      <dl className="admin-account-dl">
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: "contents" }}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="admin-key-actions">
        {a.welcome === "pending" && (
          <Btn
            kind="primary"
            className="admin-btn"
            disabled={busy}
            onClick={() => setConfirm(true)}
          >
            {A.actions.approve}
          </Btn>
        )}
        <Btn className="admin-btn" disabled={busy} onClick={() => onAddCredits(a.userId)}>
          {A.actions.addCredits}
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
      <DeleteAccountPanel client={client} userId={a.userId} onChanged={onChanged} />
      <h4>{A.history.title}</h4>
      {grants.length === 0 && <p className="ai-settings-hint">{A.history.empty}</p>}
      {grants.map((g, i) => (
        <div className="admin-account-grant" key={i}>
          <span>
            {A.history.bucket[g.bucket]}
            {g.period ? ` ${periodLabel(g.period)}` : ""} · {dateLabel(g.createdAt)}
          </span>
          <span>
            {A.history.amount(g.amount)}
            {g.approvedAt === null ? ` · ${A.history.pendingApproval}` : ""}
          </span>
        </div>
      ))}
      {grants.length >= GRANT_LIMIT && (
        <p className="ai-settings-hint">{A.history.capped(GRANT_LIMIT)}</p>
      )}
      {confirm && (
        <Confirm
          icon="ai"
          kind="primary"
          title={COPY.pending.confirm.title(shortId(a.userId), welcomeGrant?.amount ?? 0)}
          body={a.userId}
          confirmLabel={COPY.pending.confirm.confirm}
          cancelLabel={COPY.pending.confirm.cancel}
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            void approve();
          }}
        />
      )}
    </div>
  );
}
