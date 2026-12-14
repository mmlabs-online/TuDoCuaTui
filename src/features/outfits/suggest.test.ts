import { describe, expect, it } from "vitest";

import type { OccasionId } from "@/constants/occasions";
import { SEASON_TO_DB } from "@/data/mappers";
import {
  AI_CANDIDATE_CAP,
  aiPoolSeed,
  candidatePool,
  cleanReason,
  COLD_SEASONS,
  presentColorIds,
  rainSensitive,
  SEASON_BY_MONTH,
  seasonOf,
  suggestOutfits,
  toAiOutfits,
  WEATHER_COLD_MAX_C,
  WEATHER_HOT_MAX_C,
  WEATHER_RAIN_CHANCE,
  weatherKind,
  type Outfit,
  type WeatherInput,
} from "@/features/outfits/suggest";
import type { Item } from "@/types/item";

const JULY = Date.UTC(2026, 6, 15, 5); // Hạ
const SEPT = Date.UTC(2026, 8, 15, 5); // Thu
const JAN = Date.UTC(2026, 0, 15, 5); // Đông
const DEC = Date.UTC(2026, 11, 15, 5); // Đông
const NOV = Date.UTC(2026, 10, 20, 5); // Đông
const DAY = 86_400_000;

let n = 0;
const iso = (now: number, daysAgo: number) =>
  new Date(now - daysAgo * DAY).toISOString().slice(0, 10);
const mk = (category: string, over: Partial<Item> = {}): Item => ({
  id: `i${++n}`,
  name: `${category} ${n}`,
  category,
  status: "Đang dùng",
  colors: [],
  seasons: [],
  brand: "",
  size: "",
  location: "",
  price: 0,
  purchaseDate: "",
  material: "",
  tags: [],
  notes: "",
  photo: "",
  wearCount: 5,
  lastWorn: iso(JULY, 120),
  createdAt: "2026-01-01",
  ...over,
});
const many = (category: string, k: number, over: Partial<Item> = {}) =>
  Array.from({ length: k }, () => mk(category, over));
const ids = (o: Outfit) => o.main.map((i) => i.id);
const run = (items: Item[], seed = 1, now = JULY, avoid?: string[]) =>
  suggestOutfits(items, { now, seed, avoid });
const mainIds = (items: Item[], seed = 1, now = JULY) => run(items, seed, now).outfits.flatMap(ids);

describe("season", () => {
  it("seasonOf maps every month", () => {
    const expected = [
      "Đông",
      "Xuân",
      "Xuân",
      "Xuân",
      "Hạ",
      "Hạ",
      "Hạ",
      "Thu",
      "Thu",
      "Thu",
      "Đông",
      "Đông",
    ];
    expected.forEach((s, m) => expect(seasonOf(Date.UTC(2026, m, 15, 5))).toBe(s));
  });

  it("seasonOf uses UTC+7 at month boundaries", () => {
    expect(seasonOf(Date.UTC(2026, 0, 31, 16, 59))).toBe("Đông");
    expect(seasonOf(Date.UTC(2026, 0, 31, 17, 0))).toBe("Xuân");
    expect(seasonOf(Date.UTC(2026, 3, 30, 17, 0))).toBe("Hạ");
    expect(seasonOf(Date.UTC(2026, 9, 31, 17, 0))).toBe("Đông");
    expect(seasonOf(Date.UTC(2026, 11, 31, 17, 0))).toBe("Đông");
  });

  it("SEASON_BY_MONTH covers 12 months with known labels", () => {
    expect(SEASON_BY_MONTH).toHaveLength(12);
    for (const s of SEASON_BY_MONTH) expect(Object.keys(SEASON_TO_DB)).toContain(s);
  });
});

