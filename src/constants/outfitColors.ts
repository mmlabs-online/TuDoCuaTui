import { COLOR_FROM_DB, COLOR_TO_DB } from "@/data/mappers";

/** Dominant colours for outfit suggestions (F-712.3, D62): up to 3 of the fixed list, never the pattern. */
export const MAX_OUTFIT_COLORS = 3;

/** Colour ids a user may pick: COLOR_TO_DB order, without "hoatiet". server/ai/parity.test.ts keeps the server equal. */
export const OUTFIT_COLOR_IDS: readonly string[] = Object.values(COLOR_TO_DB).filter(
  (id) => id !== "hoatiet",
);

/** The pickable colours among `present`, in the fixed order, with their Vietnamese label. */
export function outfitColorChoices(present: ReadonlySet<string>): { id: string; label: string }[] {
  return OUTFIT_COLOR_IDS.filter((id) => present.has(id)).map((id) => ({
    id,
    label: COLOR_FROM_DB[id],
  }));
}

/** Selection cleaned for use: deduped, only `allowed` ids, sorted, at most 3. */
export function normalizeOutfitColors(
  selected: readonly string[],
  allowed: readonly string[],
): string[] {
  return [...new Set(selected)]
    .filter((id) => allowed.includes(id))
    .sort()
    .slice(0, MAX_OUTFIT_COLORS);
}
