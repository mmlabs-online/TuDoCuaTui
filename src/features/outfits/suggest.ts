import { CATEGORY_TO_DB, COLOR_TO_DB, STATUS_TO_DB } from "@/data/mappers";
import type { AiSuggestResult } from "@/data/aiOutfits";
import type { OccasionId } from "@/constants/occasions";
import { fitsOccasion, tagOccasions } from "@/features/outfits/occasion";
import { fitsStyle, itemColorIds } from "@/features/outfits/style";
import { normalize } from "@/lib/text";
import type { Item } from "@/types/item";

/** Month index 0–11 (Jan–Dec, UTC+7) → season label. */
export const SEASON_BY_MONTH = [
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
] as const;

/** Seasons in which an outer layer (Khoác) is added to an outfit. */
export const COLD_SEASONS: readonly string[] = ["Đông"];

export const VN_OFFSET_MS = 7 * 3600_000;

export const seasonOf = (now: number): string =>
  SEASON_BY_MONTH[new Date(now + VN_OFFSET_MS).getUTCMonth()];

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Today's max at or below this is cold (add outer); at or above HOT is hot (no outer). Rain: chance in %. */
export const WEATHER_COLD_MAX_C = 24;
export const WEATHER_HOT_MAX_C = 32;
export const WEATHER_RAIN_CHANCE = 60;

export type WeatherInput = { minC: number; maxC: number; rainChance: number | null };

export function weatherKind(w?: WeatherInput): { cold: boolean; hot: boolean; rain: boolean } {
  if (!w) return { cold: false, hot: false, rain: false };
  return {
    cold: w.maxC <= WEATHER_COLD_MAX_C,
    hot: w.maxC >= WEATHER_HOT_MAX_C,
    rain: w.rainChance !== null && w.rainChance >= WEATHER_RAIN_CHANCE,
  };
}

/** Words (after `normalize`) of pieces that do badly in rain: high heels, silk, satin, velvet, suede. */
const RAIN_SENSITIVE = /\b(cao got|lua|silk|satin|nhung|velvet|da lon|suede)\b/;

/** True when the name, material or tags say the piece does badly in rain (a soft preference, never a filter). */
export const rainSensitive = (item: Pick<Item, "name" | "material" | "tags">): boolean =>
  RAIN_SENSITIVE.test(normalize([item.name, item.material, ...item.tags].join(" ")));

export type OutfitReason = "season" | "cold" | "hot" | "rain" | "color";
export type Outfit = { main: Item[]; pieces: Item[]; reasons: OutfitReason[] };
export type Suggestion = {
  season: string;
  seasons: string[];
  outfits: Outfit[];
  fallback: boolean;
  /** Colours were selected but no outfit has one in a main piece (F-712.3). */
  colorMiss: boolean;
};
export type SuggestOptions = {
  now: number;
  seed: number;
  avoid?: readonly string[];
  count?: number;
  weather?: WeatherInput;
  occasion?: OccasionId;
  /** Selected dominant colour ids (F-712.3): a soft preference, never drops an outfit. */
  colors?: readonly string[];
};

const ONE_PIECE = ["dress", "set", "ao_dai"];

type Ranked = {
  item: Item;
  avoided: number;
  summerPenalty: number;
  rainPenalty: number;
  colorMiss: number;
};