describe("outfit rules", () => {
  it("builds top + bottom outfits", () => {
    const [o] = run([mk("Áo"), mk("Quần/váy")]).outfits;
    expect(o.main.map((i) => i.category)).toEqual(["Áo", "Quần/váy"]);
  });

  it("builds one-piece outfits for Đầm, Set đồ and Áo dài", () => {
    for (const c of ["Đầm", "Set đồ", "Áo dài"]) {
      const { outfits } = run([mk(c)]);
      expect(outfits).toHaveLength(1);
      expect(outfits[0].main.map((i) => i.category)).toEqual([c]);
    }
    expect(run([mk("Áo dài"), mk("Quần/váy")]).outfits[0].main).toHaveLength(1);
  });

  it("adds shoes when available", () => {
    const { outfits } = run([...many("Đầm", 3), ...many("Giày/dép", 2)]);
    for (const o of outfits)
      expect(o.pieces.filter((i) => i.category === "Giày/dép")).toHaveLength(1);
  });

  it("keeps an outfit without shoes", () => {
    expect(run(many("Đầm", 3)).outfits).toHaveLength(3);
  });

  it("adds Khoác only in Đông", () => {
    const items = [...many("Đầm", 3), ...many("Khoác", 2)];
    expect(COLD_SEASONS).toEqual(["Đông"]);
    const has = (now: number) =>
      run(items, 1, now).outfits.every((o) => o.pieces.some((i) => i.category === "Khoác"));
    expect(has(JAN)).toBe(true);
    for (const now of [JULY, SEPT])
      expect(
        run(items, 1, now).outfits.some((o) => o.pieces.some((i) => i.category === "Khoác")),
      ).toBe(false);
  });

  it("adds at most one accessory", () => {
    const { outfits } = run([...many("Đầm", 3), ...many("Phụ kiện", 3)]);
    for (const o of outfits) {
      const acc = o.pieces.filter((i) => i.category === "Phụ kiện");
      expect(acc).toHaveLength(1);
    }
  });

  it("never reuses a main piece", () => {
    const items = [
      ...many("Áo", 4),
      ...many("Quần/váy", 4),
      ...many("Đầm", 2),
      ...many("Giày/dép", 1),
    ];
    for (let seed = 1; seed <= 10; seed++) {
      const all = mainIds(items, seed);
      expect(new Set(all).size).toBe(all.length);
    }
  });

  it("returns at most 3 outfits", () => {
    expect(run(many("Đầm", 10)).outfits).toHaveLength(3);
  });

  it("returns fewer outfits when there are fewer main pieces", () => {
    expect(run(many("Đầm", 2)).outfits).toHaveLength(2);
    expect(run([mk("Áo"), ...many("Quần/váy", 3)]).outfits).toHaveLength(1);
  });

  it("returns no outfits when nothing can be built", () => {
    expect(run([]).outfits).toEqual([]);
    expect(run(many("Áo", 3)).outfits).toEqual([]);
    expect(run(many("Quần/váy", 3)).outfits).toEqual([]);
    expect(run([...many("Giày/dép", 2), ...many("Phụ kiện", 2)]).outfits).toEqual([]);
    expect(run(many("Đầm", 3, { status: "Cất kho" })).outfits).toEqual([]);
  });

  it("excludes Bikini, Loại khác and unknown categories", () => {
    const bad = [...many("Bikini", 2), ...many("Loại khác", 2), ...many("Không rõ", 2)];
    expect(run(bad).outfits).toEqual([]);
    const { outfits } = run([...bad, ...many("Đầm", 3)]);
    for (const o of outfits)
      for (const i of o.pieces)
        expect(["Bikini", "Loại khác", "Không rõ"]).not.toContain(i.category);
  });

  it("uses only Đang dùng items", () => {
    const off = (["Cất kho", "Đang giặt-sửa", "Cho mượn", "Muốn thanh lý"] as const).flatMap(
      (status) => many("Đầm", 2, { status }),
    );
    const good = many("Đầm", 3);
    const goodIds = new Set(good.map((i) => i.id));
    for (const id of mainIds([...off, ...good])) expect(goodIds.has(id)).toBe(true);
  });
});

describe("season eligibility", () => {
  it("empty seasons are eligible and rank like in-season", () => {
    const empty = mk("Đầm", { seasons: [] });
    const tagged = mk("Đầm", { seasons: ["Hạ"] });
    let emptyFirst = false;
    for (let seed = 1; seed <= 30; seed++) {
      const { outfits } = run([empty, tagged], seed);
      expect(outfits.flatMap(ids).sort()).toEqual([empty.id, tagged.id].sort());
      if (outfits[0].main[0].id === empty.id) emptyFirst = true;
    }
    expect(emptyFirst).toBe(true);
  });

  it("skips out-of-season items when the role has an in-season item", () => {
    const winter = mk("Đầm", { seasons: ["Đông"] });
    const summer = mk("Đầm", { seasons: ["Hạ"] });
    for (let seed = 1; seed <= 10; seed++)
      expect(mainIds([winter, summer], seed)).toEqual([summer.id]);
  });

  it("falls back to out-of-season items when the role has none in season", () => {
    const winter = many("Đầm", 2, { seasons: ["Đông"] });
    expect(run(winter).outfits).toHaveLength(2);
  });
});

describe("ranking and shuffle", () => {
  it("wear data does not change the result for a fixed seed", () => {
    const base = [...many("Áo", 4), ...many("Quần/váy", 4), ...many("Đầm", 3)];
    const worn = base.map((i, k) =>
      k % 2 ? { ...i, wearCount: 0, lastWorn: "" } : { ...i, wearCount: 9, lastWorn: iso(JULY, 1) },
    );
    for (let seed = 1; seed <= 10; seed++) {
      expect(mainIds(worn, seed)).toEqual(mainIds(base, seed));
    }
  });

  it("is deterministic for a fixed seed", () => {
    const items = many("Đầm", 6);
    expect(run(items, 7)).toEqual(run(items, 7));
  });

  it("a different seed reorders ties", () => {
    const items = many("Đầm", 6);
    const first = (seed: number) => run(items, seed).outfits[0].main[0].id;
    const base = first(1);
    expect([2, 3, 4, 5, 6, 7, 8].some((s) => first(s) !== base)).toBe(true);
  });

  it("avoid gives a different set when alternatives exist", () => {
    const four = many("Đầm", 4);
    const a = run(four, 1).outfits.flatMap(ids);
    const b = run(four, 2, JULY, a).outfits.flatMap(ids);
    expect(new Set(b)).not.toEqual(new Set(a));
    const six = many("Đầm", 6);
    const c = run(six, 1).outfits.flatMap(ids);
    const d = run(six, 2, JULY, c).outfits.flatMap(ids);
    expect(d.filter((id) => c.includes(id))).toEqual([]);
  });
});

describe("reasons and purity", () => {
  it("reasons", () => {
    expect(run([mk("Đầm", { wearCount: 0, lastWorn: "" })]).outfits[0].reasons).toEqual([]);
    expect(run([mk("Đầm", { lastWorn: iso(JULY, 120) })]).outfits[0].reasons).toEqual([]);
    expect(
      run([mk("Đầm", { lastWorn: iso(JULY, 2), seasons: ["Hạ"] })]).outfits[0].reasons,
    ).toEqual(["season"]);
    expect(run([mk("Đầm", { lastWorn: iso(JULY, 2) })]).outfits[0].reasons).toEqual([]);
  });

  it("does not mutate the input", () => {
    const items = [...many("Áo", 3), ...many("Quần/váy", 3), ...many("Đầm", 2)];
    const copy = structuredClone(items);
    run(items, 3, JULY, [items[0].id]);
    expect(items).toEqual(copy);
  });
});

