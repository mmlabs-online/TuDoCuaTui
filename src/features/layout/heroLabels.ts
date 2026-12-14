import { CATEGORY_TO_DB } from "@/data/mappers";
import { daysSince } from "@/lib/dates";
import { normalize } from "@/lib/text";
import { NEUTRAL_COLOR_IDS, itemColorIds } from "@/features/outfits/style";
import type { Item } from "@/types/item";

export const HERO_LABELS = {
  newest: "Mới mua",
  favorite: "Yêu thích",
  mostWorn: "Mặc nhiều nhất",
  easy: "Dễ phối",
} as const;
export type HeroLabel = (typeof HERO_LABELS)[keyof typeof HERO_LABELS];

/** "Mới mua" only for a purchase date at most this many days ago. */
export const NEW_PURCHASE_DAYS = 60;
const FAVORITE_TAG = "yeu thich";
/** Categories where a plain neutral piece is the "easy to pair" one (not dresses or sets: they stand alone). */
const EASY_ROLES = new Set(["top", "bottom", "outer", "shoes"]);

const byWear = (a: Item, b: Item) =>
  b.wearCount - a.wearCount || (b.lastWorn > a.lastWorn ? 1 : b.lastWorn < a.lastWorn ? -1 : 0);

/**
 * The most-worn item: highest wear count, then the most recent wear, then list order. Null while nothing has been
 * worn, so no screen names a "most worn" item from zero data. The hero and the stats tile both use this.
 */
export function mostWorn(items: readonly Item[]): Item | null {
  const worn = items.filter((i) => i.wearCount > 0);
  return worn.length ? [...worn].sort(byWear)[0] : null;
}

function newest(items: readonly Item[], now: number): Item | null {
  const recent = items.filter((i) => {
    const d = daysSince(i.purchaseDate, now);
    return d !== null && d >= 0 && d <= NEW_PURCHASE_DAYS;
  });
  return recent.sort((a, b) => (a.purchaseDate < b.purchaseDate ? 1 : -1))[0] ?? null;
}

function favorite(items: readonly Item[]): Item | null {
  const tagged = items.filter((i) => i.tags.some((t) => normalize(t) === FAVORITE_TAG));
  return tagged.sort(byWear)[0] ?? null;
}

function easy(items: readonly Item[]): Item | null {
  const plain = items.filter((i) => {
    const ids = itemColorIds(i);
    const role = CATEGORY_TO_DB[i.category];
    return (
      ids.length > 0 && ids.every((c) => NEUTRAL_COLOR_IDS.includes(c)) && EASY_ROLES.has(role)
    );
  });
  return plain.sort(byWear)[0] ?? null;
}

export type HeroCard = { item: Item; label: HeroLabel | null };

/**
 * Up to 4 photo cards for the hero collage. Each label goes to the item the data supports (computed over the whole
 * wardrobe, one label per item); a label whose item has no photo, or that has no item, is not shown at all. Labelled
 * cards come first, the rest of the slots are other photos without a label.
 */
export function heroCards(items: readonly Item[], now = Date.now(), slots = 4): HeroCard[] {
  const taken = new Set<string>();
  const labelled: HeroCard[] = [];
  // In priority order; each rule looks only at items without a label yet, so one item never gets two labels and
  // a label goes to the next item the data supports instead of disappearing.
  const rules: [HeroLabel, (list: readonly Item[]) => Item | null][] = [
    [HERO_LABELS.mostWorn, mostWorn],
    [HERO_LABELS.newest, (list) => newest(list, now)],
    [HERO_LABELS.favorite, favorite],
    [HERO_LABELS.easy, easy],
  ];
  for (const [label, rule] of rules) {
    const item = rule(items.filter((i) => !taken.has(i.id)));
    if (!item) continue;
    taken.add(item.id);
    // A label whose item has no photo is not shown; it is never moved to another item.
    if (item.photo) labelled.push({ item, label });
  }
  const rest = items
    .filter((i) => i.photo && !labelled.some((c) => c.item.id === i.id))
    .map((item) => ({ item, label: null }));
  return [...labelled, ...rest].slice(0, slots);
}

/** True once at least one wear has been recorded anywhere in the wardrobe. */
export const hasWearData = (items: readonly Item[]) =>
  items.some((i) => i.wearCount > 0 || i.lastWorn !== "");
