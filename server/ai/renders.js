// @ts-check
// Try-on render rows (F-711.1, D59(4)): one per user and cache key, owner-only under RLS (D32). No Drive calls
// here (see renderFiles.js) and nothing logs cache keys, photo ids or Drive ids.
// Intended F-711.4 order (not implemented here): findRender -> credit reserve -> claimRender -> provider ->
// storeRenderFile -> completeRender (on null or a throw, deleteRenderFiles). On provider failure: abandonRender
// plus a refund.
import { withUser } from "../db.js";
import { isUuid } from "../validate.js";
import { RENDER_MAX_BYTES, RENDER_MIME_TYPES, RenderFileError } from "./renderFiles.js";

/** A pending claim blocks its key this long (a live request takes seconds; a crashed one frees the key after). */
export const RENDER_LEASE_MS = 5 * 60_000;
/** Mirrors the bytes check in db/migrations/20261212120000_tryon_renders.sql. */
export const RENDER_DB_MAX_BYTES = 1048576;

/**
 * @typedef {{ cacheKey: string, photoIds: string[], characterRefId: string, styleVersion: number, model: string }} RenderMeta
 */

/** Mirrors the DB checks, plus distinct photo ids. @param {RenderMeta} m */
export function checkRenderMeta(m) {
  const ok =
    typeof m.cacheKey === "string" &&
    /^[0-9a-f]{64}$/.test(m.cacheKey) &&
    Array.isArray(m.photoIds) &&
    m.photoIds.length >= 1 &&
    m.photoIds.length <= 4 &&
    m.photoIds.every(isUuid) &&
    new Set(m.photoIds).size === m.photoIds.length &&
    typeof m.characterRefId === "string" &&
    /^[a-z0-9_-]{1,64}$/.test(m.characterRefId) &&
    Number.isInteger(m.styleVersion) &&
    m.styleVersion >= 1 &&
    m.styleVersion <= 1000000 &&
    typeof m.model === "string" &&
    /^[a-z0-9._-]{1,64}$/.test(m.model);
  if (!ok) throw new RenderFileError("render_bad_input");
}

/** The ready row for a key, or null (a pending row is not a hit). @param {import("../items.js").Pool} pool @param {string} userId @param {string} cacheKey */
export async function findRender(pool, userId, cacheKey) {
  const r = await withUser(
    pool,
    /** @type {any} */ (userId),
    (c) =>
      c.query(
        "select * from tryon_renders where user_id = $1 and cache_key = $2 and state = 'ready'",
        [userId, cacheKey],
      ),
    { readOnly: true },
  );
  return r.rows[0] ?? null;
}

/**
 * Single-flight claim: the unique (user_id, cache_key) is the guard across processes (D59(6)). An expired
 * pending row is deleted and re-inserted, so the new id fences a late completeRender from the stale holder.
 * @param {import("../items.js").Pool} pool @param {string} userId @param {RenderMeta} meta
 * @param {{ leaseMs?: number }} [opts]
 * @returns {Promise<{ status: "claimed" | "ready" | "busy", row: any }>}
 */
export async function claimRender(pool, userId, meta, { leaseMs = RENDER_LEASE_MS } = {}) {
  checkRenderMeta(meta);
  return withUser(pool, /** @type {any} */ (userId), async (c) => {
    await c.query(
      "delete from tryon_renders where user_id = $1 and cache_key = $2 and state = 'pending' and claim_expires_at < now()",
      [userId, meta.cacheKey],
    );
    const ins = await c.query(
      `insert into tryon_renders (user_id, cache_key, state, photo_ids, character_ref_id, style_version, model, claim_expires_at)
       values ($1, $2, 'pending', $3::uuid[], $4, $5, $6, now() + $7 * interval '1 millisecond')
       on conflict (user_id, cache_key) do nothing
       returning *`,
      [
        userId,
        meta.cacheKey,
        meta.photoIds,
        meta.characterRefId,
        meta.styleVersion,
        meta.model,
        leaseMs,
      ],
    );
    if (ins.rows[0]) return { status: /** @type {const} */ ("claimed"), row: ins.rows[0] };
    const cur = await c.query("select * from tryon_renders where user_id = $1 and cache_key = $2", [
      userId,
      meta.cacheKey,
    ]);
    const row = cur.rows[0] ?? null;
    return {
      status:
        row?.state === "ready" ? /** @type {const} */ ("ready") : /** @type {const} */ ("busy"),
      row,
    };
  });
}

/**
 * pending -> ready. Null when the row is gone, not pending or not the caller's: the caller then deletes its file.
 * @param {import("../items.js").Pool} pool @param {string} userId @param {string} renderId
 * @param {{ driveFileId: string, bytes: number, mimeType: string }} f
 */
export async function completeRender(pool, userId, renderId, { driveFileId, bytes, mimeType }) {
  if (!Number.isInteger(bytes) || bytes < 1) throw new RenderFileError("render_bad_type");
  if (bytes > RENDER_MAX_BYTES) throw new RenderFileError("render_too_large");
  if (!RENDER_MIME_TYPES.includes(mimeType)) throw new RenderFileError("render_bad_type");
  const r = await withUser(pool, /** @type {any} */ (userId), (c) =>
    c.query(
      `update tryon_renders
         set state = 'ready', drive_file_id = $3, mime_type = $4, bytes = $5,
             ready_at = now(), updated_at = now(), claim_expires_at = null
       where id = $1 and user_id = $2 and state = 'pending'
       returning *`,
      [renderId, userId, driveFileId, mimeType, bytes],
    ),
  );
  return r.rows[0] ?? null;
}

/** Deletes a pending row only. @param {import("../items.js").Pool} pool @param {string} userId @param {string} renderId */
export async function abandonRender(pool, userId, renderId) {
  const r = await withUser(pool, /** @type {any} */ (userId), (c) =>
    c.query("delete from tryon_renders where id = $1 and user_id = $2 and state = 'pending'", [
      renderId,
      userId,
    ]),
  );
  return (r.rowCount ?? 0) > 0;
}

/** Seam for F-711.5. @param {import("../items.js").Pool} pool @param {string} userId @param {string} photoId */
export async function listRendersByPhoto(pool, userId, photoId) {
  const r = await withUser(
    pool,
    /** @type {any} */ (userId),
    (c) =>
      c.query(
        "select id, drive_file_id from tryon_renders where user_id = $1 and photo_ids @> array[$2::uuid]",
        [userId, photoId],
      ),
    { readOnly: true },
  );
  return r.rows;
}

/** Seam for F-711.5. @param {import("../items.js").Pool} pool @param {string} userId @param {string} renderId */
export async function deleteRender(pool, userId, renderId) {
  const r = await withUser(pool, /** @type {any} */ (userId), (c) =>
    c.query(
      "delete from tryon_renders where id = $1 and user_id = $2 returning id, drive_file_id",
      [renderId, userId],
    ),
  );
  return r.rows[0] ?? null;
}