describe("weather", () => {
  const w = (maxC: number, rainChance: number | null = 10): WeatherInput => ({
    minC: maxC - 5,
    maxC,
    rainChance,
  });
  const withW = (items: Item[], weather?: WeatherInput, seed = 1, now = JULY) =>
    suggestOutfits(items, { now, seed, weather });
  const hasOuter = (o: Outfit) => o.pieces.some((i) => i.category === "Khoác");
  const base = () => [...many("Đầm", 4), ...many("Khoác", 2)];

  it("hot weather in a winter month does not report Đông", () => {
    const only = [mk("Đầm", { seasons: ["Đông"], lastWorn: iso(NOV, 2) })];
    const r = withW(only, w(34, 84), 1, NOV);
    expect(r.outfits[0].reasons).not.toContain("season");
    expect(r.seasons).toEqual(["Hạ"]);
  });

  it("cold weather with no Đông items flags the fallback", () => {
    const summerOnly = [mk("Đầm", { seasons: ["Hạ"] }), mk("Khoác", { seasons: ["Hạ"] })];
    const r = withW(summerOnly, w(18), 1, NOV);
    expect(r.fallback).toBe(true);

    const withWinter = [...summerOnly, mk("Đầm", { seasons: ["Đông"] })];
    expect(withW(withWinter, w(18), 1, NOV).fallback).toBe(false);
  });

  it("in cold weather fallback, items not tagged Hạ rank before summer items", () => {
    const summerDress = mk("Đầm", { name: "Váy hè", seasons: ["Hạ"], wearCount: 0 });
    const autumnDress = mk("Đầm", { name: "Váy thu", seasons: ["Thu"], wearCount: 5 });
    const r = withW([summerDress, autumnDress], w(18), 1, NOV);
    expect(r.outfits[0].main[0].name).toBe("Váy thu");
  });

  it("weather: no weather gives the F-704.1 result", () => {
    const items = base();
    expect(withW(items, undefined)).toEqual(run(items));
    expect(withW(items, w(28, 10)).outfits.map((o) => [ids(o), o.pieces.map((i) => i.id)])).toEqual(
      run(items).outfits.map((o) => [ids(o), o.pieces.map((i) => i.id)]),
    );
    expect(withW(items, w(28, 10)).outfits.map((o) => o.reasons)).toEqual(
      run(items).outfits.map((o) => o.reasons),
    );
  });

  it("weather: cold adds Khoác outside Đông", () => {
    const r = withW(base(), w(22));
    expect(r.outfits.length).toBeGreaterThan(0);
    for (const o of r.outfits) {
      expect(hasOuter(o)).toBe(true);
      expect(o.reasons).toContain("cold");
    }
    expect(run(base()).outfits.some(hasOuter)).toBe(false);
  });

  it("weather: cold makes Đông-tagged items eligible", () => {
    const winter = mk("Đầm", { seasons: ["Đông"] });
    const items = [winter, mk("Đầm", { seasons: ["Hạ"] })];
    const seen = (weather?: WeatherInput) =>
      Array.from({ length: 20 }, (_, k) => withW(items, weather, k + 1).outfits.flatMap(ids)).some(
        (list) => list.includes(winter.id),
      );
    expect(seen(undefined)).toBe(false);
    expect(seen(w(20))).toBe(true);
  });

  it("weather: hot drops Khoác in Đông", () => {
    const r = withW(base(), w(33), 1, JAN);
    for (const o of r.outfits) {
      expect(hasOuter(o)).toBe(false);
      expect(o.reasons).toContain("hot");
    }
    expect(run(base(), 1, JAN).outfits.every(hasOuter)).toBe(true);
  });

  it("weather: hot skips Đông-tagged items when others exist", () => {
    const winter = mk("Đầm", { seasons: ["Đông"] });
    const items = [winter, mk("Đầm", { seasons: ["Hạ"] }), mk("Đầm")];
    for (let s = 1; s <= 20; s++) {
      expect(withW(items, w(34), s, JAN).outfits.flatMap(ids)).not.toContain(winter.id);
    }
    const only = [mk("Đầm", { seasons: ["Đông"] })];
    expect(withW(only, w(34), 1, JAN).outfits).toHaveLength(1);
  });

  it("weather: rain adds the rain reason", () => {
    const items = many("Đầm", 3);
    for (const o of withW(items, w(28, 60)).outfits) expect(o.reasons).toContain("rain");
    for (const o of withW(items, w(28, 59)).outfits) expect(o.reasons).not.toContain("rain");
  });

  it("weather: threshold boundaries", () => {
    expect(weatherKind(w(24)).cold).toBe(true);
    expect(weatherKind(w(24.1)).cold).toBe(false);
    expect(weatherKind(w(32)).hot).toBe(true);
    expect(weatherKind(w(31.9)).hot).toBe(false);
    expect(weatherKind(undefined)).toEqual({ cold: false, hot: false, rain: false });
    expect([WEATHER_COLD_MAX_C, WEATHER_HOT_MAX_C, WEATHER_RAIN_CHANCE]).toEqual([24, 32, 60]);
  });

  it("seasons reports the seasons actually used", () => {
    const items = many("Đầm", 2);
    expect(withW(items, undefined, 1, JULY).seasons).toEqual(["Hạ"]);
    expect(withW(items, w(28), 1, NOV).seasons).toEqual(["Đông"]);
    expect(withW(items, w(34), 1, NOV).seasons).toEqual(["Hạ"]);
    expect(withW(items, w(34), 1, SEPT).seasons).toEqual(["Thu", "Hạ"]);
    expect(withW(items, w(20), 1, JULY).seasons).toEqual(["Đông"]);
    expect(withW(items, w(20), 1, Date.UTC(2026, 2, 15, 5)).seasons).toEqual(["Xuân", "Đông"]);
    expect(withW(items, w(34), 1, JULY).seasons).toEqual(["Hạ"]);
    expect(withW(items, w(20), 1, JAN).seasons).toEqual(["Đông"]);
  });

  it("season reason follows the seasons used", () => {
    const summer = [mk("Đầm", { seasons: ["Hạ"] })];
    expect(withW(summer, w(34), 1, NOV).outfits[0].reasons).toContain("season");
    const winter = [mk("Đầm", { seasons: ["Đông"] })];
    expect(withW(winter, w(20), 1, JULY).outfits[0].reasons).toContain("season");
    expect(withW(summer, w(20), 1, JULY).outfits[0].reasons).not.toContain("season");
  });

  it("weather: null rain chance is not rain", () => {
    expect(weatherKind(w(28, null)).rain).toBe(false);
    for (const o of withW(many("Đầm", 3), w(28, null)).outfits) {
      expect(o.reasons).not.toContain("rain");
    }
  });
});

