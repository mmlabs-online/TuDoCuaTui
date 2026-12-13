// @ts-check
// GET /api/ai/render?items=<uuid,...>&character=<slug>: what a normal tap on this outfit costs, before the tap
// (F-711.5.1, D59). Read-only: no render slot, rate limit, credit, spend, Drive or provider call. resolveRender is the one
// resolution step shared with POST (renderRoute.js), so the shown cost matches the server by construction.
import { dbLogFields, mapDbError } from "../errors.js";
import { sendError, sendJson } from "../http.js";
import { RENDER_STYLE_VERSION } from "./openai.js";
import {
  isStaleRender,
  parseRenderQuery,
  planGarments,
  renderCacheKey,
  needsDraw,
} from "./renderPlan.js";
import { findLatestRender, loadRenderSources } from "./renders.js";
import { KIND_TARGET } from "./shared.js";

/**
 * Items, character and the newest ready render of this outfit, under the caller's RLS (read-only).
 * @param {import("../items.js").Pool} pool @param {string} userId @param {string[]} itemIds @param {string} characterId
 */
export async function resolveRender(pool, userId, itemIds, characterId) {
  const { rows, character } = await loadRenderSources(pool, userId, itemIds, characterId);
  if (rows.length < itemIds.length) return { status: /** @type {const} */ ("not_found") };
  if (!character) return { status: /** @type {const} */ ("not_configured") };
  const plan = planGarments(rows);
  if (!plan) return { status: /** @type {const} */ ("bad_outfit") };
  const { garments, notShown } = plan;
  const current = {
    characterRef: character.cacheRef,
    styleVersion: RENDER_STYLE_VERSION,
    model: KIND_TARGET.outfit_render.model,
  };
  const photoIds = garments.map((g) => g.photoId);
  // No garment photo left: nothing to look up, claim or charge.
  if (garments.length === 0) {
    return {
      status: /** @type {const} */ ("ok"),
      character,
      garments,
      notShown,
      photoIds,
      current,
      baseKey: null,
      latest: null,
    };
  }
  const baseKey = renderCacheKey({ photoIds, ...current });
  const latest = await findLatestRender(pool, userId, photoIds, characterId);
  return {
    status: /** @type {const} */ ("ok"),
    character,
    garments,
    notShown,
    photoIds,
    current,
    baseKey,
    latest,
  };
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{
 *   ai: import("./routes.js").AiContext | null, pool: import("../items.js").Pool | null,
 *   userId: import("../user.js").UserId, query: string, id: string,
 *   log: (entry: Record<string, unknown>) => void,
 * }} ctx
 */
export async function handleRenderLookup(req, res, { ai, pool, userId, query, id, log }) {
  const started = Date.now();
  /** @param {string} code @param {"hit" | "stale" | "none"} cache @param {number} garments @param {number} notShown */
  const done = (code, cache = "none", garments = 0, notShown = 0) =>
    log({
      event: "ai_render_lookup",
      id,
      code,
      ms: Date.now() - started,
      cache,
      garments,
      notShown,
    });
  /** @param {number} status @param {string} code */
  const fail = (status, code) => {
    done(code);
    if (!res.destroyed) sendError(res, status, code);
  };

  if (!ai) return fail(503, "server_misconfigured");
  const parsed = parseRenderQuery(query);
  if (!parsed) return fail(400, "bad_request");
  if (!pool || !ai.aiConfig) return fail(503, "db_unavailable");
  try {
    const r = await resolveRender(pool, userId, parsed.itemIds, parsed.characterId);
    if (r.status === "not_found") return fail(404, "not_found");
    if (r.status === "not_configured") return fail(409, "not_configured");
    if (r.status === "bad_outfit") return fail(400, "bad_request");
    const stale = r.latest ? isStaleRender(r.latest, r.current) : false;
    done("ok", r.latest ? (stale ? "stale" : "hit") : "none", r.garments.length, r.notShown.length);
    if (!res.destroyed) {
      sendJson(res, 200, {
        renderId: r.latest?.id ?? null,
        stale,
        cost: needsDraw(r, { redraw: false }) ? (await ai.aiConfig.get()).prices.outfit_render : 0,
        notShown: r.notShown,
      });
    }
  } catch (err) {
    const mapped = mapDbError(err);
    log({ event: "db_error", id, route: "/api/ai/render", ...dbLogFields(err) });
    done(mapped.code);
    const extra = mapped.code === "internal" ? { requestId: id } : {};
    if (!res.destroyed) sendError(res, mapped.status, mapped.code, extra);
  }
}