function shuffle<T>(list: T[], rand: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

type Eligibility = {
  season: string;
  /** Seasons whose items are eligible (calendar season adjusted by weather), no duplicates. */
  seasons: string[];
  cold: boolean;
  hot: boolean;
  rain: boolean;
  outerWanted: boolean;
  /** Per role: items fitting the wanted seasons, or all of the role when none fit (item order). */
  pools: Record<string, Item[]>;
  fallback: boolean;
};

/** Active items in the rule categories, after the season/weather step shared by the rules and the AI pool. */
function eligibility(
  items: readonly Item[],
  opts: { now: number; weather?: WeatherInput; occasion?: OccasionId },
): Eligibility {
  const season = seasonOf(opts.now);
  const { cold, hot, rain } = weatherKind(opts.weather);
  // Weather widens (cold: Đông) or narrows (hot: no Đông) the seasons whose items are eligible.
  let wanted = [season];
  if (cold) wanted = [...wanted.filter((s) => s !== "Hạ"), "Đông"];
  if (hot) wanted = [...wanted.filter((s) => s !== "Đông"), "Hạ"];

  const byRole: Record<string, Item[]> = {};
  for (const item of items) {
    const role = ruleRole(item);
    if (role) (byRole[role] ??= []).push(item);
  }
  const inSeason = (i: Item) => i.seasons.length === 0 || i.seasons.some((s) => wanted.includes(s));
  const hasInSeason = Object.values(byRole).some((all) => all.some(inSeason));
  const pools: Record<string, Item[]> = {};
  for (const [role, all] of Object.entries(byRole)) {
    const fit = all.filter(inSeason);
    pools[role] = fit.length ? fit : all;
  }
  const { occasion } = opts;
  if (occasion) {
    const fitting: Record<string, Item[]> = {};
    for (const [role, list] of Object.entries(pools)) {
      fitting[role] = list.filter((i) => fitsOccasion(i, occasion));
    }
    const mains = [...ONE_PIECE, "top", "bottom"];
    const canBuild =
      ONE_PIECE.some((r) => fitting[r]?.length) || (fitting.top?.length && fitting.bottom?.length);
    for (const role of Object.keys(pools)) {
      if (mains.includes(role)) {
        if (canBuild) pools[role] = fitting[role];
      } else if (fitting[role].length) {
        pools[role] = fitting[role];
      }
    }
  }
  return {
    season,
    seasons: [...new Set(wanted)],
    cold,
    hot,
    rain,
    outerWanted: cold || (!hot && COLD_SEASONS.includes(season)),
    pools,
    fallback: items.length > 0 && !hasInSeason,
  };
}

/** The rule role of an active item, or null for other statuses and for bikini / other. */
function ruleRole(item: Item): string | null {
  if (STATUS_TO_DB[item.status] !== "active") return null;
  const role = CATEGORY_TO_DB[item.category];
  return !role || role === "bikini" || role === "other" ? null : role;
}

/** Colour ids on active outfit-role items (the colours the picker may offer); "hoatiet" is data here. */
export function presentColorIds(items: readonly Item[]): Set<string> {
  const known = new Set(Object.values(COLOR_TO_DB));
  const out = new Set<string>();
  for (const item of items) {
    if (!ruleRole(item)) continue;
    for (const c of itemColorIds(item)) if (known.has(c)) out.add(c);
  }
  return out;
}

export function suggestOutfits(items: readonly Item[], opts: SuggestOptions): Suggestion {
  const { now, seed, count = 3 } = opts;
  const avoid = new Set(opts.avoid ?? []);
  const { season, seasons, cold, hot, rain, outerWanted, pools, fallback } = eligibility(
    items,
    opts,
  );
  const rand = mulberry32(seed);
  const sel = new Set(opts.colors ?? []);
  const hit = (i: Item) => (itemColorIds(i).some((c) => sel.has(c)) ? 0 : 1);
  const colorCount = (u: Ranked[]) =>
    new Set(u.flatMap((r) => itemColorIds(r.item)).filter((c) => sel.has(c))).size;

  const rank = (role: string): Ranked[] =>
    shuffle(pools[role] ?? [], rand)
      .map((item) => ({
        item,
        avoided: avoid.has(item.id) ? 1 : 0,
        summerPenalty: cold && item.seasons.includes("Hạ") ? 1 : 0,
        rainPenalty: rain && rainSensitive(item) ? 1 : 0,
        colorMiss: sel.size ? hit(item) : 0,
      }))
      .sort(
        (a, b) =>
          a.avoided - b.avoided ||
          a.summerPenalty - b.summerPenalty ||
          a.rainPenalty - b.rainPenalty ||
          a.colorMiss - b.colorMiss,
      );

  const units: Ranked[][] = [];
  for (const role of ONE_PIECE) for (const r of rank(role)) units.push([r]);
  const tops = rank("top");
  const bottoms = rank("bottom");
  // Top + bottom: each top takes the first unused bottom that keeps the outfit within the style rules.
  const fitted: Ranked[][] = [];
  const used = new Set<Ranked>();
  for (const t of tops) {
    const b = bottoms.find((x) => !used.has(x) && fitsStyle([t.item, x.item]));
    if (b) {
      used.add(b);
      fitted.push([t, b]);
    }
  }
  // No valid pairing at all: fall back to plain index pairing rather than showing nothing.
  if (fitted.length === 0 && units.length === 0) {
    for (let k = 0; k < Math.min(tops.length, bottoms.length); k++)
      fitted.push([tops[k], bottoms[k]]);
  }
  units.push(...fitted);

  const chosen = units
    .map((u) => ({ u, key: rand() }))
    .sort(
      (a, b) =>
        Math.max(...a.u.map((r) => r.avoided)) - Math.max(...b.u.map((r) => r.avoided)) ||
        Math.max(...a.u.map((r) => r.rainPenalty)) - Math.max(...b.u.map((r) => r.rainPenalty)) ||
        colorCount(b.u) - colorCount(a.u) ||
        a.key - b.key,
    )
    .slice(0, count)
    .map((x) => x.u.map((r) => r.item));

  const shoes = rank("shoes");
  const outer = outerWanted ? rank("outer") : [];
  const accessory = rank("accessory");
  // Shoes / outer already given to an earlier outfit of this round: reused only when nothing else fits.
  // An accessory is never reused in a round (BUG-018; the server strips repeats the same way).
  const usedExtras = new Set<string>();
  // Piece that keeps the outfit within the style rules, preferring one not used yet this round; on a rainy day one
  // that does not mind rain comes first even if it repeats. None fits: leave it out.
  const pick = (list: Ranked[], k: number, base: Item[], reuse: boolean) => {
    const order = list.map((_, n) => list[(k + n) % list.length]);
    const fits = order.filter((r) => fitsStyle([...base, r.item]));
    const fresh = fits.filter((r) => !usedExtras.has(r.item.id));
    const best = reuse
      ? (fresh.find((r) => r.rainPenalty === 0) ??
        fits.find((r) => r.rainPenalty === 0) ??
        fresh[0] ??
        fits[0])
      : (fresh.find((r) => r.rainPenalty === 0) ?? fresh[0]);
    if (!best) return [];
    usedExtras.add(best.item.id);
    return [best.item];
  };

  const outfits = chosen.map((main, k): Outfit => {
    const reasons: OutfitReason[] = [];
    if (main.some((i) => i.seasons.some((s) => seasons.includes(s)))) reasons.push("season");
    if (cold) reasons.push("cold");
    if (hot) reasons.push("hot");
    if (rain) reasons.push("rain");
    if (sel.size && main.some((i) => hit(i) === 0)) reasons.push("color");
    const pieces = [...main];
    for (const [list, reuse] of [
      [shoes, true],
      [outer, true],
      [accessory, false],
    ] as const) {
      pieces.push(...pick(list, k, pieces, reuse));
    }
    return { main, pieces, reasons };
  });
  const colorMiss =
    sel.size > 0 && outfits.length > 0 && !outfits.some((o) => o.reasons.includes("color"));
  return { season, seasons, outfits, fallback, colorMiss };
}

/** Most candidates sent to the AI per call (F-707.1; server limit lowered in F-707.2). */
export const AI_CANDIDATE_CAP = 30;
const POOL_ROLES = ["top", "bottom", "dress", "set", "ao_dai", "shoes", "outer", "accessory"];

/** UTC+7 day number, so the pool seed is stable within a day. */
const vnDayNumber = (now: number) => Math.floor((now + VN_OFFSET_MS) / 86_400_000);

/** Seed of the AI pool: UTC+7 day plus the number of "Đổi gợi ý" taps, so a repeat open sends the same pool. */
export const aiPoolSeed = (now: number, shuffles: number): number =>
  vnDayNumber(now) * 1000 + shuffles;

/**
 * Items offered to the AI: the rule pool after the season/weather step, shuffled per role by `seed` (wear data is
 * never used, D62), occasion-tagged first, roles interleaved round-robin, at most `AI_CANDIDATE_CAP`.
 */
export function candidatePool(
  items: readonly Item[],
  opts: {
    now: number;
    seed: number;
    weather?: WeatherInput;
    occasion?: OccasionId;
    colors?: readonly string[];
  },
): Item[] {
  const { cold, outerWanted, pools } = eligibility(items, opts);
  const { occasion } = opts;
  const rand = mulberry32(opts.seed);
  const tagged = (i: Item) => (occasion && tagOccasions(i.tags).has(occasion) ? 0 : 1);
  const summer = (i: Item) => (cold && i.seasons.includes("Hạ") ? 1 : 0);
  const sel = new Set(opts.colors ?? []);
  const colorMiss = (i: Item) => (sel.size && !itemColorIds(i).some((c) => sel.has(c)) ? 1 : 0);
  const lists = POOL_ROLES.filter((r) => r !== "outer" || outerWanted).map((r) =>
    shuffle(
      [...(pools[r] ?? [])].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      rand,
    ).sort((a, b) => summer(a) - summer(b) || tagged(a) - tagged(b) || colorMiss(a) - colorMiss(b)),
  );
  const out: Item[] = [];
  for (let k = 0; out.length < AI_CANDIDATE_CAP && lists.some((l) => k < l.length); k++) {
    for (const l of lists) {
      if (k < l.length && out.length < AI_CANDIDATE_CAP) out.push(l[k]);
    }
  }
  return out;
}

export type AiOutfit = { pieces: Item[]; reason: string };

/** Plain-text reason: NFC, no control / bidi / zero-width characters, one line, at most 120 code points. */
export function cleanReason(s: string): string {
  return Array.from(
    s
      .normalize("NFC")
      // Tab, newline and U+2028/2029 stay for the whitespace collapse below.
      .replace(
        /[\u0000-\u0008\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g,
        "",
      )
      .replace(/\s+/g, " ")
      .trim(),
  )
    .slice(0, 120)
    .join("")
    .trimEnd();
}

/** Maps the AI answer back to items, dropping outfits that are no longer valid. At most 3 are returned. */
export function toAiOutfits(result: AiSuggestResult, items: readonly Item[]): AiOutfit[] {
  const byId = new Map(items.filter((i) => ruleRole(i)).map((i) => [i.id, i]));
  const seen = new Set<string>();
  const usedAcc = new Set<string>();
  const out: AiOutfit[] = [];
  for (const o of result.outfits) {
    if (out.length === 3) break;
    if (o.itemIds.length < 1 || o.itemIds.length > 5) continue;
    if (new Set(o.itemIds).size !== o.itemIds.length) continue;
    const pieces = o.itemIds.map((id) => byId.get(id));
    if (!pieces.every((p): p is Item => !!p)) continue;
    const reason = cleanReason(o.reason);
    if (!reason) continue;
    // An accessory already used by an earlier kept outfit is dropped (BUG-018; the server does the same).
    const kept = pieces.filter((p) => ruleRole(p) !== "accessory" || !usedAcc.has(p.id));
    if (kept.length === 0) continue;
    const key = kept
      .map((p) => p.id)
      .sort()
      .join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    for (const p of kept) if (ruleRole(p) === "accessory") usedAcc.add(p.id);
    out.push({ pieces: kept, reason });
  }
  return out;
}