describe("candidatePool", () => {
  const pool = (items: Item[], now = JULY, weather?: WeatherInput, seed = 1) =>
    candidatePool(items, { now, seed, weather });

  it("only active items in rule categories", () => {
    const keep = mk("Áo");
    const items = [
      keep,
      mk("Áo", { status: "Cất kho" }),
      mk("Áo", { status: "Cho mượn" }),
      mk("Bikini"),
      mk("Loại khác"),
    ];
    expect(pool(items)).toEqual([keep]);
  });

  it("season step", () => {
    const summer = mk("Áo", { seasons: ["Hạ"] });
    const winter = mk("Áo", { seasons: ["Đông"] });
    const none = mk("Áo", { seasons: [] });
    expect(
      pool([summer, winter, none])
        .map((i) => i.id)
        .sort(),
    ).toEqual([summer.id, none.id].sort());
    // nothing fits for this role: all of its items are kept
    const w1 = mk("Quần/váy", { seasons: ["Đông"] });
    const w2 = mk("Quần/váy", { seasons: ["Đông"] });
    expect(
      pool([w1, w2])
        .map((i) => i.id)
        .sort(),
    ).toEqual([w1.id, w2.id].sort());
  });

  it("outer only when the rules add one", () => {
    const outer = mk("Khoác", { seasons: ["Đông"] });
    const top = mk("Áo");
    const has = (list: Item[]) => list.some((i) => i.id === outer.id);
    expect(has(pool([outer, top], JULY))).toBe(false);
    expect(has(pool([outer, top], JULY, { minC: 15, maxC: 20, rainChance: null }))).toBe(true);
    expect(has(pool([outer, top], DEC, { minC: 25, maxC: 33, rainChance: null }))).toBe(false);
    expect(has(pool([outer, top], DEC))).toBe(true);
  });

  it("same items with different wear data give the same pool for the same seed", () => {
    const plain = [...many("Áo", 12), ...many("Quần/váy", 12), ...many("Giày/dép", 4)];
    const worn = plain.map((i, k) => ({
      ...i,
      wearCount: k + 1,
      lastWorn: iso(JULY, k + 1),
    }));
    const unworn = plain.map((i) => ({ ...i, wearCount: 0, lastWorn: "" }));
    for (const seed of [1, 2, 3]) {
      expect(pool(worn, JULY, undefined, seed).map((i) => i.id)).toEqual(
        pool(unworn, JULY, undefined, seed).map((i) => i.id),
      );
    }
  });

  it("different seeds reorder; input order does not matter for a fixed seed", () => {
    const items = [...many("Áo", 30), ...many("Quần/váy", 30)];
    const base = pool(items, JULY, undefined, 1).map((i) => i.id);
    expect(
      [2, 3, 4].some(
        (s) =>
          pool(items, JULY, undefined, s)
            .map((i) => i.id)
            .join() !== base.join(),
      ),
    ).toBe(true);
    const sets = new Set(
      [1, 2, 3, 4, 5].flatMap((s) => pool(items, JULY, undefined, s).map((i) => i.id)),
    );
    expect(sets.size).toBeGreaterThan(AI_CANDIDATE_CAP);
    expect(pool([...items].reverse(), JULY, undefined, 1).map((i) => i.id)).toEqual(base);
  });

  it("cold: non-Hạ before Hạ for every seed", () => {
    const cold = { minC: 15, maxC: 20, rainChance: null };
    const hot = many("Áo", 4, { seasons: ["Hạ", "Đông"] });
    const ok = many("Áo", 4, { seasons: ["Đông"] });
    for (let seed = 1; seed <= 20; seed++) {
      const got = pool([...hot, ...ok], JULY, cold, seed).map((i) => i.id);
      const okIds = new Set(ok.map((i) => i.id));
      expect(got.slice(0, 4).every((id) => okIds.has(id))).toBe(true);
    }
  });

  it("aiPoolSeed: stable within a UTC+7 day and with no shuffles; day and shuffles change it", () => {
    const morning = Date.UTC(2026, 10, 17, 17, 30); // 00:30 on 18 Nov in UTC+7
    const night = Date.UTC(2026, 10, 18, 16, 30); // 23:30 on 18 Nov in UTC+7
    expect(aiPoolSeed(morning, 0)).toBe(aiPoolSeed(night, 0));
    expect(aiPoolSeed(night + 2 * 3600_000, 0)).not.toBe(aiPoolSeed(night, 0));
    expect(aiPoolSeed(morning, 1)).not.toBe(aiPoolSeed(morning, 0));
  });

  it("caps at 30", () => {
    expect(pool(many("Áo", 60))).toHaveLength(AI_CANDIDATE_CAP);
    expect(AI_CANDIDATE_CAP).toBe(30);
  });

  it("round-robin keeps every role under the cap", () => {
    const bottoms = many("Quần/váy", 3);
    const shoes = many("Giày/dép", 2);
    const got = pool([...many("Áo", 50), ...bottoms, ...shoes]);
    expect(got).toHaveLength(AI_CANDIDATE_CAP);
    for (const i of [...bottoms, ...shoes]) expect(got.map((g) => g.id)).toContain(i.id);
  });

  it("same result for shuffled input", () => {
    const items = [
      ...many("Áo", 6),
      ...many("Quần/váy", 4),
      ...many("Đầm", 2),
      ...many("Giày/dép", 3),
    ];
    const rev = [...items].reverse();
    expect(pool(rev).map((i) => i.id)).toEqual(pool(items).map((i) => i.id));
  });

  it("empty wardrobe -> []", () => {
    expect(pool([])).toEqual([]);
  });

  describe("occasion", () => {
    const occ = (items: Item[], occasion: OccasionId | undefined, now = JULY) =>
      candidatePool(items, { now, seed: 1, occasion })
        .map((i) => i.id)
        .sort();
    const sorted = (list: Item[]) => list.map((i) => i.id).sort();

    it("occasion: drops main pieces tagged only for another occasion", () => {
      const work = many("Đầm", 3, { tags: ["đi làm"] });
      const trip = many("Đầm", 3, { tags: ["du lịch"] });
      const plain = mk("Đầm");
      expect(occ([...work, ...trip, plain], "di_lam")).toEqual(sorted([...work, plain]));
    });

    it("occasion: items tagged for it come first within a role for every seed", () => {
      const tagged = mk("Áo", { tags: ["hẹn hò"], wearCount: 3, lastWorn: iso(JULY, 2) });
      const rest = many("Áo", 35, { wearCount: 0, lastWorn: "" });
      for (let seed = 1; seed <= 10; seed++) {
        const got = candidatePool([...rest, tagged], { now: JULY, seed, occasion: "hen_ho" });
        expect(got[0].id).toBe(tagged.id);
        expect(got).toHaveLength(AI_CANDIDATE_CAP);
      }
    });

    it("occasion: shoes, outer and accessory keep all their items when none fit", () => {
      const shoes = many("Giày/dép", 2, { tags: ["du lịch"] });
      const top = mk("Áo");
      expect(occ([top, ...shoes], "di_lam")).toEqual(sorted([top, ...shoes]));
    });

    it("occasion: main pieces fall back to the season pool when the filtered ones cannot build an outfit", () => {
      const tops = many("Áo", 2, { tags: ["đi làm"] });
      const bottoms = many("Quần/váy", 2, { tags: ["đi làm"] });
      expect(occ([...tops, ...bottoms], "hen_ho")).toEqual(sorted([...tops, ...bottoms]));
      const top = mk("Áo", { tags: ["hẹn hò"] });
      const bottom = mk("Quần/váy", { tags: ["đi làm"] });
      expect(occ([top, bottom], "hen_ho")).toEqual(sorted([top, bottom]));
    });

    it("occasion: runs after the season step", () => {
      const winter = mk("Áo", { tags: ["hẹn hò"], seasons: ["Đông"] });
      const summer = mk("Áo", { seasons: ["Hạ"] });
      expect(occ([winter, summer], "hen_ho")).toEqual([summer.id]);
    });

    it("without an occasion, tags are ignored", () => {
      const items = [
        ...many("Đầm", 2, { tags: ["đi làm"] }),
        ...many("Đầm", 2, { tags: ["du lịch"] }),
      ];
      expect(occ(items, undefined)).toEqual(sorted(items));
      expect(candidatePool(items, { now: JULY, seed: 1 })).toEqual(
        candidatePool(items, { now: JULY, seed: 1, occasion: undefined }),
      );
    });

    it("occasion: does not mutate the input", () => {
      const items = [...many("Đầm", 2, { tags: ["đi làm"] }), mk("Áo"), mk("Quần/váy")];
      const copy = structuredClone(items);
      candidatePool(items, { now: JULY, seed: 1, occasion: "di_lam" });
      expect(items).toEqual(copy);
    });
  });
});

