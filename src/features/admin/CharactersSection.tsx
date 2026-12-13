import { useCallback, useEffect, useState } from "react";

import { Btn } from "@/components/Btn";
import { Confirm } from "@/components/Confirm";
import { characterLabel } from "@/constants/characters";
import type { AdminCharacter, AiAdminClient } from "@/data/aiAdmin";
import { ADMIN_COPY as COPY } from "./copy";
import { dateLabel } from "./format";
import { LoadError, loadError, messageOf, useSingleFlight, type SectionLoad } from "./sectionState";

type Status = { kind: "ok" | "error"; text: string };

export function CharactersSection({ client }: { client: AiAdminClient }) {
  const [load, setLoad] = useState<SectionLoad<AdminCharacter[]>>({ state: "loading" });
  const [confirmFor, setConfirmFor] = useState<string | null>(null);
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const { busy, run } = useSingleFlight();
  const C = COPY.characters;

  const fetchList = useCallback(() => {
    setLoad({ state: "loading" });
    client.listCharacters().then(
      (data) => setLoad({ state: "ready", data }),
      (e) => setLoad(loadError(e)),
    );
  }, [client]);
  useEffect(fetchList, [fetchList]);

  const generate = (id: string) => {
    setConfirmFor(null);
    setStatus(null);
    setWorkingId(id);
    void run(async () => {
      try {
        const r = await client.generateCharacter(id);
        setStatus({ kind: "ok", text: C.done(characterLabel(id) ?? id) });
        setLoad((l) =>
          l.state === "ready"
            ? {
                state: "ready",
                data: l.data.map((c) =>
                  c.id === id ? { id, version: r.version, ready: true, updatedAt: r.updatedAt } : c,
                ),
              }
            : l,
        );
        client.listCharacters().then(
          (data) => setLoad({ state: "ready", data }),
          () => {},
        );
      } catch (e) {
        setStatus({ kind: "error", text: messageOf(e) });
      } finally {
        setWorkingId(null);
      }
    });
  };

  return (
    <section className="admin-section" aria-labelledby="admin-characters-title">
      <div className="admin-section-head">
        <h3 id="admin-characters-title">{C.title}</h3>
      </div>
      {load.state === "loading" && <p className="ai-settings-hint">{COPY.loading}</p>}
      {load.state === "error" && <LoadError load={load} onRetry={fetchList} />}
      {load.state === "ready" &&
        load.data.map((c) => {
          const name = characterLabel(c.id) ?? c.id;
          return (
            <div key={c.id} className="admin-key-row" data-character-id={c.id}>
              <div className="admin-key-info">
                <b>{name}</b>
                <span className="admin-key-hint">
                  {c.ready ? C.ready : C.missing}
                  {c.version !== null && ` · ${C.version(c.version)}`}
                  {" · "}
                  {c.updatedAt ? C.date(dateLabel(c.updatedAt)) : C.noDate}
                </span>
              </div>
              <div className="admin-key-actions">
                <Btn
                  className="admin-btn"
                  disabled={busy}
                  aria-label={c.ready ? C.regenerateLabel(name) : C.generateLabel(name)}
                  onClick={() => setConfirmFor(c.id)}
                >
                  {workingId === c.id ? C.working : c.ready ? C.regenerate : C.generate}
                </Btn>
              </div>
            </div>
          );
        })}
      {status && (
        <p
          role={status.kind === "error" ? "alert" : "status"}
          className={`ai-settings-status ${status.kind === "error" ? "ai-settings-error" : ""}`}
        >
          {status.text}
        </p>
      )}
      {confirmFor && (
        <Confirm
          icon="ai"
          kind="primary"
          title={C.confirm.title(characterLabel(confirmFor) ?? confirmFor)}
          body={`${C.confirm.cost} ${C.confirm.note}`}
          confirmLabel={C.confirm.confirm}
          cancelLabel={C.confirm.cancel}
          onCancel={() => setConfirmFor(null)}
          onConfirm={() => generate(confirmFor)}
        />
      )}
    </section>
  );
}
