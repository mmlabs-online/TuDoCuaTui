// @ts-check
// Pure rules for the app-wide AI config (F-1201.1, D61): bounds, defaults and the row parser. No I/O.
// DEFAULT_AI_CONFIG is for tests and documentation only, never a runtime fallback (the reader fails closed).
import { CREDIT_PRICES, PRICED_KINDS } from "./creditMath.js";

export { PRICED_KINDS };

/** OQ-35: no price above 100 credits without a new decision. */
export const PRICE_MAX = 100;
/** OQ-25: the cap cannot be set above $20; raising this needs a decision. The DB check repeats it. */
export const HARD_CAP_CEILING_MICRO_USD = 20_000_000;
export const DEFAULT_CAP_MICRO_USD = 20_000_000;

export const DEFAULT_AI_CONFIG = Object.freeze({
  prices: Object.freeze({
    photo_fill: CREDIT_PRICES.photo_fill,
    suggest: CREDIT_PRICES.suggest,
    outfit_render: CREDIT_PRICES.outfit_render,
  }),
  capMicroUsd: DEFAULT_CAP_MICRO_USD,
  tryOnEnabled: true,
});

/**
 * @typedef {{
 *   prices: Readonly<{ photo_fill: number, suggest: number, outfit_render: number }>,
 *   capMicroUsd: number,
 *   tryOnEnabled: boolean,
 *   updatedAt: unknown,
 * }} AiConfig
 */

const invalid = () => Object.assign(new Error("ai config invalid"), { code: "ai_config_invalid" });

/** @param {unknown} v */
export const isValidPrice = (v) =>
  Number.isInteger(v) && /** @type {number} */ (v) >= 0 && /** @type {number} */ (v) <= PRICE_MAX;

/** @param {unknown} v */
export const isValidCap = (v) =>
  Number.isInteger(v) &&
  /** @type {number} */ (v) >= 0 &&
  /** @type {number} */ (v) <= HARD_CAP_CEILING_MICRO_USD;

/**
 * @param {any} row a row of ai_config
 * @returns {AiConfig}
 */
export function parseAiConfigRow(row) {
  if (!row || typeof row !== "object") throw invalid();
  const { price_photo_fill, price_suggest, price_outfit_render, monthly_cap_micro_usd } = row;
  if (
    !isValidPrice(price_photo_fill) ||
    !isValidPrice(price_suggest) ||
    !isValidPrice(price_outfit_render) ||
    !isValidCap(monthly_cap_micro_usd) ||
    typeof row.tryon_enabled !== "boolean"
  ) {
    throw invalid();
  }
  return Object.freeze({
    prices: Object.freeze({
      photo_fill: price_photo_fill,
      suggest: price_suggest,
      outfit_render: price_outfit_render,
    }),
    capMicroUsd: monthly_cap_micro_usd,
    tryOnEnabled: row.tryon_enabled,
    updatedAt: row.updated_at,
  });
}
