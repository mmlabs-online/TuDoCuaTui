// @ts-check
// The app-wide AI config (F-1201.1): prices per action, monthly spend cap, try-on switch. The only module with
// ai_config SQL. Prices and the switch are cached for a short TTL; the cap is read inside each meter transaction
// (readCapMicroUsd), never cached. A failed read rejects and is not cached: no stale value, no fallback to constants.
import { withAiConfig } from "../db.js";
import { isValidCap, parseAiConfigRow } from "./aiConfigRules.js";

export const AI_CONFIG_TTL_MS = 10_000;

const SELECT_SQL =
  "select price_photo_fill, price_suggest, price_outfit_render, monthly_cap_micro_usd, tryon_enabled, updated_at from ai_config";

/**
 * The cap, read on the caller's open transaction.
 * @param {{ query(text: string, values?: unknown[]): Promise<any> }} client
 * @returns {Promise<number>}
 */
export async function readCapMicroUsd(client) {
  const res = await client.query("select monthly_cap_micro_usd from ai_config");
  const cap = res.rows.length === 1 ? res.rows[0].monthly_cap_micro_usd : null;
  if (!isValidCap(cap)) {
    throw Object.assign(new Error("ai config invalid"), { code: "ai_config_invalid" });
  }
  return cap;
}

/**
 * @param {{ connect?(): Promise<any> }} pool
 * @param {{ now?: () => number, ttlMs?: number }} [opts]
 */
export function createAiConfig(pool, { now = Date.now, ttlMs = AI_CONFIG_TTL_MS } = {}) {
  /** @type {{ value: import("./aiConfigRules.js").AiConfig, at: number } | null} */
  let cached = null;
  /** @type {Promise<import("./aiConfigRules.js").AiConfig> | null} */
  let inflight = null;
  let gen = 0;

  /** @returns {Promise<import("./aiConfigRules.js").AiConfig>} */
  async function load() {
    const startGen = gen;
    const res = await withAiConfig(pool, (c) => c.query(SELECT_SQL));
    if (res.rows.length !== 1) {
      throw Object.assign(new Error("ai config invalid"), { code: "ai_config_invalid" });
    }
    const value = parseAiConfigRow(res.rows[0]);
    if (gen === startGen) cached = { value, at: now() };
    return value;
  }

  return {
    /** @returns {Promise<import("./aiConfigRules.js").AiConfig>} */
    async get() {
      if (cached && now() - cached.at < ttlMs) return cached.value;
      if (!inflight) {
        const p = load().finally(() => {
          if (inflight === p) inflight = null;
        });
        inflight = p;
      }
      return inflight;
    },
    /** Forces the next get() to read the DB (F-1201.4 calls it after a PUT). */
    invalidate() {
      cached = null;
      inflight = null;
      gen++;
    },
  };
}
