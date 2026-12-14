// @ts-check
// Same-day cache of outfit suggestions (F-707.3). One row per user, UTC+7 day, wardrobe fingerprint, occasion and
// weather bucket. The fingerprint hashes the loaded candidates' ids and prompt metadata (category, colors, seasons,
// material, name) plus the sorted dominant colours when any (F-712.3), and never wear_count / last_worn (R5), so logging a wear does not spend a credit. Nothing here
// logs the result, names or the fingerprint.
import { withUser } from "../db.js";
import { hashJson } from "./paidCall.js";

/** Bump to invalidate same-day rows after a prompt change. 3: BUG-018 (accessory used once per round). */
export const SUGGEST_CACHE_VERSION = 3;

/** @param {string} season @param {{ cold: boolean, hot: boolean, rain: boolean }} weather */
export const weatherBucket = (season, { cold, hot, rain }) =>
  `c${+cold}h${+hot}r${+rain}:${season}`;

/** @param {string | null | undefined} occasion */
export const cacheOccasion = (occasion) => occasion ?? "none";

/**
 * @param {{ id: string, category: string, colors: string[], seasons: string[], material: string | null, name: string | null }[]} rows
 * @param {string[]} [colors] selected dominant colours; order does not matter
 */
export function suggestFingerprint(rows, colors = []) {
  const items = [...rows]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((r) => ({
      id: r.id,
      category: r.category,
      colors: r.colors,
      seasons: r.seasons,
      material: r.material,
      name: r.name,
    }));
  return hashJson({
    v: SUGGEST_CACHE_VERSION,
    items,
    ...(colors.length ? { colors: [...colors].sort() } : {}),
  });
}

/**
 * A stored body is served only if every item id it names is still among the loaded rows.
 * @param {unknown} body @param {{ id: string }[]} rows
 */
export function isUsableCached(body, rows) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const outfits = /** @type {{ outfits?: unknown }} */ (body).outfits;
  if (!Array.isArray(outfits)) return false;
  const ids = new Set(rows.map((r) => r.id));
  return outfits.every(
    (o) =>
      o &&
      typeof o === "object" &&
      Array.isArray(o.itemIds) &&
      o.itemIds.every((/** @type {unknown} */ i) => typeof i === "string" && ids.has(i)),
  );
}

/**
 * @typedef {{ day: string, fingerprint: string, occasion: string, weatherBucket: string }} CacheKey
 * @param {import("../items.js").Pool} pool
 */
export function createSuggestCache(pool) {
  return {
    /** @param {string} userId @param {CacheKey} k @returns {Promise<unknown>} */
    async get(userId, k) {
      const r = await withUser(
        pool,
        /** @type {any} */ (userId),
        (c) =>
          c.query(
            "select result from suggest_cache where user_id = $1 and day = $2::date and fingerprint = $3 and occasion = $4 and weather_bucket = $5",
            [userId, k.day, k.fingerprint, k.occasion, k.weatherBucket],
          ),
        { readOnly: true },
      );
      return r.rows[0]?.result ?? null;
    },
    /** @param {string} userId @param {CacheKey} k @param {unknown} result */
    async put(userId, k, result) {
      await withUser(pool, /** @type {any} */ (userId), async (c) => {
        await c.query(
          `insert into suggest_cache (user_id, day, fingerprint, occasion, weather_bucket, result)
           values ($1, $2::date, $3, $4, $5, $6::jsonb)
           on conflict (user_id, day, fingerprint, occasion, weather_bucket)
           do update set result = excluded.result, created_at = now()`,
          [userId, k.day, k.fingerprint, k.occasion, k.weatherBucket, JSON.stringify(result)],
        );
        await c.query("delete from suggest_cache where user_id = $1 and day < $2::date - 1", [
          userId,
          k.day,
        ]);
      });
    },
  };
}
