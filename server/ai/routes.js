// @ts-check
// /api/ai-settings: GET (view), PUT (save provider and model only), DELETE /key.
// BYOK keys are neither read nor stored (F-706.4, D52); F-706.8 deleted the ciphertext and PUT rejects an apiKey.
// DELETE /key stays (idempotent) until a follow-up retires it. Responses carry the masked hint only, and logs carry
// fixed fields only (never the body, the hint or an error object).
import { dbLogFields, mapDbError } from "../errors.js";
import { readJson, sendError, sendJson } from "../http.js";
import { AI_MODELS, currentModelId } from "./catalog.js";
import { maskHint } from "./mask.js";
import {
  isAllowedModel,
  isAllowedProvider,
  MAX_BODY_BYTES,
  parseSettingsBody,
} from "./validate.js";

/** @typedef {import("./store.js").AiStore} AiStore */
/** @typedef {{ kek: import("./crypto.js").AiKek, store: AiStore | null, appKeys?: ReturnType<typeof import("./appKeys.js").createAppKeyStore> | null, credits?: ReturnType<typeof import("./credits.js").createCreditLedger> | null, spend?: import("./spend.js").SpendMeter | null, aiConfig?: ReturnType<typeof import("./aiConfig.js").createAiConfig> | null, suggestCache?: ReturnType<typeof import("./suggestCache.js").createSuggestCache> | null, limiter: { check(userId: string, kind: "save" | "test" | "tag" | "suggest" | "render"): boolean }, tagSlots: { tryAcquire(userId: string): (() => void) | null }, suggestSlots: { tryAcquire(userId: string): (() => void) | null }, renderSlots: { tryAcquire(userId: string): (() => void) | null }, targets: ReturnType<typeof import("./shared.js").kindTargets>, bodyTimeouts?: { totalMs: number, idleMs: number }, fetch: typeof globalThis.fetch }} AiContext */

/** @param {import("./store.js").AiSettingsRow} row @returns {import("./catalog.js").AiSettingsView} */
function toView(row) {
  const provider = /** @type {import("./catalog.js").AiProvider} */ (row.provider);
  const model = currentModelId(provider, row.model);
  return {
    provider,
    model,
    keyHint: maskHint(row.keyHint),
    hasKey: row.hasKey,
    modelSupported: AI_MODELS[provider]?.some((m) => m.id === model) ?? false,
    updatedAt: row.updatedAt,
  };
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{
 *   route: string, ai: AiContext | null, userId: string, id: string,
 *   log: (entry: Record<string, unknown>) => void,
 * }} ctx
 */
export async function handleAiSettings(req, res, { route, ai, userId, id, log }) {
  if (!ai) return sendError(res, 503, "server_misconfigured");
  const method = req.method ?? "";
  const action = method === "PUT" ? "save" : method === "DELETE" ? "deleteKey" : "get";
  /** @param {number} status @param {string} code */
  const fail = (status, code) => {
    log({ event: "ai_settings", id, action, code });
    return sendError(res, status, code);
  };

  /** @type {{ provider: string, model: string } | null} */
  let input = null;
  if (method === "PUT") {
    if (!ai.limiter.check(userId, "save")) return fail(429, "rate_limited");
    const body = await readJson(req, { limit: MAX_BODY_BYTES });
    if (!body.ok) {
      /** @type {Record<string, string>} */
      const headers = body.status === 413 ? { Connection: "close" } : {};
      if (body.status === 413) res.once("finish", () => req.socket.destroy());
      log({ event: "ai_settings", id, action, code: body.code });
      return sendError(res, body.status, body.code, {}, headers);
    }
    const parsed = parseSettingsBody(body.value);
    if (!parsed.ok) return fail(400, parsed.code);
    const { provider } = parsed.value;
    if (!isAllowedProvider(provider)) return fail(400, "invalid_provider");
    const model = currentModelId(provider, parsed.value.model);
    if (!isAllowedModel(provider, model)) return fail(400, "invalid_model");
    input = { provider, model };
  }
  if (!ai.store) return fail(503, "db_unavailable");

  try {
    if (input) {
      return sendJson(res, 200, { settings: toView(await ai.store.save(userId, input)) });
    }
    const row = method === "DELETE" ? await ai.store.clearKey(userId) : await ai.store.get(userId);
    return sendJson(res, 200, { settings: row ? toView(row) : null });
  } catch (err) {
    const mapped = mapDbError(err);
    log({ event: "db_error", id, route, ...dbLogFields(err) });
    const extra = mapped.code === "internal" ? { requestId: id } : {};
    return sendError(res, mapped.status, mapped.code, extra);
  }
}
