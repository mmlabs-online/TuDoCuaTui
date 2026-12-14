// @ts-check
// Try-on render rows (F-711.1, D59(4)): one per user and cache key, owner-only under RLS (D32). No Drive calls
// here (see renderFiles.js) and nothing logs cache keys, photo ids or Drive ids.
// Order used by renderRoute.js (F-711.4): loadRenderSources -> findLatestRender (a hit ends here) -> claimRender ->
// credit reserve -> provider -> storeRenderFile -> completeRender (on null or a throw, deleteRenderFiles). Every exit
// without a ready row ends in abandonRender; a redraw then deletes the superseded renders.
// Lock order (F-711.5): item_photos before tryon_renders. completeRender key-shares its photo rows, then updates the
// render; every cascade (items -> item_photos delete -> deleteRendersForPhotosOn) deletes the photos first, then renders.
import { withUser } from "../db.js";
import { isUuid } from "../validate.js";
import { getCharacterRef } from "./characterStore.js";
import { SUGGEST_CATEGORIES } from "./outfitSuggest.js";
import { RENDER_MAX_BYTES, RENDER_MIME_TYPES, RenderFileError } from "./renderFiles.js";

/** A pending claim blocks its key this long (a live request takes seconds; a crashed one frees the key after). */
export const RENDER_LEASE_MS = 5 * 60_000;
/** Mirrors the photo_ids check in db/migrations/20261214140000_tryon_renders_five_photos.sql. */
export const RENDER_MAX_PHOTOS = 5;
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
    m.photoIds.length <= RENDER_MAX_PHOTOS &&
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
 * pending -> ready. Null when the row is gone, not pending or not the caller's, or when a photo of its key was
 * deleted: the caller then deletes its file. Lock order: item_photos (FOR KEY SHARE) before tryon_renders, the same
 * as the cascades, so a concurrent photo delete either commits first (fewer rows here) or waits for this transaction
 * and its render delete then sees the ready row.
 * @param {import("../items.js").Pool} pool @param {string} userId @param {string} renderId
 * @param {{ driveFileId: string, bytes: number, mimeType: string }} f
 */
