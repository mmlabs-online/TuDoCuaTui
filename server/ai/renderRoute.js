// @ts-check
// POST /api/ai/render: one outfit (own item ids) + a character -> a try-on render (F-711.4, D59). Body
// {itemIds, characterId, redraw?}; the Idempotency-Key header is required. Nothing from the client names a photo,
// a Drive file or a render: the garments are the items' primary photos, resolved from the DB under the caller's RLS.
// Order: cache lookup (newest ready render of the same photo set and character, free) -> render slot and rate limit
// -> pending claim on (user, cache key) -> runPaidCall (credit reserve, spend reserve, one provider call, commit) ->
// Drive write -> row ready. Any failure after the claim abandons it; the runner refunds the credits and keeps the
// spend estimate in the meter. A redraw (explicit tap) is charged and the old render stays until the new one is
// ready. credit_ops keeps only {renderId}. Logs carry fixed fields only: never a key, photo id, Drive id or
// Idempotency-Key.
import { dbLogFields, mapDbError } from "../errors.js";
import { readJson, sendError, sendJson } from "../http.js";
import { rejectUnread } from "../photos.js";
import { readCharacterFile } from "./characterStore.js";
import {
  checkRenderInputs,
  GARMENT_MAX_BYTES,
  openAiRenderCall,
  RENDER_STYLE_VERSION,
} from "./openai.js";
import { parseOpKey, runPaidCall } from "./paidCall.js";
import { readBytesCapped } from "./readCapped.js";
import { deleteRenderFiles, RENDER_MAX_BYTES, storeRenderFile } from "./renderFiles.js";
import {
  GARMENT_READ_DEADLINE_MS,
  isStaleRender,
  parseRenderBody,
  planGarments,
  redrawClaimKey,
  renderCacheKey,
  renderRequestHash,
} from "./renderPlan.js";
import {
  abandonRender,
  claimRender,
  completeRender,
  deleteSupersededRenders,
  findLatestRender,
  loadRenderSources,
} from "./renders.js";
import { KIND_TARGET } from "./shared.js";

const BODY_LIMIT = 1024;

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{
 *   ai: import("./routes.js").AiContext | null, pool: import("../items.js").Pool | null,
 *   drive: ReturnType<typeof import("../drive.js").createDriveClient> | null,
 *   folders: ReturnType<typeof import("../driveFolders.js").createFolderResolver> | null,
 *   userId: import("../user.js").UserId, id: string, log: (entry: Record<string, unknown>) => void,
 * }} ctx
 */
