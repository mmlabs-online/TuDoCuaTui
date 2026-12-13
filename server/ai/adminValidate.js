// @ts-check
// Pure body and param parsers for the credit admin routes (F-706.5) and the AI config admin route (F-1201.4).
// Strict: exact keys, integers only.
import { toUserId } from "../user.js";
import { isValidCap, isValidPrice } from "./aiConfigRules.js";

const MAX_AMOUNT = 100000;
const KEY_RE = /^[A-Za-z0-9_-]{1,128}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** @typedef {{ ok: false, field: string, reason: string }} Bad */

/** @param {unknown} v @param {string[]} keys @returns {Record<string, unknown> | null} */
function exactObject(v, keys) {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const own = Object.keys(v);
  if (own.length !== keys.length || !keys.every((k) => Object.hasOwn(v, k))) return null;
  return /** @type {Record<string, unknown>} */ (v);
}

/** @param {unknown} n @returns {n is number} */
const isAmount = (n) =>
  Number.isInteger(n) && /** @type {number} */ (n) >= 1 && /** @type {number} */ (n) <= MAX_AMOUNT;

/** @param {unknown} body @returns {{ ok: true, value: { welcomeAmount: number, monthlyAmount: number } } | Bad} */
export function parseSettingsBody(body) {
  const b = exactObject(body, ["welcomeAmount", "monthlyAmount"]);
  if (!b) return { ok: false, field: "body", reason: "shape" };
  const { welcomeAmount, monthlyAmount } = b;
  if (!isAmount(welcomeAmount))
    return { ok: false, field: "welcomeAmount", reason: "amountInvalid" };
  if (!isAmount(monthlyAmount))
    return { ok: false, field: "monthlyAmount", reason: "amountInvalid" };
  return { ok: true, value: { welcomeAmount, monthlyAmount } };
}

/** @param {unknown} body @returns {{ ok: true, value: { amount: number, requestKey: string } } | Bad} */
export function parseManualGrantBody(body) {
  const b = exactObject(body, ["amount", "requestKey"]);
  if (!b) return { ok: false, field: "body", reason: "shape" };
  const { amount, requestKey } = b;
  if (!isAmount(amount)) return { ok: false, field: "amount", reason: "amountInvalid" };
  if (typeof requestKey !== "string" || !KEY_RE.test(requestKey)) {
    return { ok: false, field: "requestKey", reason: "keyInvalid" };
  }
  return { ok: true, value: { amount, requestKey } };
}

/** Canonical lowercase non-nil UUID only (the path is never decoded). @param {string | undefined} raw */
export function parseUserIdParam(raw) {
  if (typeof raw !== "string" || !UUID_RE.test(raw)) return null;
  return toUserId(raw) === raw ? raw : null;
}

/**
 * Query string of GET /api/admin/audit (F-1202): only `before` (decimal id) and `limit` (1..50, default 20), each at most once.
 * @param {string} query
 * @returns {{ ok: true, value: { before: string | null, limit: number } } | Bad}
 */
export function parseAuditQuery(query) {
  const sp = new URLSearchParams(query);
  for (const k of new Set(sp.keys())) {
    if (k !== "before" && k !== "limit") return { ok: false, field: k, reason: "unknown" };
    if (sp.getAll(k).length > 1) return { ok: false, field: k, reason: "duplicate" };
  }
  const before = sp.get("before");
  if (before !== null && !/^[1-9][0-9]{0,17}$/.test(before)) {
    return { ok: false, field: "before", reason: "invalid" };
  }
  const rawLimit = sp.get("limit");
  if (rawLimit !== null && !/^[1-9][0-9]?$/.test(rawLimit)) {
    return { ok: false, field: "limit", reason: "invalid" };
  }
  const limit = rawLimit === null ? 20 : Number(rawLimit);
  if (limit > 50) return { ok: false, field: "limit", reason: "invalid" };
  return { ok: true, value: { before, limit } };
}

const PRICE_FIELDS = /** @type {const} */ (["photo_fill", "suggest", "outfit_render"]);

/**
 * @param {unknown} body
 * @returns {{ ok: true, value: { prices: { photo_fill: number, suggest: number, outfit_render: number }, capMicroUsd: number, tryOnEnabled: boolean } } | Bad}
 */
export function parseAiConfigBody(body) {
  const b = exactObject(body, ["prices", "capMicroUsd", "tryOnEnabled"]);
  const p = b && exactObject(b.prices, [...PRICE_FIELDS]);
  if (!b || !p) return { ok: false, field: "body", reason: "shape" };
  for (const k of PRICE_FIELDS) {
    if (!isValidPrice(p[k])) return { ok: false, field: `prices.${k}`, reason: "priceInvalid" };
  }
  const { capMicroUsd, tryOnEnabled } = b;
  if (!isValidCap(capMicroUsd)) return { ok: false, field: "capMicroUsd", reason: "capInvalid" };
  if (typeof tryOnEnabled !== "boolean")
    return { ok: false, field: "tryOnEnabled", reason: "flagInvalid" };
  return {
    ok: true,
    value: {
      prices: {
        photo_fill: /** @type {number} */ (p.photo_fill),
        suggest: /** @type {number} */ (p.suggest),
        outfit_render: /** @type {number} */ (p.outfit_render),
      },
      capMicroUsd: /** @type {number} */ (capMicroUsd),
      tryOnEnabled,
    },
  };
}
