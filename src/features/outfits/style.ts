import { COLOR_TO_DB } from "@/data/mappers";
import type { Item } from "@/types/item";

/** Neutral colour ids; server/ai/outfitSuggest.js keeps a copy, parity.test.ts keeps the two equal. */
export const NEUTRAL_COLOR_IDS: readonly string[] = [
  "den",
  "trang",
  "xam",
  "kem",
  "be",
  "nau",
  "navy",
];
export const PATTERN_COLOR_ID = "hoatiet";

/** At most 1 patterned item and at most 3 distinct non-neutral colours across the outfit (F-712.1). */
export function passesStyleRules(colorIdLists: readonly (readonly string[])[]): boolean {
  const patterned = colorIdLists.filter((l) => l.includes(PATTERN_COLOR_ID)).length;
  const accents = new Set(
    colorIdLists.flat().filter((c) => c !== PATTERN_COLOR_ID && !NEUTRAL_COLOR_IDS.includes(c)),
  );
  return patterned <= 1 && accents.size <= 3;
}

/** Colour ids of an item; labels outside the mapper stay as they are (counted as non-neutral). */
export const itemColorIds = (item: Pick<Item, "colors">): string[] =>
  item.colors.map((c) => COLOR_TO_DB[c] ?? c);

export const fitsStyle = (items: readonly Pick<Item, "colors">[]): boolean =>
  passesStyleRules(items.map(itemColorIds));
