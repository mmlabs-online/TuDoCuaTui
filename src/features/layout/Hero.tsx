import type { Item } from "@/types/item";
import { Btn } from "@/components/Btn";
import { ItemPhoto } from "@/components/ItemPhoto";
import { isStale } from "@/features/items/filters";
import { LAYOUT_COPY } from "@/features/layout/copy";
import { hasWearData, heroCards } from "@/features/layout/heroLabels";
import { OUTFITS_COPY } from "@/features/outfits/copy";

export function Hero({ items, onOutfits }: { items: Item[]; onOutfits?: () => void }) {
  const stale = items.filter((i) => isStale(i)).length;
  // A zero that only means "nothing recorded yet" is not shown as a figure.
  const staleLine =
    items.length === 0
      ? null
      : stale > 0
        ? LAYOUT_COPY.stale.some(stale)
        : hasWearData(items)
          ? LAYOUT_COPY.stale.none
          : LAYOUT_COPY.stale.noData;
  return (
    <section className="intro">
      <div className="hero-copy">
        <p className="eyebrow">TỦ ĐỒ CÁ NHÂN</p>
        <h1>
          Tủ đồ là <em>phong cách</em>
          <br /> của bạn
        </h1>
        {staleLine && <p>{staleLine}</p>}
        {onOutfits && (
          <Btn kind="primary" className="hero-cta" onClick={onOutfits}>
            {OUTFITS_COPY.entry}
          </Btn>
        )}
      </div>
      <div className="hero-collage" aria-label={LAYOUT_COPY.collage}>
        {heroCards(items).map(({ item, label }, index) => (
          <div className={`collage-card collage-${index + 1}`} key={item.id}>
            <ItemPhoto src={item.photo} alt={item.name} fallback={null} />
            {label && <span>{label}</span>}
          </div>
        ))}
        <i className="hero-sparkle sparkle-one">✦</i>
        <i className="hero-sparkle sparkle-two">✧</i>
        <svg className="hero-squiggle" viewBox="0 0 90 25" aria-hidden="true">
          <path d="M2 17c14-23 29 16 44-6 14-20 25 14 42-8" />
        </svg>
      </div>
    </section>
  );
}