export async function handleRender(req, res, { ai, pool, drive, folders, userId, id, log }) {
  const started = Date.now();
  const info = {
    cache: /** @type {"hit" | "stale" | "miss" | "none"} */ ("none"),
    garments: 0,
    notShown: 0,
    redraw: false,
    /** @type {import("./openai.js").RenderUsage | null} */
    usage: null,
  };
  /** @param {string} code */
  const done = (code) =>
    log({
      event: "ai_render",
      id,
      code,
      ms: Date.now() - started,
      cache: info.cache,
      garments: info.garments,
      notShown: info.notShown,
      redraw: info.redraw,
      ...(info.usage ? { usage: info.usage } : {}),
    });
  /** @param {number} status @param {string} code @param {Record<string, string>} [headers] */
  const reject = (status, code, headers) => {
    done(code);
    return rejectUnread(req, res, status, code, headers);
  };
  /** @param {number} status @param {string} code @param {Record<string, string>} [headers] */
  const fail = (status, code, headers) => {
    done(code);
    if (!res.destroyed) sendError(res, status, code, {}, headers);
  };
  /** @param {unknown} body */
  const ok = (body) => {
    done("ok");
    if (!res.destroyed) sendJson(res, 200, body);
  };

  if (!ai) return reject(503, "server_misconfigured");
  const key = parseOpKey(req.headers);
  if (!key.ok) return reject(400, "bad_request");
  const body = await readJson(req, { limit: BODY_LIMIT, timeouts: ai.bodyTimeouts });
  if (!body.ok) {
    if (body.status === 413) return reject(413, body.code);
    return fail(body.status, body.code);
  }
  const parsed = parseRenderBody(body.value);
  if (!parsed) return fail(400, "bad_request");
  if (!pool) return fail(503, "db_unavailable");
  const { itemIds, characterId, redraw } = parsed;
  info.redraw = redraw;

  /** @type {(() => void) | null} */
  let release = null;
  /** @type {string | null} */
  let claimedId = null;
  try {
    const { rows, character } = await loadRenderSources(pool, userId, itemIds, characterId);
    if (rows.length < itemIds.length) return fail(404, "not_found");
    if (!character) return fail(409, "not_configured");
    const plan = planGarments(rows);
    if (!plan) return fail(400, "bad_request");
    const { garments, notShown } = plan;
    info.garments = garments.length;
    info.notShown = notShown.length;
    // No garment photo left: nothing is sent, nothing is claimed or charged.
    if (garments.length === 0) {
      return ok({ renderId: null, cached: false, stale: false, notShown });
    }

    const model = KIND_TARGET.outfit_render.model;
    const current = {
      characterRef: character.cacheRef,
      styleVersion: RENDER_STYLE_VERSION,
      model,
    };
    const photoIds = garments.map((g) => g.photoId);
    const baseKey = renderCacheKey({ photoIds, ...current });
    /** @param {{ id: string, character_ref_id: string, style_version: number, model: string }} row */
    const hit = (row) => {
      const stale = isStaleRender(row, current);
      info.cache = stale ? "stale" : "hit";
      return ok({ renderId: row.id, cached: true, stale, notShown });
    };

    const latest = await findLatestRender(pool, userId, photoIds, characterId);
    // A normal tap is answered by any ready render of this outfit and character (free, no slot, no key).
    if (latest && !redraw) return hit(latest);

    if (!drive || !folders) return fail(503, "server_misconfigured");
    // Acquire before the paid work: a busy answer never consumes quota.
    release = ai.renderSlots.tryAcquire(userId);
    if (!release) return fail(503, "ai_busy", { "Retry-After": "5" });
    if (!ai.limiter.check(userId, "render")) return fail(429, "rate_limited");

    const claim = await claimRender(pool, userId, {
      cacheKey: latest && redraw ? redrawClaimKey(baseKey, latest.id) : baseKey,
      photoIds,
      characterRefId: character.cacheRef,
      styleVersion: RENDER_STYLE_VERSION,
      model,
    });
    if (claim.status === "ready") return hit(claim.row);
    // Another request holds the claim (or it just vanished): one call per key, never a retry here.
    if (claim.status === "busy" || !claim.row) return fail(503, "ai_busy", { "Retry-After": "5" });
    claimedId = claim.row.id;
    const renderId = claim.row.id;
    info.cache = "miss";

    let completed = false;
    await runPaidCall({
      ai,
      userId,
      opKey: key.opKey,
      kind: "outfit_render",
      res,
      log,
      id,
      unread: () => false,
      reject,
      fail,
      done,
      present: (result) => ({
        renderId: result?.renderId ?? null,
        cached: false,
        stale: false,
        notShown,
      }),
      getInput: async ({ replay }) => {
        const hash = renderRequestHash({ itemIds, characterId, redraw });
        // A replay compares the hash only: it reads nothing from Drive.
        if (replay) return { ok: true, hash, input: null };
        const stop = new AbortController();
        const signal = AbortSignal.any([
          AbortSignal.timeout(GARMENT_READ_DEADLINE_MS),
          stop.signal,
        ]);
        /** @param {string} fileId @param {number} cap */
        const read = async (fileId, cap) => {
          const m = await readCharacterFile(drive, fileId, { signal });
          const bytes = await readBytesCapped(m.body, cap);
          if (!bytes)
            throw Object.assign(new Error("too large"), { code: "render_input_too_large" });
          return bytes;
        };
        try {
          const [reference, ...files] = await Promise.all([
            read(character.driveFileId, RENDER_MAX_BYTES),
            ...garments.map((g) => read(g.driveFileId, GARMENT_MAX_BYTES)),
          ]);
          const input = {
            reference: { bytes: reference, mimeType: character.mimeType },
            garments: garments.map((g, i) => ({ bytes: files[i], slot: g.slot })),
          };
          if (!checkRenderInputs(input)) {
            log({ event: "render_input_failed", id, code: "render_input_rejected" });
            return { ok: false, status: 502, code: "provider_unavailable" };
          }
          return { ok: true, hash, input };
        } catch (err) {
          stop.abort();
          log({
            event: "render_input_failed",
            id,
            code: /** @type {{ code?: string }} */ (err)?.code ?? null,
          });
          return { ok: false, status: 502, code: "provider_unavailable" };
        }
      },
      // Never throws: whatever fails after the provider answered is a refund with the estimate kept (A4).
      call: async ({ key: apiKey, model: m, input }) => {
        try {
          const out = await openAiRenderCall({
            fetch: ai.fetch,
            key: apiKey,
            model: m,
            reference: input.reference,
            garments: input.garments,
          });
          if (!out.ok) return { ok: false, code: out.code };
          info.usage = out.usage;
          /** @type {string | null} */
          let fileId = null;
          try {
            const stored = await storeRenderFile({
              drive,
              // resolve() creates the folder by default, so it never answers null here.
              folders: /** @type {any} */ (folders),
              userId,
              renderId,
              bytes: out.bytes,
              mimeType: out.mimeType,
            });
            fileId = stored.driveFileId;
            const row = await completeRender(pool, userId, renderId, stored);
            if (!row) throw Object.assign(new Error("lease lost"), { code: "render_lease_lost" });
            completed = true;
            return { ok: true, result: { renderId } };
          } catch (err) {
            log({
              event: "render_store_failed",
              id,
              code: /** @type {{ code?: string }} */ (err)?.code ?? null,
            });
            if (fileId)
              await deleteRenderFiles(drive, [{ id: renderId, drive_file_id: fileId }], log);
            return { ok: false, code: "provider_unavailable" };
          }
        } catch {
          return { ok: false, code: "provider_unavailable" };
        }
      },
    });

    // The new render is ready: drop what it replaced, best effort (the old file goes after its row).
    if (completed) {
      try {
        const old = await deleteSupersededRenders(pool, userId, photoIds, characterId, renderId);
        await deleteRenderFiles(drive, old, log);
      } catch (err) {
        log({
          event: "render_cleanup_failed",
          id,
          code: /** @type {{ code?: string }} */ (err)?.code ?? null,
        });
      }
    }
  } catch (err) {
    const mapped = mapDbError(err);
    log({ event: "db_error", id, route: "/api/ai/render", ...dbLogFields(err) });
    done(mapped.code);
    const extra = mapped.code === "internal" ? { requestId: id } : {};
    if (!res.destroyed) sendError(res, mapped.status, mapped.code, extra);
  } finally {
    // A claim that never became a ready row is freed on every exit (replay, refusal, failure, throw).
    if (claimedId) {
      try {
        await abandonRender(pool, userId, claimedId);
      } catch (err) {
        log({
          event: "render_abandon_failed",
          id,
          code: /** @type {{ code?: string }} */ (err)?.code ?? null,
        });
      }
    }
    release?.();
  }
}
