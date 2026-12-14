import type { Item } from "@/types/item";
import { mostWorn } from "@/features/layout/heroLabels";
import { STATS_COPY as COPY } from "./copy";
import { isStale } from "./filters";

export type MissingField = "location" | "price";

export function StatsRow({
  items,
  special,
  onToggleSpecial,
  onAddMissing,
  onOutfits,
}: {
  items: Item[];
  special: string;
  onToggleSpecial: (s: string) => void;
  /** Opens the editor on an item that lacks this field (a new item when the wardrobe is empty). */
  onAddMissing?: (field: MissingField) => void;
  /** Opens "Hôm nay mặc gì?", where a worn outfit is recorded. */
  onOutfits?: () => void;
}) {
  const most = mostWorn(items);
  const locations = new Set(items.map((i) => i.location).filter(Boolean)).size;
  const value = items.reduce((s, i) => s + i.price, 0);
  const invite = (label: string, onClick?: () => void) =>
    onClick ? (
      <button type="button" className="stat-invite" onClick={onClick}>
        {label} <span aria-hidden="true">→</span>
      </button>
    ) : (
      <small>{label}</small>
    );
  return (
    <section className="stats-grid">
      <div className="stat-card">
        <span>{COPY.total}</span>
        <strong>{items.length}</strong>
        {locations > 0 ? (
          <small>{COPY.locations(locations)}</small>
        ) : (
          invite(COPY.addLocation, onAddMissing && (() => onAddMissing("location")))
        )}
      </div>
      <div className="stat-card">
        <span>{COPY.value}</span>
        {value > 0 ? (
          <>
            <strong className="money">{value.toLocaleString("vi-VN")} ₫</strong>
            <small>{COPY.valueHint}</small>
          </>
        ) : (
          invite(COPY.addPrice, onAddMissing && (() => onAddMissing("price")))
        )}
      </div>
      <button
        className={`stat-card clickable ${special === "stale" ? "active" : ""}`}
        onClick={() => onToggleSpecial("stale")}
      >
        <span>≥ 90 ngày chưa mặc</span>
        <strong>{items.filter((i) => isStale(i)).length}</strong>
        <small>
          Xem những món bị lãng quên <span>→</span>
        </small>
      </button>
      <button
        className={`stat-card clickable ${special === "never" ? "active" : ""}`}
        onClick={() => onToggleSpecial("never")}
      >
        <span>Chưa mặc lần nào</span>
        <strong>{items.filter((i) => i.wearCount === 0).length}</strong>
        <small>
          Bắt đầu phối đồ <span>→</span>
        </small>
      </button>
      <div className="stat-card most">
        <span>{COPY.mostWorn}</span>
        {most ? (
          <>
            <strong>{most.name}</strong>
            <small>{COPY.wears(most.wearCount)}</small>
          </>
        ) : (
          <>
            <small>{COPY.noWears}</small>
            {onOutfits && invite(COPY.recordWear, onOutfits)}
          </>
        )}
      </div>
    </section>
  );
}
