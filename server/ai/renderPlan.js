// @ts-check
// Pure parts of the render route (F-711.4, D59): the request body, which garments are sent, the cache key and the
// stale flag. No I/O. The user is never part of a key: the scope comes from the unique (user_id, cache_key) index
// and RLS. The GET lookup (F-711.5.1) reuses the body parser and the cost rule here.
import { createHash } from "node:crypto";
import { isUuid } from "../validate.js";
import { isCharacterId } from "./characters.js";
import { arrange } from "./outfitSuggest.js";
import { hashJson } from "./paidCall.js";

/** One deadline for the character reference and every garment read from Drive (they run together). */
export const GARMENT_READ_DEADLINE_MS = 30_000;
/** Budget for the Drive write and the row update after the provider answered. */
export const RENDER_STORE_BUDGET_MS = 60_000;

const BODY_KEYS = ["itemIds", "characterId", "redraw"];
const MAX_ITEMS = 5;

/**
 * Body is {itemIds: 1..5 uuids, characterId} plus an optional boolean redraw; any other key is bad.
 * @param {unknown} v
 * @returns {{ itemIds: string[], characterId: string, redraw: boolean } | null}
 */
export function parseRenderBody(v) {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = /** @type {Record<string, unknown>} */ (v);
  const keys = Object.keys(o);
  if (!keys.every((k) => BODY_KEYS.includes(k))) return null;
  if (!Object.hasOwn(o, "itemIds") || !Object.hasOwn(o, "characterId")) return null;
  const ids = o.itemIds;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_ITEMS) return null;
  if (!ids.every((x) => isUuid(x))) return null;
  if (!isCharacterId(o.characterId)) return null;
  if (Object.hasOwn(o, "redraw") && typeof o.redraw !== "boolean") return null;
  return {
    itemIds: [...new Set(ids.map((x) => /** @type {string} */ (x).toLowerCase()))],
    characterId: /** @type {string} */ (o.characterId),
    redraw: o.redraw === true,
  };
}

const QUERY_KEYS = ["items", "character"];

/**
 * Query of the GET lookup: exactly `items=<uuid,...>&character=<slug>`, each key once. Delegates to parseRenderBody so
 * the id, count, dedupe and character rules are the same code; redraw is not part of the query.
 * @param {string} query
 * @returns {{ itemIds: string[], characterId: string, redraw: boolean } | null}
 */
export function parseRenderQuery(query) {
  const params = new URLSearchParams(query);
  const keys = [...params.keys()];
  if (
    keys.length !== QUERY_KEYS.length ||
    !QUERY_KEYS.every((k) => params.getAll(k).length === 1)
  ) {
    return null;
  }
  return parseRenderBody({
    itemIds: /** @type {string} */ (params.get("items")).split(","),
    characterId: params.get("character"),
  });
}

/**
 * Whether a tap needs a new draw: false when no garment is left or a ready render answers a normal tap.
 * Separate from the price, so a render priced 0 still draws (F-1201.1).
 * @param {{ garments: unknown[], latest: unknown }} r
 * @param {{ redraw: boolean }} opts
 */
export const needsDraw = ({ garments, latest }, { redraw }) =>
  garments.length > 0 && (!latest || redraw);

/**
 * What a tap costs: nothing when no draw is needed, else the configured render price.
 * The one rule behind both POST's free answer and the GET lookup.
 * @param {{ garments: unknown[], latest: unknown }} r
 * @param {{ redraw: boolean }} opts
 * @param {number} price
 */
export const renderCost = (r, opts, price) => (needsDraw(r, opts) ? price : 0);

/** @type {Readonly<Record<string, "main" | "outer" | "shoes">>} */
const SLOT_OF = Object.freeze({
  top: "main",
  bottom: "main",
  dress: "main",
  set: "main",
  ao_dai: "main",
  outer: "outer",
  shoes: "shoes",
});

/**
 * Which garments of an outfit are sent. `rows` are the loaded items in request order; the outfit shape is checked
 * again here (the same rule as the suggestions), which also caps the garments at 4. Accessories and items with no
 * primary photo are not shown. Null when the items do not form a valid outfit.
 * @param {{ itemId: string, category: string, photoId: string | null, driveFileId: string | null }[]} rows
 * @returns {{ garments: { itemId: string, photoId: string, driveFileId: string, slot: "main" | "outer" | "shoes" }[], notShown: string[] } | null}
 */
export function planGarments(rows) {
  const category = new Map(rows.map((r) => [r.itemId, r.category]));
  const ordered = arrange(
    rows.map((r) => r.itemId),
    category,
  );
  if (!ordered) return null;
  const byId = new Map(rows.map((r) => [r.itemId, r]));
  /** @type {{ itemId: string, photoId: string, driveFileId: string, slot: "main" | "outer" | "shoes" }[]} */
  const garments = [];
  for (const itemId of ordered) {
    const r = /** @type {NonNullable<ReturnType<typeof byId.get>>} */ (byId.get(itemId));
    const slot = SLOT_OF[r.category];
    if (!slot || !r.photoId || !r.driveFileId) continue;
    garments.push({ itemId, photoId: r.photoId, driveFileId: r.driveFileId, slot });
  }
  const shown = new Set(garments.map((g) => g.itemId));
  return { garments, notShown: rows.map((r) => r.itemId).filter((id) => !shown.has(id)) };
}

/**
 * D59(4): sorted garment photo ids + character reference ("nu-v3") + style version + model.
 * @param {{ photoIds: string[], characterRef: string, styleVersion: number, model: string }} p
 */
export const renderCacheKey = ({ photoIds, characterRef, styleVersion, model }) =>
  hashJson({
    v: 1,
    photos: [...photoIds].sort(),
    character: characterRef,
    style: styleVersion,
    model,
  });

/**
 * The claim key of an explicit redraw: derived from the render being replaced, so two concurrent redraws of it make
 * one call (A1).
 * @param {string} baseKey @param {string} latestRowId
 */
export const redrawClaimKey = (baseKey, latestRowId) =>
  createHash("sha256").update(`${baseKey}:after:${latestRowId}`).digest("hex");

/** What an idempotent replay is compared against. @param {{ itemIds: string[], characterId: string, redraw: boolean }} p */
export const renderRequestHash = ({ itemIds, characterId, redraw }) =>
  hashJson({ itemIds: [...itemIds].sort(), characterId, redraw });

/**
 * A served render is stale when the character, the style or the model has changed since it was drawn (OQ-22).
 * @param {{ character_ref_id: string, style_version: number, model: string }} row
 * @param {{ characterRef: string, styleVersion: number, model: string }} current
 */
export const isStaleRender = (row, current) =>
  row.character_ref_id !== current.characterRef ||
  row.style_version !== current.styleVersion ||
  row.model !== current.model;
