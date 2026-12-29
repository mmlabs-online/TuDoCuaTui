import { ItemPhoto } from "@/components/ItemPhoto";
import { categoryIcons } from "@/constants/wardrobe";
import { collageLayers } from "@/features/outfits/collage";
import { OUTFITS_COPY } from "@/features/outfits/copy";
import type { Item } from "@/types/item";

const COPY = OUTFITS_COPY.collage;

function Tile({ item }: { item: Item }) {
  const name = item.name || item.category;
  const placeholder = (note?: string) => (
    <span className="outfit-collage-placeholder">
      <span className="outfit-collage-glyph" aria-hidden>
        {categoryIcons[item.category]}
      </span>
      <span className="outfit-collage-name">{name}</span>
      {note && <small>{note}</small>}
    </span>
  );
  return (
    <div className="outfit-collage-tile">
      {item.photo ? (
        <ItemPhoto src={item.photo} alt={name} fallback={placeholder()} />
      ) : (
        placeholder(COPY.noPhoto)
      )}
    </div>
  );
}

/** F-710: the outfit's own photos as one board. No provider call, no credits. */
export function OutfitCollage({ pieces }: { pieces: Item[] }) {
  const { main, extras } = collageLayers(pieces);
  const column = (items: Item[], kind: "main" | "extras") =>
    items.length > 0 && (
      <div className={`outfit-collage-column outfit-collage-column--${kind}`}>
        {items.map((item) => (
          <Tile key={item.id} item={item} />
        ))}
      </div>
    );
  return (
    <div className="outfit-collage" role="group" aria-label={COPY.boardLabel}>
      {column(main, "main")}
      {column(extras, "extras")}
    </div>
  );
}