describe("suggestOutfits occasion", () => {
  const work = many("Đầm", 3, { tags: ["đi làm"] });
  const party = many("Đầm", 3, { tags: ["dự tiệc"] });

  it("occasion: main pieces come from the occasion", () => {
    const workIds = new Set(work.map((i) => i.id));
    for (let seed = 1; seed <= 10; seed++) {
      const got = suggestOutfits([...work, ...party], {
        now: JULY,
        seed,
        occasion: "di_lam",
      }).outfits.flatMap(ids);
      expect(got).toHaveLength(3);
      for (const id of got) expect(workIds.has(id)).toBe(true);
    }
  });

  it("occasion undefined gives the same result as today", () => {
    const items = [...work, ...party];
    expect(suggestOutfits(items, { now: JULY, seed: 3, occasion: undefined })).toEqual(
      run(items, 3),
    );
  });
});

describe("cleanReason", () => {
  it("removes bidi, zero-width and controls", () => {
    const dirty = "a​b‏c‮de⁦f﻿g\u0007h\u0085i";
    expect(cleanReason(dirty)).toBe("abcdefghi");
  });

  it("line/paragraph separators collapse to a space", () => {
    expect(cleanReason("a\u2028b\u2029c")).toBe("a b c");
    expect(cleanReason("a\u2028b")).toBe(cleanReason("a\nb"));
  });

  it("no trailing space when the cut lands on a space", () => {
    const a = cleanReason("a".repeat(119) + " bc");
    expect(a).toBe("a".repeat(119));
    expect(a.endsWith(" ")).toBe(false);
    const v = cleanReason("ạ".repeat(119) + " đ");
    expect(Array.from(v)).toHaveLength(119);
    expect(v.endsWith(" ")).toBe(false);
  });

  it("NFC and Vietnamese kept", () => {
    const decomposed = "đi chơi mùa Đông".normalize("NFD");
    expect(decomposed).not.toBe("đi chơi mùa Đông");
    expect(cleanReason(decomposed)).toBe("đi chơi mùa Đông");
  });

  it("collapses whitespace, trims, cuts to 120 code points", () => {
    expect(cleanReason("  a \n\t b   c  ")).toBe("a b c");
    const out = cleanReason("ạ".repeat(130));
    expect(Array.from(out)).toHaveLength(120);
  });
});