export async function completeRender(pool, userId, renderId, { driveFileId, bytes, mimeType }) {
  if (!Number.isInteger(bytes) || bytes < 1) throw new RenderFileError("render_bad_type");
  if (bytes > RENDER_MAX_BYTES) throw new RenderFileError("render_too_large");
  if (!RENDER_MIME_TYPES.includes(mimeType)) throw new RenderFileError("render_bad_type");
  return withUser(pool, /** @type {any} */ (userId), async (c) => {
    // Takes no lock on tryon_renders.
    const cur = await c.query(
      "select photo_ids from tryon_renders where id = $1 and user_id = $2 and state = 'pending'",
      [renderId, userId],
    );
    if (!cur.rows[0]) return null;
    /** @type {string[]} */
    const photoIds = cur.rows[0].photo_ids;
    const live = await c.query(
      "select id from item_photos where user_id = $1 and id = any($2::uuid[]) for key share",
      [userId, photoIds],
    );
    if ((live.rowCount ?? 0) < photoIds.length) return null;
    const r = await c.query(
      `update tryon_renders
         set state = 'ready', drive_file_id = $3, mime_type = $4, bytes = $5,
             ready_at = now(), updated_at = now(), claim_expires_at = null
       where id = $1 and user_id = $2 and state = 'pending'
       returning *`,
      [renderId, userId, driveFileId, mimeType, bytes],
    );
    return r.rows[0] ?? null;
  });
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

/**
 * The ready render's Drive file and stored type for the owner, or null (missing, pending, another user's).
 * @param {import("../items.js").Pool} pool @param {string} userId @param {string} renderId
 * @returns {Promise<{ drive_file_id: string, mime_type: string } | null>}
 */
export async function getReadyRenderFile(pool, userId, renderId) {
  const r = await withUser(
    pool,
    /** @type {any} */ (userId),
    (c) =>
      c.query(
        "select drive_file_id, mime_type from tryon_renders where id = $1 and user_id = $2 and state = 'ready'",
        [renderId, userId],
      ),
    { readOnly: true },
  );
  return r.rows[0] ?? null;
}

/**
 * In the caller's transaction, AFTER the item_photos rows are deleted (lock order: item_photos before tryon_renders):
 * deletes the user's renders, pending included, whose key contains any of these photo ids. The caller deletes the
 * Drive files with deleteRenderFiles after commit.
 * @param {any} client @param {string} userId @param {string[]} photoIds
 * @returns {Promise<{ id: string, drive_file_id: string | null }[]>}
 */
export async function deleteRendersForPhotosOn(client, userId, photoIds) {
  if (photoIds.length === 0) return [];
  const r = await client.query(
    "delete from tryon_renders where user_id = $1 and photo_ids && $2::uuid[] returning id, drive_file_id",
    [userId, photoIds],
  );
  return r.rows;
}

/**
 * In the caller's transaction: deletes every render of the user (account deletion, F-104, calls this and then
 * deleteRenderFiles after commit).
 * @param {any} client @param {string} userId
 * @returns {Promise<{ id: string, drive_file_id: string | null }[]>}
 */
export async function deleteAllRendersOn(client, userId) {
  const r = await client.query(
    "delete from tryon_renders where user_id = $1 returning id, drive_file_id",
    [userId],
  );
  return r.rows;
}

/**
 * The items of a render request and the character, in one read-only transaction. Only the caller's own active
 * outfit-category items come back, each with its primary photo (null when it has none). The Drive ids stay on the
 * server.
 * @param {import("../items.js").Pool} pool @param {string} userId @param {string[]} itemIds @param {string} characterId
 */
export async function loadRenderSources(pool, userId, itemIds, characterId) {
  return withUser(
    pool,
    /** @type {any} */ (userId),
    async (c) => {
      const r = await c.query(
        `select i.id as item_id, i.category, p.id as photo_id, p.drive_file_id
           from items i
           left join item_photos p on p.item_id = i.id and p.user_id = $1 and p.is_primary
          where i.user_id = $1 and i.id = any($2::uuid[]) and i.status = 'active' and i.category = any($3)`,
        [userId, itemIds, SUGGEST_CATEGORIES],
      );
      /** @type {Map<string, { itemId: string, category: string, photoId: string | null, driveFileId: string | null }>} */
      const byId = new Map(
        r.rows.map((/** @type {any} */ x) => [
          x.item_id,
          {
            itemId: x.item_id,
            category: x.category,
            photoId: x.photo_id ?? null,
            driveFileId: x.drive_file_id ?? null,
          },
        ]),
      );
      return {
        rows: itemIds.flatMap((id) => {
          const row = byId.get(id);
          return row ? [row] : [];
        }),
        character: await getCharacterRef(c, characterId),
      };
    },
    { readOnly: true },
  );
}

/**
 * The newest ready render of exactly this photo set and character at any version, style or model (OQ-22: old
 * renders stay until a redraw tap). Never returns the Drive id.
 * @param {import("../items.js").Pool} pool @param {string} userId @param {string[]} photoIds @param {string} slug
 */
export async function findLatestRender(pool, userId, photoIds, slug) {
  const r = await withUser(
    pool,
    /** @type {any} */ (userId),
    (c) =>
      c.query(
        `select id, character_ref_id, style_version, model from tryon_renders
          where user_id = $1 and state = 'ready' and photo_ids @> $2::uuid[] and photo_ids <@ $2::uuid[]
            and character_ref_id ~ ('^' || $3 || '-v[0-9]+$')
          order by ready_at desc limit 1`,
        [userId, photoIds, slug],
      ),
    { readOnly: true },
  );
  return r.rows[0] ?? null;
}

/**
 * Deletes the ready renders of the same photo set and character that a redraw replaced; the Drive files go through
 * deleteRenderFiles with the returned ids, which come only from these RLS-scoped rows.
 * @param {import("../items.js").Pool} pool @param {string} userId @param {string[]} photoIds @param {string} slug @param {string} keepId
 * @returns {Promise<{ id: string, drive_file_id: string | null }[]>}
 */
export async function deleteSupersededRenders(pool, userId, photoIds, slug, keepId) {
  const r = await withUser(pool, /** @type {any} */ (userId), (c) =>
    c.query(
      `delete from tryon_renders
        where user_id = $1 and state = 'ready' and id <> $4 and photo_ids @> $2::uuid[] and photo_ids <@ $2::uuid[]
          and character_ref_id ~ ('^' || $3 || '-v[0-9]+$')
        returning id, drive_file_id`,
      [userId, photoIds, slug, keepId],
    ),
  );
  return r.rows;
}
