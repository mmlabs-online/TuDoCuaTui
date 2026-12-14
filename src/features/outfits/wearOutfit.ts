import type { WearOutcome } from "@/data/repo";
import type { Item } from "@/types/item";

/** The existing per-item wear call ("Mặc hôm nay"): +1 records today, -1 removes the latest wear. */
export type WearFn = (item: Item, delta: 1 | -1) => Promise<WearOutcome>;

export type OutfitWearResult = {
  /** Items that got a new wear for today; only these are undone. */
  added: Item[];
  /** Items that already had a wear for today (nothing added, nothing to undo). */
  already: Item[];
  /** Set when a call failed; the items after it were not sent. */
  error?: unknown;
};

/**
 * "Mặc bộ này hôm nay": one wear per piece through the existing wear call, one at a time so a failure stops the
 * rest. Pieces already worn today are left alone (the server adds nothing for them), so undo never removes an
 * older wear.
 */
export async function wearOutfit(pieces: readonly Item[], wear: WearFn): Promise<OutfitWearResult> {
  const added: Item[] = [];
  const already: Item[] = [];
  for (const item of pieces) {
    try {
      const out = await wear(item, 1);
      (out.already ? already : added).push(item);
    } catch (error) {
      return { added, already, error };
    }
  }
  return { added, already };
}

/** Undo of `wearOutfit`: -1 for every item it added. Returns the items whose undo failed (still worn). */
export async function undoOutfitWear(added: readonly Item[], wear: WearFn) {
  const left: Item[] = [];
  let error: unknown;
  for (const item of added) {
    try {
      await wear(item, -1);
    } catch (e) {
      left.push(item);
      error ??= e;
    }
  }
  return { left, error };
}

export const errorText = (e: unknown, fallback: string): string =>
  (e instanceof Error && e.message) || fallback;
