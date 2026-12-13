// @ts-check
// Pure helpers for the credit ledger (D53). No I/O.
import { vnToday } from "../validate.js";

/** D53 default prices and the DB kind list. The charged price comes from the AI config (F-1201.1, aiConfig.js). */
export const CREDIT_PRICES = Object.freeze({
  photo_fill: 1,
  suggest: 3, // D62(5): 3 credits
  sticker: 10,
  outfit_render: 13,
});

/** How long a reserved op counts before it is treated as abandoned. */
export const RESERVATION_TTL_MS = 10 * 60_000;

/** The user actions with a configurable price (the sticker is retired, D59). */
export const PRICED_KINDS = Object.freeze(["photo_fill", "suggest", "outfit_render"]);

/**
 * The configured price of a user action; null for a kind that has none (the sticker, unknown).
 * @param {unknown} kind @param {Readonly<Record<string, number>>} prices
 * @returns {number | null}
 */
export function creditPrice(kind, prices) {
  return typeof kind === "string" && PRICED_KINDS.includes(kind) && Object.hasOwn(prices, kind)
    ? prices[kind]
    : null;
}

/** Credit month 'YYYY-MM' in Asia/Ho_Chi_Minh (UTC+7, no DST). @param {number} nowMs */
export const vnMonth = (nowMs) => vnToday(nowMs).slice(0, 7);

/**
 * Monthly credits are spent first, the rest comes from the lasting pool (welcome + manual).
 * @param {number} price @param {number} monthlyAvail @param {number} lastingAvail
 * @returns {{ monthlyPart: number, lastingPart: number } | null} null when the balance is too small
 */
export function splitSpend(price, monthlyAvail, lastingAvail) {
  const monthly = Number.isFinite(monthlyAvail) ? Math.max(monthlyAvail, 0) : 0;
  const lasting = Number.isFinite(lastingAvail) ? Math.max(lastingAvail, 0) : 0;
  const monthlyPart = Math.min(price, monthly);
  const lastingPart = price - monthlyPart;
  return lastingPart > lasting ? null : { monthlyPart, lastingPart };
}

/**
 * Mirrors the SQL rule: committed, or reserved and not yet expired.
 * @param {{ state: string, expiresAt: number }} op @param {number} nowMs
 */
export const isLive = (op, nowMs) =>
  op.state === "committed" || (op.state === "reserved" && op.expiresAt > nowMs);

/** @param {unknown} s */
export const isValidOpKey = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(s);
