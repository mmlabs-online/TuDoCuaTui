import { useEffect, useRef, useState, type ReactNode } from "react";
import { Btn } from "@/components/Btn";
import { Icon } from "@/components/Icon";
import { ItemPhoto } from "@/components/ItemPhoto";
import { categoryIcons } from "@/constants/wardrobe";
import { OUTFITS_COPY as COPY } from "@/features/outfits/copy";
import { OutfitCollage } from "@/features/outfits/OutfitCollage";
import { errorText, undoOutfitWear, wearOutfit, type WearFn } from "@/features/outfits/wearOutfit";
import type { Item } from "@/types/item";

const icon = (item: Item) => <span>{categoryIcons[item.category]}</span>;
const thumb = (item: Item) => (
  <span className="outfit-thumb">
    {item.photo ? <ItemPhoto src={item.photo} alt="" fallback={icon(item)} /> : icon(item)}
  </span>
);

function PieceButton({ item, onOpenItem }: { item: Item; onOpenItem: (item: Item) => void }) {
  return (
    <button
      className="outfit-piece"
      aria-label={COPY.openItem(item.name || item.category)}
      onClick={() => onOpenItem(item)}
    >
      {thumb(item)}
      <span className="outfit-name">{item.name || item.category}</span>
      <small>{item.category}</small>
    </button>
  );
}

/** Expanded card: each piece with its full name, category and colours (no cut-off). */
function PieceRow({ item, onOpenItem }: { item: Item; onOpenItem: (item: Item) => void }) {
  return (
    <li>
      <button
        className="outfit-piece-row"
        aria-label={COPY.openItem(item.name || item.category)}
        onClick={() => onOpenItem(item)}
      >
        {thumb(item)}
        <span className="outfit-piece-text">
          <span className="outfit-piece-name">{item.name || item.category}</span>
          <small>{[item.category, ...item.colors].join(" · ")}</small>
        </span>
      </button>
    </li>
  );
}

type WearState =
  | { kind: "idle"; note?: string }
  | { kind: "saving"; added: Item[] }
  | { kind: "undoing"; added: Item[] }
  | { kind: "done"; added: Item[]; already: number; error?: string };

export function OutfitCard({
  head,
  reason,
  pieces,
  onOpenItem,
  wear,
  renderPanel,
}: {
  head: ReactNode;
  reason?: string;
  pieces: Item[];
  onOpenItem: (item: Item) => void;
  wear?: WearFn;
  /** The character picker and render panel, shown on the right of an expanded card. */
  renderPanel?: () => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState<"list" | "collage">("list");
  const [w, setW] = useState<WearState>({ kind: "idle" });
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  const doWear = async () => {
    if (!wear || w.kind === "saving" || w.kind === "undoing") return;
    setW({ kind: "saving", added: [] });
    const r = await wearOutfit(pieces, wear);
    if (!live.current) return;
    if (r.error !== undefined && r.added.length === 0) {
      setW({ kind: "idle", note: COPY.wear.failed(errorText(r.error, COPY.wear.fallbackError)) });
      return;
    }
    setW({
      kind: "done",
      added: r.added,
      already: r.already.length,
      ...(r.error !== undefined
        ? { error: COPY.wear.partial(r.added.length, errorText(r.error, COPY.wear.fallbackError)) }
        : {}),
    });
  };
  const doUndo = async () => {
    if (!wear || w.kind !== "done") return;
    setW({ kind: "undoing", added: w.added });
    const r = await undoOutfitWear(w.added, wear);
    if (!live.current) return;
    if (r.left.length === 0) {
      setW({ kind: "idle", note: COPY.wear.undone });
      return;
    }
    setW({
      kind: "done",
      added: r.left,
      already: 0,
      error: COPY.wear.undoFailed(errorText(r.error, COPY.wear.fallbackError)),
    });
  };

  let status = "";
  if (w.kind === "idle") status = w.note ?? "";
  else if (w.kind === "saving") status = COPY.wear.saving;
  else if (w.kind === "undoing") status = COPY.wear.undoing;
  else if (w.error) status = w.error;
  else if (w.added.length === 0) status = COPY.wear.allAlready;
  else
    status = [COPY.wear.recorded(w.added.length), w.already ? COPY.wear.already(w.already) : ""]
      .filter(Boolean)
      .join(" ");
  const worn = w.kind === "done" || w.kind === "undoing";

  return (
    <section className={"outfit-card" + (expanded ? " outfit-card--open" : "")}>
      <div className="outfit-head">{head}</div>
      {reason && <p className="outfit-reason">{reason}</p>}
      {expanded ? (
        <div className="outfit-split">
          <div className="outfit-split-main">
            <div className="outfit-view-switch" role="group" aria-label={COPY.collage.switchLabel}>
              <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>
                {COPY.collage.list}
              </button>
              <button
                type="button"
                aria-pressed={view === "collage"}
                onClick={() => setView("collage")}
              >
                {COPY.collage.view}
              </button>
            </div>
            {view === "collage" ? (
              <OutfitCollage pieces={pieces} />
            ) : (
              <ul className="outfit-piece-list">
                {pieces.map((item) => (
                  <PieceRow key={item.id} item={item} onOpenItem={onOpenItem} />
                ))}
              </ul>
            )}
          </div>
          {renderPanel && <div className="outfit-split-render">{renderPanel()}</div>}
        </div>
      ) : (
        <div className="outfit-pieces">
          {pieces.map((item) => (
            <PieceButton key={item.id} item={item} onOpenItem={onOpenItem} />
          ))}
        </div>
      )}
      <div className="outfit-card-actions">
        {wear && (
          <Btn
            kind="primary"
            className="btn-plain outfit-wear-btn"
            onClick={doWear}
            disabled={w.kind === "saving" || worn}
          >
            <Icon name="check" />
            {worn ? COPY.wear.done : COPY.wear.action}
          </Btn>
        )}
        <Btn
          kind="secondary"
          className="outfit-expand-btn"
          aria-expanded={expanded}
          onClick={() => setExpanded((x) => !x)}
        >
          {expanded ? COPY.details.close : COPY.details.open}
        </Btn>
      </div>
      {wear && (
        <div className="outfit-wear-status">
          <p role="status" className={w.kind === "done" && w.error ? "outfit-render-error" : ""}>
            {status}
          </p>
          {w.kind === "done" && w.added.length > 0 && (
            <button type="button" className="text-btn outfit-undo" onClick={doUndo}>
              {COPY.wear.undo}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
