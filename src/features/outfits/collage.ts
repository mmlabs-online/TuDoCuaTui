import { CATEGORY_TO_DB, type CategoryId } from "@/data/mappers";
import type { Item } from "@/types/item";

/** F-710 layer order: main (top, then bottom; or one piece) → outer → shoes → accessory. */
const RANK: Partial<Record<CategoryId, number>> = {
  bottom: 1,
  outer: 2,
  shoes: 3,
  accessory: 4,
};
const rank = (item: Item) => RANK[CATEGORY_TO_DB[item.category]] ?? 0;

export function collageLayers(pieces: Item[]): { main: Item[]; extras: Item[] } {
  const sorted = [...pieces].sort((a, b) => rank(a) - rank(b));
  return {
    main: sorted.filter((item) => rank(item) <= 1),
    extras: sorted.filter((item) => rank(item) > 1),
  };
}