describe("toAiOutfits", () => {
  const top = mk("Áo");
  const bottom = mk("Quần/váy");
  const shoes = mk("Giày/dép");
  const dress = mk("Đầm");
  const archived = mk("Áo", { status: "Cất kho" });
  const bikini = mk("Bikini");
  const items = [top, bottom, shoes, dress, archived, bikini];
  const o = (itemIds: string[], reason = "ok") => ({ itemIds, reason });
  const run2 = (outfits: { itemIds: string[]; reason: string }[]) =>
    toAiOutfits({ outfits }, items);

  it("maps ids to items in server order", () => {
    const got = run2([o([shoes.id, top.id, bottom.id], "Hợp đi chơi")]);
    expect(got).toEqual([{ pieces: [shoes, top, bottom], reason: "Hợp đi chơi" }]);
  });

  it("drops an outfit with an unknown, archived or bikini id, keeps the rest", () => {
    const good = o([top.id, bottom.id]);
    const got = run2([o([top.id, "nope"]), o([archived.id, bottom.id]), o([bikini.id]), good]);
    expect(got.map((x) => x.pieces.map((p) => p.id))).toEqual([[top.id, bottom.id]]);
  });

  it("drops empty, over-5, duplicate-id and repeated outfits", () => {
    const six = many("Áo", 6);
    const got = toAiOutfits(
      {
        outfits: [
          o([]),
          o(six.slice(0, 5).map((i) => i.id)),
          o(six.map((i) => i.id)),
          o([top.id, top.id]),
          o([top.id, bottom.id]),
          o([bottom.id, top.id], "again"),
        ],
      },
      [top, bottom, ...six],
    );
    expect(got.map((x) => x.pieces.length)).toEqual([5, 2]);
  });

  it("caps at 3", () => {
    const tops = many("Áo", 5);
    expect(toAiOutfits({ outfits: tops.map((t) => o([t.id])) }, tops)).toHaveLength(3);
  });

  it("a one-piece alone is kept", () => {
    expect(run2([o([dress.id])])).toHaveLength(1);
  });

  it("BUG-018: an accessory shared by 3 outfits is kept only in the first", () => {
    const acc = mk("Phụ kiện");
    const d2 = mk("Đầm");
    const d3 = mk("Đầm");
    const got = toAiOutfits(
      {
        outfits: [
          o([top.id, bottom.id, acc.id], "a"),
          o([d2.id, acc.id], "b"),
          o([d3.id, acc.id], "c"),
        ],
      },
      [top, bottom, d2, d3, acc],
    );
    expect(got.map((x) => x.pieces.map((p) => p.id))).toEqual([
      [top.id, bottom.id, acc.id],
      [d2.id],
      [d3.id],
    ]);
  });

  it("BUG-018: outfits identical after stripping collapse; an accessory-only repeat is dropped", () => {
    const acc = mk("Phụ kiện");
    const got = toAiOutfits(
      {
        outfits: [
          o([top.id, bottom.id, acc.id], "a"),
          o([dress.id, acc.id], "b"),
          o([dress.id], "c"),
          o([acc.id], "d"),
        ],
      },
      [...items, acc],
    );
    expect(got.map((x) => x.pieces.map((p) => p.id))).toEqual([
      [top.id, bottom.id, acc.id],
      [dress.id],
    ]);
  });

  it("BUG-018: repeated shoes and outer are untouched", () => {
    const outer = mk("Khoác");
    const d2 = mk("Đầm");
    const got = toAiOutfits(
      { outfits: [o([top.id, bottom.id, outer.id, shoes.id]), o([d2.id, outer.id, shoes.id])] },
      [...items, outer, d2],
    );
    expect(got.map((x) => x.pieces.length)).toEqual([4, 3]);
  });

  it("drops an outfit whose reason is empty after cleaning; {outfits: []} -> []", () => {
    expect(run2([o([top.id], " ​‮ "), o([bottom.id], "ok")])).toHaveLength(1);
    expect(run2([])).toEqual([]);
  });
});

