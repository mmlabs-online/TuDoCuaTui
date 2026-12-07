import { useEffect, useMemo, useRef, useState } from "react";

import { Btn } from "@/components/Btn";
import { Icon } from "@/components/Icon";
import { Modal } from "@/components/Modal";
import type { Backup, RestoreSummary } from "@/data/backup";
import type { ImportResult } from "@/data/useWardrobe";
import type { Item } from "@/types/item";
import { aiAvailability } from "@/features/items/aiFill";
import type { EditorAi } from "@/features/items/useAiFill";
import { useAiLoad } from "@/features/items/useAiLoad";
import { IMPORT_EXPORT_COPY } from "@/features/import-export/copy";
import { buildCsvPreview } from "@/features/import-export/csv/preview";
import { type CsvPhase, ImportCsvTab } from "@/features/import-export/ImportCsvTab";
import { ImportJsonTab } from "@/features/import-export/ImportJsonTab";
import { ImportPhotosTab } from "@/features/import-export/ImportPhotosTab";
import { type ImportPhotosFn, usePhotoImport } from "@/features/import-export/usePhotoImport";
import { useJsonRestore } from "@/features/import-export/useJsonRestore";

const COPY = IMPORT_EXPORT_COPY.import;

export function ImportModal({
  onClose,
  locations,
  importMany,
  importPhotos,
  onImported,
  restoreBackup,
  onRestored,
  ai,
}: {
  onClose: () => void;
  locations: string[];
  importMany: (
    list: Item[],
    opts: { onProgress: (done: number, total: number) => void; signal: AbortSignal },
  ) => Promise<ImportResult[]>;
  importPhotos: ImportPhotosFn;
  onImported: (count: number) => void;
  restoreBackup: (b: Backup) => Promise<RestoreSummary>;
  onRestored: (s: RestoreSummary) => void;
  /** AI for the Photos tab (F-703); without it the checkbox is not shown. */
  ai?: EditorAi;
}) {
  const [tab, setTab] = useState(0);
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<CsvPhase>("edit");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<ImportResult[]>([]);
  const aiLoad = useAiLoad(tab === 0 ? ai?.credits : undefined);
  const availability = aiAvailability(aiLoad.load, true, "photo_fill");
  const photos = usePhotoImport({
    importPhotos,
    onImported,
    tagger: ai && availability.kind === "ready" ? ai.tagger : null,
  });
  // The run may have spent credits: refresh the balance once when it ends (not per photo).
  const { refresh } = aiLoad;
  const aiRan = useRef(false);
  useEffect(() => {
    if (photos.phase === "running" && photos.aiOn) aiRan.current = true;
    if (photos.phase === "edit") aiRan.current = false;
    if ((photos.phase === "done" || photos.phase === "stopped") && aiRan.current) {
      aiRan.current = false;
      refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos.phase]);
  const json = useJsonRestore(restoreBackup, onRestored, onClose);
  const controllerRef = useRef<AbortController | null>(null);
  const preview = useMemo(() => buildCsvPreview(text, { locations }), [text, locations]);

  // Closing the modal (any route ends in unmount) stops the import after the current row.
  useEffect(() => () => controllerRef.current?.abort(), []);

  const start = async () => {
    if (preview.kind !== "ready") return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setProgress({ done: 0, total: preview.items.length });
    setPhase("running");
    const out = await importMany(preview.items, {
      onProgress: (done, total) => setProgress({ done, total }),
      signal: controller.signal,
    });
    setResults(out);
    setPhase("done");
    const ok = out.filter((r) => r.ok).length;
    if (ok > 0) onImported(ok);
  };

  const csvReady = preview.kind === "ready" && preview.items.length > 0;
  const photosBusy = photos.phase === "running";
  const photoCount = photos.jobs.length;
  const primary =
    tab === 0
      ? photosBusy
        ? { label: COPY.processing, disabled: true, onClick: undefined }
        : photos.phase === "edit"
          ? {
              label: COPY.photos.importN(photoCount),
              disabled: photoCount === 0,
              onClick: () => void photos.run(),
            }
          : { label: COPY.csv.done, disabled: false, onClick: onClose }
      : tab === 2
        ? json.primary
        : phase === "running"
          ? { label: COPY.processing, disabled: true, onClick: undefined }
          : phase === "done"
            ? { label: COPY.csv.done, disabled: false, onClick: onClose }
            : {
                label: COPY.csv.importN(preview.kind === "ready" ? preview.items.length : 0),
                disabled: !csvReady,
                onClick: start,
              };

  return (
    <Modal onClose={onClose}>
      <div className="modal-header import-header">
        <div>
          <p className="eyebrow">{COPY.eyebrow}</p>
          <h2>
            {COPY.titleBefore} <em>{COPY.titleEm}</em>
          </h2>
        </div>
        <span className="modal-doodle">✦</span>
        <button className="icon-btn" onClick={onClose} aria-label={COPY.close}>
          <Icon name="close" />
        </button>
      </div>
      <div className="tabs">
        {COPY.tabs.map((x, i) => (
          <button
            className={tab === i ? "active" : ""}
            onClick={() => setTab(i)}
            disabled={phase === "running" || photosBusy || json.phase === "running"}
            key={x}
          >
            {x}
          </button>
        ))}
      </div>
      <div className="import-content">
        {tab === 0 && (
          <ImportPhotosTab
            photos={photos}
            locations={locations}
            ai={ai && { availability, retry: aiLoad.retry }}
          />
        )}
        {tab === 1 && (
          <ImportCsvTab
            text={text}
            onText={setText}
            preview={preview}
            phase={phase}
            progress={progress}
            results={results}
          />
        )}
        {tab === 2 && <ImportJsonTab json={json} />}
      </div>
      <div className="modal-footer">
        <div />
        <div>
          <Btn onClick={onClose}>{COPY.cancel}</Btn>
          <Btn kind="primary" onClick={primary.onClick} disabled={primary.disabled}>
            {primary.label}
          </Btn>
        </div>
      </div>
    </Modal>
  );
}
