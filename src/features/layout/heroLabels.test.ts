import { describe, expect, it } from "vitest";
import { blankItem } from "@/features/items/blankItem";
import type { Item } from "@/types/item";
import { HERO_LABELS, hasWearData, heroCards, mostWorn, NEW_PURCHASE_DAYS } from "./heroLabels";

const NOW = Date.UTC(2026, 11, 14, 5);
const DAY = 86_400_000;
const ymd = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString().slice(0, 10);
let n = 0;
const item = (over: Partial<Item> = {}): Item => ({
  ...blankItem(),
  id: `h${++n}`,
  name: `Món ${n}`,
  photo: `data:image/png;base64,${n}`,
  createdAt: "2026-01-01",
  ...over,
});
const labels = (cards: ReturnType<typeof heroCards>) =>
  Object.fromEntries(cards.filter((c) => c.label).map((c) => [c.label, c.item.id]));

describe("mostWorn", () => {
  it("is null while nothing has been worn", () => {
    expect(mostWorn([item(), item()])).toBeNull();
  });
  it("picks the highest count, then the most recent wear", () => {
    const a = item({ wearCount: 3, lastWorn: "2026-10-01" });
    const b = item({ wearCount: 3, lastWorn: "2026-12-01" });
    const c = item({ wearCount: 1, lastWorn: "2026-12-10" });
    expect(mostWorn([a, b, c])?.id).toBe(b.id);
  });
});

describe("heroCards", () => {
  it("shows no label at all when there is no data behind any of them", () => {
    const cards = heroCards([item(), item(), item(), item(), item()], NOW);
    expect(cards).toHaveLength(4);
    expect(cards.every((c) => c.label === null)).toBe(true);
  });

  it("gives each label to the item the data supports, never by position", () => {
    const plain = item({ colors: ["Đen"] });
    const worn = item({ wearCount: 8, lastWorn: ymd(3) });
    const bought = item({ purchaseDate: ymd(10) });
    const fav = item({ tags: ["Yêu thích"] });
    const cards = heroCards([plain, worn, bought, fav], NOW);
    expect(labels(cards)).toEqual({
      [HERO_LABELS.mostWorn]: worn.id,
      [HERO_LABELS.newest]: bought.id,
      [HERO_LABELS.favorite]: fav.id,
      [HERO_LABELS.easy]: plain.id,
    });
    // Labelled cards come first.
    expect(cards.map((c) => c.label)).not.toContain(null);
  });

  it("an item with zero wears never carries Mặc nhiều nhất", () => {
    const cards = heroCards([item({ wearCount: 0 }), item({ wearCount: 0 })], NOW);
    expect(cards.some((c) => c.label === HERO_LABELS.mostWorn)).toBe(false);
  });

  it("drops a label whose item has no photo instead of moving it to another item", () => {
    const worn = item({ wearCount: 4, photo: "" });
    const other = item();
    const cards = heroCards([worn, other], NOW);
    expect(cards.map((c) => c.item.id)).toEqual([other.id]);
    expect(cards[0].label).toBeNull();
  });

  it("Mới mua needs a purchase date within the window", () => {
    const old = item({ purchaseDate: ymd(NEW_PURCHASE_DAYS + 1) });
    expect(labels(heroCards([old], NOW))[HERO_LABELS.newest]).toBeUndefined();
    const recent = item({ purchaseDate: ymd(NEW_PURCHASE_DAYS) });
    expect(labels(heroCards([old, recent], NOW))[HERO_LABELS.newest]).toBe(recent.id);
  });

  it("Dễ phối needs only neutral colours on a top, bottom, outer or shoes", () => {
    const dress = item({ category: "Đầm", colors: ["Đen"] });
    const red = item({ colors: ["Đỏ"] });
    const none = item({ colors: [] });
    expect(labels(heroCards([dress, red, none], NOW))[HERO_LABELS.easy]).toBeUndefined();
    const navy = item({ category: "Quần/váy", colors: ["Navy", "Trắng"] });
    expect(labels(heroCards([dress, red, navy], NOW))[HERO_LABELS.easy]).toBe(navy.id);
  });

  it("one label per item: the most-worn item keeps Mặc nhiều nhất; Dễ phối goes to the next neutral piece", () => {
    const both = item({ colors: ["Đen"], wearCount: 2, lastWorn: ymd(1) });
    expect(heroCards([both], NOW)).toEqual([{ item: both, label: HERO_LABELS.mostWorn }]);
    const next = item({ colors: ["Be"], wearCount: 1, lastWorn: ymd(5) });
    expect(labels(heroCards([both, next], NOW))).toEqual({
      [HERO_LABELS.mostWorn]: both.id,
      [HERO_LABELS.easy]: next.id,
    });
  });
});

it("hasWearData", () => {
  expect(hasWearData([item()])).toBe(false);
  expect(hasWearData([item(), item({ wearCount: 1 })])).toBe(true);
});