describe("style pairing (F-712.1)", () => {
  const pat = { colors: ["Hoạ tiết"] };
  const patterned = (o: Outfit) => o.pieces.filter((i) => i.colors.includes("Hoạ tiết")).length;

  it("2 patterned tops + 2 patterned bottoms + 2 plain bottoms: no outfit has 2 patterned items", () => {
    const items = [
      ...many("Áo", 2, pat),
      ...many("Quần/váy", 2, pat),
      ...many("Quần/váy", 2, { colors: ["Đen"] }),
    ];
    for (let seed = 1; seed <= 50; seed++) {
      for (const o of run(items, seed).outfits) expect(patterned(o)).toBeLessThanOrEqual(1);
    }
  });

  it("a colourful top is paired with the neutral bottom, not the one adding a 4th accent", () => {
    const top = mk("Áo", { colors: ["Đỏ", "Vàng", "Tím"] });
    const loud = mk("Quần/váy", { colors: ["Cam"] });
    const calm = mk("Quần/váy", { colors: ["Đen"] });
    for (let seed = 1; seed <= 50; seed++) {
      const o = run([top, loud, calm], seed).outfits;
      expect(o).toHaveLength(1);
      expect(ids(o[0])).toEqual([top.id, calm.id]);
    }
  });

  it("extras that break the rules are skipped for one that fits; none fits: left out", () => {
    const dress = mk("Đầm", { colors: ["Hoạ tiết"] });
    const loudShoes = mk("Giày/dép", { colors: ["Hoạ tiết"] });
    const okShoes = mk("Giày/dép", { colors: ["Trắng"] });
    for (let seed = 1; seed <= 20; seed++) {
      expect(run([dress, loudShoes, okShoes], seed).outfits[0].pieces.map((i) => i.id)).toEqual([
        dress.id,
        okShoes.id,
      ]);
      expect(run([dress, loudShoes], seed).outfits[0].pieces).toEqual([dress]);
    }
  });

  it("no valid top + bottom pairing: outfits are still returned", () => {
    const items = [...many("Áo", 2, pat), ...many("Quần/váy", 2, pat)];
    expect(run(items).outfits.length).toBeGreaterThan(0);
  });
});

describe("dominant colours (F-712.3)", () => {
  const navyTops = () => many("Áo", 2, { colors: ["Navy"] });
  const plainTops = () => many("Áo", 4, { colors: ["Đen"] });
  const bottoms = () => many("Quần/váy", 6, { colors: ["Xám"] });
  const pool = (
    items: Item[],
    seed = 1,
    extra: Partial<Parameters<typeof candidatePool>[1]> = {},
  ) => candidatePool(items, { now: JULY, seed, ...extra });

  it("presentColorIds: active outfit-role items only (not stored, bikini, other), known ids only, includes hoatiet as data", () => {
    const items = [
      mk("Áo", { colors: ["Navy", "Trắng"] }),
      mk("Đầm", { colors: ["Hoạ tiết"] }),
      mk("Áo", { colors: ["Đỏ"], status: "Cất kho" }),
      mk("Đồ bơi", { colors: ["Hồng"] }),
      mk("Khác", { colors: ["Cam"] }),
      mk("Áo", { colors: ["màu lạ"] }),
    ];
    expect([...presentColorIds(items)].sort()).toEqual(["hoatiet", "navy", "trang"]);
    expect(presentColorIds([]).size).toBe(0);
  });

  it("candidatePool puts selected-colour items first within a role, other colours and neutrals still present", () => {
    const tops = [...plainTops(), ...navyTops()];
    for (let seed = 1; seed <= 20; seed++) {
      const got = pool(tops, seed, { colors: ["navy"] });
      expect(got).toHaveLength(6);
      expect(got.slice(0, 2).every((i) => i.colors.includes("Navy"))).toBe(true);
      expect(got.slice(2).every((i) => i.colors.includes("Đen"))).toBe(true);
    }
  });

  it("candidatePool: occasion-tagged first, then colour; same seed same pool; no colours = previous order", () => {
    const tagged = mk("Áo", { colors: ["Đen"], tags: ["đi làm"] });
    const items = [...plainTops(), ...navyTops(), tagged];
    const withColor = pool(items, 3, { occasion: "di_lam", colors: ["navy"] });
    expect(withColor[0].id).toBe(tagged.id);
    expect(withColor[1].colors).toEqual(["Navy"]);
    expect(pool(items, 3, { occasion: "di_lam", colors: ["navy"] }).map((i) => i.id)).toEqual(
      withColor.map((i) => i.id),
    );
    expect(pool(items, 3, { occasion: "di_lam", colors: [] }).map((i) => i.id)).toEqual(
      pool(items, 3, { occasion: "di_lam" }).map((i) => i.id),
    );
  });

  it("suggestOutfits prefers outfits with more selected colours in the main pieces and adds the color reason", () => {
    const items = [...plainTops(), ...navyTops(), ...bottoms()];
    for (let seed = 1; seed <= 20; seed++) {
      const r = suggestOutfits(items, { now: JULY, seed, colors: ["navy"] });
      expect(r.outfits).toHaveLength(3);
      expect(r.colorMiss).toBe(false);
      expect(r.outfits[0].reasons).toContain("color");
      expect(r.outfits[1].reasons).toContain("color");
      expect(r.outfits[2].reasons).not.toContain("color");
      expect(r.outfits[0].main.some((i) => i.colors.includes("Navy"))).toBe(true);
    }
  });

  it("suggestOutfits with a colour nobody has: same outfits as without colours, colorMiss true, no color reason", () => {
    const items = [...plainTops(), ...bottoms()];
    for (let seed = 1; seed <= 10; seed++) {
      const plain = suggestOutfits(items, { now: JULY, seed });
      const r = suggestOutfits(items, { now: JULY, seed, colors: ["do"] });
      expect(r.outfits.map(ids)).toEqual(plain.outfits.map(ids));
      expect(r.colorMiss).toBe(true);
      expect(r.outfits.every((o) => !o.reasons.includes("color"))).toBe(true);
    }
  });

  it("suggestOutfits without colours is unchanged (same result for a fixed seed), colorMiss false", () => {
    const items = [...plainTops(), ...navyTops(), ...bottoms()];
    const a = suggestOutfits(items, { now: JULY, seed: 7 });
    const b = suggestOutfits(items, { now: JULY, seed: 7, colors: [] });
    expect(b).toEqual(a);
    expect(a.colorMiss).toBe(false);
    expect(a.outfits.every((o) => !o.reasons.includes("color"))).toBe(true);
    expect(suggestOutfits([], { now: JULY, seed: 1, colors: ["navy"] }).colorMiss).toBe(false);
  });
});

