// @ts-check
// POST /api/ai/suggest-outfits: candidate item ids -> up to 3 AI-picked outfits (DB ids only), using the shared key
// (F-706.4). The candidates are reloaded from the DB (own, active, outfit categories), so a foreign or unknown id
// never reaches the provider. Text only: no photos. A paid call (suggest) unless fewer than 2 candidates remain,
// which answers [] for free. Max 30 candidates (F-712.2), optional occasion (F-707.2) and 1-3 dominant colours (F-712.3, soft preference, part of the cache key).
// The provider is Claude or Gemini by TUDO_SUGGEST_PROVIDER with one fallback to the other (F-712.2, D62); Claude only when TUDO_CLAUDE_SUGGEST_READY=1, otherwise Gemini
// only with no fallback (D63); every
// ai_suggest line carries provider, fallback and primaryCode (fixed enums). The Idempotency-Key header is required.
// Same-day cache (F-707.3): a repeat with the same wardrobe fingerprint, occasion and weather bucket is answered from
// suggest_cache before the limiter and the paid call (0 credits, no provider call). A shuffle (non-empty avoidIds)
// skips the lookup, pays, and replaces the row. The result is stored after the commit even if the client left, and
// the provider call is not aborted on disconnect. Logs carry fixed fields only: never the key, names, reasons or
// the result.
import { dbLogFields, mapDbError } from "../errors.js";
import { readJson, sendError, sendJson } from "../http.js";
import { loadSuggestCandidates } from "../items.js";
import { rejectUnread } from "../photos.js";
import { vnToday } from "../validate.js";
import { suggestWithClaude } from "./claude.js";
import { suggestWithGemini } from "./gemini.js";
import {
  buildSuggestPrompt,
  buildSuggestSchema,
  parseSuggestBody,
  SUGGEST_CATEGORIES,
  SUGGEST_LIMITS,
  validateSuggestions,
} from "./outfitSuggest.js";
import { hashJson, parseOpKey, runPaidCall } from "./paidCall.js";
import { KIND_CEILINGS } from "./spendPrices.js";
import {
  cacheOccasion,
  isUsableCached,
  suggestFingerprint,
  weatherBucket,
} from "./suggestCache.js";

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{ ai: import("./routes.js").AiContext | null, pool: import("../items.js").Pool | null, userId: import("../user.js").UserId, id: string, log: (entry: Record<string, unknown>) => void, now: () => number }} ctx
 */
export async function handleSuggestOutfits(req, res, { ai, pool, userId, id, log, now }) {
  const started = Date.now();
  // Updated by runPaidCall before each provider call; null provider = no call was made.
  let meta = {
    provider: /** @type {string | null} */ (null),
    fallback: false,
    primaryCode: /** @type {string | null} */ (null),
  };
  /** @param {string} code @param {Record<string, unknown>} [extra] */
  const done = (code, extra) =>
    log({ event: "ai_suggest", id, code, ms: Date.now() - started, ...meta, ...extra });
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

  if (!ai) return reject(503, "server_misconfigured");
  // Acquire before the limiter and before any await: a busy answer never consumes quota.
  const release = ai.suggestSlots.tryAcquire(userId);
  if (!release) return reject(503, "ai_busy", { "Retry-After": "5" });
  try {
    const key = parseOpKey(req.headers);
    if (!key.ok) return reject(400, "bad_request");
    const body = await readJson(req, {
      limit: SUGGEST_LIMITS.bodyBytes,
      timeouts: ai.bodyTimeouts,
    });
    if (!body.ok) {
      if (body.status === 413) return reject(413, body.code);
      return fail(body.status, body.code);
    }
    const parsed = parseSuggestBody(body.value);
    if (!parsed.ok) return fail(400, parsed.code);
    if (!pool) return fail(503, "db_unavailable");
    const { candidateIds, season, weather, avoidIds, occasion, colors } = parsed.value;
    const today = vnToday(now());
    const rows = await loadSuggestCandidates(pool, userId, candidateIds, SUGGEST_CATEGORIES);
    if (rows.length < 2) {
      done("ok");
      if (!res.destroyed) sendJson(res, 200, { outfits: [] });
      return;
    }
    const cache = ai.suggestCache;
    const cacheKey = {
      day: today,
      fingerprint: suggestFingerprint(rows, colors),
      occasion: cacheOccasion(occasion),
      weatherBucket: weatherBucket(season, weather),
    };
    if (cache && avoidIds.length === 0) {
      /** @type {unknown} */
      let cached = null;
      try {
        cached = await cache.get(userId, cacheKey);
      } catch {
        log({ event: "suggest_cache_read_failed", id });
      }
      if (cached && isUsableCached(cached, rows)) {
        done("ok", { cache: "hit" });
        if (!res.destroyed) sendJson(res, 200, cached);
        return;
      }
    }
    if (!ai.limiter.check(userId, "suggest")) return fail(429, "rate_limited");
    const { prompt, aliases, colorsById } = buildSuggestPrompt(rows, {
      season,
      weather,
      avoidIds,
      occasion,
      colors,
    });
    const categories = new Map(rows.map((x) => [x.id, x.category]));
    const schema = buildSuggestSchema(aliases);
    // Guard: the reserved ceiling must cover what is sent (bytes >= tokens; 1,000 margin + 500 Claude tool overhead).
    // Otherwise the spend meter would under-reserve: answer before any credit or spend is reserved.
    const ceiling = KIND_CEILINGS.suggest?.inputTokens ?? 0;
    if (Buffer.byteLength(prompt) + Buffer.byteLength(JSON.stringify(schema)) + 1500 > ceiling) {
      return fail(503, "server_misconfigured");
    }
    await runPaidCall({
      ai,
      userId,
      opKey: key.opKey,
      kind: "suggest",
      res,
      log,
      id,
      unread: () => false,
      reject,
      fail,
      done,
      onAttempt: (a) => {
        meta = a;
      },
      getInput: async () => ({
        ok: true,
        hash: hashJson({
          candidateIds,
          season,
          weather,
          avoidIds,
          ...(occasion ? { occasion } : {}),
          ...(colors.length ? { colors } : {}),
        }),
        input: null,
      }),
      onCommitted: cache ? (result) => cache.put(userId, cacheKey, result) : undefined,
      // No abort signal: a client that leaves after dispatch must not lose the paid result (F-707.3).
      call: async ({ provider, key: apiKey, model }) => {
        const r = await (provider === "claude" ? suggestWithClaude : suggestWithGemini)({
          fetch: ai.fetch,
          key: apiKey,
          model,
          prompt,
          schema,
        });
        if (!r.ok) return { ok: false, code: r.code };
        const valid = validateSuggestions(r.input, aliases, categories, colorsById);
        if (!valid.ok) return { ok: false, code: valid.code };
        return { ok: true, result: { outfits: valid.outfits } };
      },
    });
  } catch (err) {
    const mapped = mapDbError(err);
    log({ event: "db_error", id, route: "/api/ai/suggest-outfits", ...dbLogFields(err) });
    done(mapped.code);
    const extra = mapped.code === "internal" ? { requestId: id } : {};
    if (!res.destroyed) sendError(res, mapped.status, mapped.code, extra);
  } finally {
    release();
  }
}
