// @ts-check
// The app-wide AI config (F-1201.1): prices per action, monthly spend cap, try-on switch. The only module with
// ai_config SQL. Prices and the switch are cached for a short TTL; the cap is read inside each meter transaction
// (readCapMicroUsd), never cached. A failed read rejects and is not cached: no stale value, no fallback to constants.
import { withAiConfig, withAiConfigAdmin } from "../db.js";
import { ADMIN_AUDIT_ACTIONS, needActor, recordAudit } from "./adminAudit.js";
import { aiConfigAuditValue, isValidCap, parseAiConfigRow, sameAiConfig } from "./aiConfigRules.js";

export const AI_CONFIG_TTL_MS = 10_000;

const SELECT_SQL =
  "select price_photo_fill, price_suggest, price_outfit_render, monthly_cap_micro_usd, tryon_enabled, updated_at from ai_config";

const RETURNING =
  "price_photo_fill, price_suggest, price_outfit_render, monthly_cap_micro_usd, tryon_enabled, updated_at";

/**
 * The single row, parsed. Throws ai_config_invalid when it is missing or corrupt.
 * @param {{ query(text: string, values?: unknown[]): Promise<any> }} client
 * @param {string} [suffix]
 * @returns {Promise<import("./aiConfigRules.js").AiConfig>}
 */
async function readRow(client, suffix = "") {
  const res = await client.query(SELECT_SQL + suffix);
  if (res.rows.length !== 1) {
    throw Object.assign(new Error("ai config invalid"), { code: "ai_config_invalid" });
  }
  return parseAiConfigRow(res.rows[0]);
}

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

  function invalidate() {
    cached = null;
    inflight = null;
    gen++;
  }

  /** @returns {Promise<import("./aiConfigRules.js").AiConfig>} */
  async function load() {
    const startGen = gen;
    const value = await withAiConfig(pool, (c) => readRow(c));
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
    /** Reads the DB now; never serves or fills the cache (admin GET, F-1201.4). */
    readFresh() {
      return withAiConfig(pool, (c) => readRow(c));
    },
    /**
     * Replaces the five values in one transaction with an audit row (F-1201.4). Only the owner may raise the cap
     * (canRaiseCap), judged against the locked stored value. Equal values change nothing and write no audit row; this
     * differs on purpose from creditAdmin.updateSettings, which audits every PUT. The cache is invalidated after commit.
     * @param {{ prices: { photo_fill: number, suggest: number, outfit_render: number }, capMicroUsd: number, tryOnEnabled: boolean }} next
     * @param {{ actorUserId: string, canRaiseCap: boolean }} opts
     * @returns {Promise<{ status: "ok", config: import("./aiConfigRules.js").AiConfig } | { status: "forbidden_raise" }>}
     */
    async update(next, { actorUserId, canRaiseCap }) {
      needActor(actorUserId);
      const out = await withAiConfigAdmin(pool, async (c) => {
        const old = await readRow(c, " for update");
        if (next.capMicroUsd > old.capMicroUsd && !canRaiseCap) {
          return /** @type {const} */ ({ status: "forbidden_raise" });
        }
        if (sameAiConfig(old, { ...next, updatedAt: old.updatedAt })) {
          return /** @type {const} */ ({ status: "ok", config: old });
        }
        const res = await c.query(
          `update ai_config set price_photo_fill = $1, price_suggest = $2, price_outfit_render = $3,
             monthly_cap_micro_usd = $4, tryon_enabled = $5, updated_at = $6::timestamptz returning ${RETURNING}`,
          [
            next.prices.photo_fill,
            next.prices.suggest,
            next.prices.outfit_render,
            next.capMicroUsd,
            next.tryOnEnabled,
            new Date(now()).toISOString(),
          ],
        );
        if (res.rowCount !== 1) throw new Error("ai config update failed");
        const config = parseAiConfigRow(res.rows[0]);
        await recordAudit(c, {
          actorUserId,
          action: ADMIN_AUDIT_ACTIONS.AI_CONFIG_UPDATED,
          oldValue: aiConfigAuditValue(old),
          newValue: aiConfigAuditValue(config),
        });
        return /** @type {const} */ ({ status: "ok", config });
      });
      if (out.status === "ok") invalidate();
      return out;
    },
    /** Forces the next get() to read the DB (update() calls it after commit). */
    invalidate,
  };
}