describe("variety and rain (UX review)", () => {
  const extras = (o: Outfit, category: string) =>
    o.pieces.filter((p) => p.category === category).map((p) => p.id);
  const RAIN: WeatherInput = { minC: 24, maxC: 29, rainChance: 90 };

  it("gives each outfit its own shoes and accessory when the wardrobe has enough", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const items = [...many("Đầm", 3), ...many("Giày/dép", 3), ...many("Phụ kiện", 3)];
      const { outfits } = suggestOutfits(items, { now: JULY, seed });
      const shoes = outfits.flatMap((o) => extras(o, "Giày/dép"));
      const acc = outfits.flatMap((o) => extras(o, "Phụ kiện"));
      expect(shoes).toHaveLength(3);
      expect(new Set(shoes).size).toBe(3);
      expect(new Set(acc).size).toBe(3);
    }
  });

  it("BUG-018: one accessory appears in at most one outfit (seeds 1-20, dry and rain)", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const items = [...many("Đầm", 3), mk("Phụ kiện")];
      for (const weather of [undefined, RAIN]) {
        const { outfits } = suggestOutfits(items, { now: JULY, seed, weather });
        expect(outfits).toHaveLength(3);
        expect(outfits.flatMap((o) => extras(o, "Phụ kiện")).length).toBeLessThanOrEqual(1);
      }
    }
  });

  it("BUG-018: a used accessory is not reused when the unused one breaks the style rules", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const plain = mk("Phụ kiện");
      const patterned = mk("Phụ kiện", { colors: ["Hoạ tiết"] });
      const items = [...many("Đầm", 3, { colors: ["Hoạ tiết"] }), plain, patterned];
      const { outfits } = suggestOutfits(items, { now: JULY, seed });
      const acc = outfits.flatMap((o) => extras(o, "Phụ kiện"));
      expect(acc.filter((a) => a === plain.id).length).toBeLessThanOrEqual(1);
      expect(acc).not.toContain(patterned.id);
    }
  });

  it("reuses a piece only when there is no alternative", () => {
    const items = [...many("Đầm", 3), mk("Giày/dép")];
    const { outfits } = suggestOutfits(items, { now: JULY, seed: 3 });
    expect(outfits.every((o) => extras(o, "Giày/dép").length === 1)).toBe(true);
  });

  it("rainy day: shoes that mind rain are skipped while another pair fits, even if it repeats", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const items = [
        ...many("Đầm", 3),
        mk("Giày/dép", { name: "Giày cao gót da bóng" }),
        mk("Giày/dép", { name: "Sandal", tags: ["cao gót"] }),
        mk("Giày/dép", { name: "Sneaker trắng" }),
      ];
      const sneaker = items[items.length - 1].id;
      const { outfits } = suggestOutfits(items, { now: JULY, seed, weather: RAIN });
      expect(outfits.flatMap((o) => extras(o, "Giày/dép"))).toEqual([sneaker, sneaker, sneaker]);
      // A dry day spreads the three pairs instead.
      const dry = suggestOutfits(items, { now: JULY, seed });
      expect(new Set(dry.outfits.flatMap((o) => extras(o, "Giày/dép"))).size).toBe(3);
    }
  });

  it("rainy day: a silk main piece ranks after the others", () => {
    const silk = mk("Đầm", { name: "Đầm hai dây", material: "Lụa tơ tằm" });
    const items = [silk, ...many("Đầm", 3)];
    for (let seed = 1; seed <= 10; seed++) {
      const { outfits } = suggestOutfits(items, { now: JULY, seed, weather: RAIN });
      expect(outfits.flatMap(ids)).not.toContain(silk.id);
    }
  });

  it("rainSensitive reads name, material and tags without diacritics", () => {
    expect(rainSensitive({ name: "Giày CAO GÓT", material: "", tags: [] })).toBe(true);
    expect(rainSensitive({ name: "Áo", material: "Lụa", tags: [] })).toBe(true);
    expect(rainSensitive({ name: "Áo", material: "", tags: ["da lộn"] })).toBe(true);
    expect(rainSensitive({ name: "Sneaker", material: "vải canvas", tags: [] })).toBe(false);
  });
});
