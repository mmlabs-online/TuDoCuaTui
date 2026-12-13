// @ts-check
// The one paid-call runner for tag-photo, suggest-outfits and outfit renders (F-706.4, F-711.2, D52, D53, D54).
// Each kind has an ordered chain of provider targets in ai.targets (kindTargets, F-712.2); a kind that is not there
// throws before any I/O. A suggestion has two: when the first has no shared key, or fails with a FALLBACK_CODES code,
// the next one is called once inside the same credit op (D62(4)); every provider call has its own spend reservation.
// Order: Idempotency-Key -> shared keys -> credit reserve (replay answers here) -> spend reserve (the cap) ->
// input -> provider call -> settle spend -> commit or refund. Every ledger and meter call is its own short
// transaction, so no transaction spans the provider call. Credits are refunded on any failure; a failed call's
// spend estimate stays in the meter unless the provider confirmed no charge (spend.js decides from the outcome).
// Nothing here logs or returns the key, the input or the result except as the response body.
import { createHash } from "node:crypto";
import { sendJson } from "../http.js";
import { AI_ERROR_STATUS } from "./catalog.js";
import { isValidOpKey } from "./credits.js";
import { creditPrice } from "./creditMath.js";

/**
 * Whether a client disconnect aborts the provider call. A render is paid and replayable once committed, so it runs
 * to completion even when the client leaves (F-711.2); the text kinds keep aborting.
 */
const ABORT_ON_CLIENT_CLOSE = Object.freeze({
  photo_fill: true,
  suggest: true,
  outfit_render: false,
});

/** Provider failures that send a suggestion to the other provider (D62(4)); app-side errors never do. */
export const FALLBACK_CODES = Object.freeze(
  new Set(["provider_unavailable", "provider_rate_limited", "provider_bad_response"]),
);

/** @param {Buffer | Uint8Array} bytes @returns {string} sha256 as lowercase hex */
export const hashBytes = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Hash of a JSON value; callers pass objects with a fixed key order. @param {unknown} value */
export const hashJson = (value) => hashBytes(Buffer.from(JSON.stringify(value)));

/** @param {import("node:http").IncomingHttpHeaders} headers */
export function parseOpKey(headers) {
  const v = headers["idempotency-key"];
  return typeof v === "string" && isValidOpKey(v)
    ? { ok: /** @type {const} */ (true), opKey: v }
    : { ok: /** @type {const} */ (false) };
}

/**
 * A reserve result that stops the call, as an HTTP answer; null when the call may go on (reserved or replay).
 * @param {{ status: string }} r @returns {{ status: number, code: string } | null}
 */
export function mapReserve(r) {
  if (r.status === "insufficient") return { status: 402, code: "credits_exhausted" };
  if (r.status === "welcome_pending") return { status: 402, code: "welcome_pending" };
  if (r.status === "op_key_mismatch") return { status: 400, code: "bad_request" };
  return null;
}

/**
 * What a replayed key answers. `compare`: the op is committed, so the caller checks the request hash and sends the
 * stored result. `expire`: a reservation that outlived its TTL (a crash mid-call): refund it, answer 502.
 * @param {{ state: string, expired: boolean, errorCode: string | null }} op
 * @returns {{ action: "compare" } | { action: "expire" } | { action: "respond", status: number, code: string, headers?: Record<string, string> }}
 */
export function replayAnswer(op) {
  if (op.state === "committed") return { action: "compare" };
  if (op.state === "refunded") {
    const code = op.errorCode && op.errorCode in AI_ERROR_STATUS ? op.errorCode : null;
    return code
      ? {
          action: "respond",
          status: AI_ERROR_STATUS[/** @type {keyof typeof AI_ERROR_STATUS} */ (code)],
          code,
        }
      : { action: "respond", status: 502, code: "provider_unavailable" };
  }
  if (op.expired) return { action: "expire" };
  return { action: "respond", status: 503, code: "ai_busy", headers: { "Retry-After": "5" } };
}

/** @param {string} code "ok" or an AiErrorCode (or "not_sent") */
export function settleOutcome(code) {
  return code === "ok"
    ? { spend: "ok", credits: /** @type {const} */ ("commit") }
    : { spend: code, credits: /** @type {const} */ ("refund") };
}

/**
 * @typedef {{ ok: true, hash: string, input: any } | { ok: false, status: number, code: string, close?: boolean }} PaidInput
 * @typedef {{
 *   ai: import("./routes.js").AiContext, userId: string, opKey: string, kind: "photo_fill" | "suggest" | "outfit_render",
 *   res: import("node:http").ServerResponse,
 *   log: (entry: Record<string, unknown>) => void, id: string,
 *   unread: () => boolean,
 *   reject: (status: number, code: string, headers?: Record<string, string>) => unknown,
 *   fail: (status: number, code: string, headers?: Record<string, string>) => unknown,
 *   done: (code: string) => void,
 *   getInput: (opts: { replay: boolean }) => Promise<PaidInput>,
 *   present?: (result: any) => unknown,
 *   onCommitted?: (result: unknown) => Promise<void>,
 *   onAttempt?: (a: { provider: string, fallback: boolean, primaryCode: string | null }) => void,
 *   call: (p: { provider: string, key: string, model: string, input: any, signal: AbortSignal }) => Promise<{ ok: true, result: unknown } | { ok: false, code: string }>,
 * }} PaidCall
 */

/**
 * Runs one paid call. Throws only DB errors (the route's catch answers them); credits reserved by then are
 * refunded best effort first.
 * @param {PaidCall} s
 */
export async function runPaidCall(s) {
  const { ai, userId, opKey, kind, res } = s;
  const { credits, spend, appKeys } = ai;
  // What the client gets back; credit_ops keeps the raw result (a render stores only its id, F-711.4).
  const present = s.present ?? ((/** @type {unknown} */ r) => r);
  if (!ai.targets || !Object.hasOwn(ai.targets, kind)) throw new Error("unknown kind");
  const chain = ai.targets[/** @type {keyof typeof ai.targets} */ (kind)];
  /** @param {number} status @param {string} code @param {Record<string, string>} [headers] */
  const stop = (status, code, headers) =>
    s.unread() ? s.reject(status, code, headers) : s.fail(status, code, headers);
  if (!credits || !spend || !appKeys || !ai.aiConfig) return stop(503, "db_unavailable");

  // Prices and the try-on switch (F-1201.1): read before anything is reserved; a failed read rejects (fail closed).
  const cfg = await ai.aiConfig.get();
  if (kind === "outfit_render" && !cfg.tryOnEnabled) return stop(409, "tryon_off");
  const price = creditPrice(kind, cfg.prices);
  if (price === null) throw new Error("unknown kind");

  // Open every target's key first, so nothing is reserved when none exists. A missing or unreadable key skips that
  // target (A2); when all are missing the first target's answer stops the call.
  const opened = [];
  for (const t of chain) opened.push({ t, k: await appKeys.open(t.provider) });
  const live = opened.filter((o) => o.k.ok);
  if (live.length === 0) {
    const first = /** @type {{ ok: false, status: number, code: string }} */ (opened[0].k);
    return stop(first.status, first.code);
  }
  const skipped = opened[0].k.ok ? null : /** @type {{ code: string }} */ (opened[0].k).code;
  const r = await credits.reserve(userId, opKey, kind, price);
  const bad = mapReserve(r);
  if (bad) return stop(bad.status, bad.code);

  if (r.status === "replay") {
    const op = r.op;
    const a = replayAnswer(op);
    if (a.action === "respond") return stop(a.status, a.code, a.headers);
    if (a.action === "expire") {
      await credits.refund(userId, opKey, { errorCode: "provider_unavailable" });
      return stop(502, "provider_unavailable");
    }
    const input = await s.getInput({ replay: true });
    if (!input.ok)
      return input.close ? s.reject(input.status, input.code) : s.fail(input.status, input.code);
    if (input.hash !== op.requestHash) return s.fail(400, "bad_request");
    s.done("ok");
    if (!res.destroyed) sendJson(res, 200, present(op.result));
    return;
  }

  /** @type {string | null} */
  let spendId = null;
  let settled = false;
  /** @param {string} code the failure code, also what a replay of this key answers */
  const abandon = async (code) => {
    try {
      if (spendId) {
        const id = spendId;
        spendId = null;
        await spend.settle(id, settleOutcome(code).spend);
      }
    } finally {
      settled = true;
      await credits.refund(userId, opKey, { errorCode: code });
    }
  };
  try {
    /** @type {{ ok: true, hash: string, input: any } | null} */
    let input = null;
    let primaryCode = skipped;
    for (let i = 0; i < live.length; i++) {
      const { t, k } = live[i];
      const fallback = skipped !== null || i > 0;
      if (i > 0 && res.destroyed) {
        // The client left after the primary failed: no fallback is dispatched (A7).
        await abandon(/** @type {string} */ (primaryCode));
        return s.fail(
          AI_ERROR_STATUS[/** @type {keyof typeof AI_ERROR_STATUS} */ (primaryCode)] ?? 502,
          /** @type {string} */ (primaryCode),
        );
      }
      const sp = await spend.reserve({ provider: t.provider, model: t.model, kind });
      if (sp.status !== "reserved") {
        const code = sp.status === "cap_reached" ? "ai_cap_reached" : "server_misconfigured";
        await abandon(code);
        return stop(AI_ERROR_STATUS[code], code);
      }
      spendId = sp.spendId;
      if (!input) {
        const got = await s.getInput({ replay: false });
        if (!got.ok) {
          await abandon("not_sent");
          return got.close ? s.reject(got.status, got.code) : s.fail(got.status, got.code);
        }
        input = got;
        // The client left before the provider call: nothing was sent, nothing is owed.
        if (res.destroyed) {
          await abandon("not_sent");
          return s.fail(408, "request_timeout");
        }
      }
      const ctl = new AbortController();
      if (ABORT_ON_CLIENT_CLOSE[kind]) res.once("close", () => ctl.abort());
      s.onAttempt?.({ provider: t.provider, fallback, primaryCode });
      const out = await s.call({
        provider: t.provider,
        key: /** @type {{ ok: true, key: string }} */ (k).key,
        model: t.model,
        input: input.input,
        signal: ctl.signal,
      });
      if (!out.ok) {
        if (FALLBACK_CODES.has(out.code) && i < live.length - 1) {
          const id = spendId;
          spendId = null;
          await spend.settle(id, settleOutcome(out.code).spend);
          primaryCode = out.code;
          continue;
        }
        await abandon(out.code);
        return s.fail(
          AI_ERROR_STATUS[/** @type {keyof typeof AI_ERROR_STATUS} */ (out.code)] ?? 502,
          out.code,
        );
      }
      const id = spendId;
      spendId = null;
      await spend.settle(id, settleOutcome("ok").spend);
      // Commit before sending, so a client that disconnected can still replay the stored result.
      const c = await credits.commit(userId, opKey, {
        requestHash: input.hash,
        result: out.result,
      });
      settled = true;
      if (c.status === "expired") s.log({ event: "credit_commit_expired", id: s.id });
      // Runs whether or not the client is still connected; a failure never fails the committed call.
      if (c.status === "committed" && s.onCommitted) {
        try {
          await s.onCommitted(out.result);
        } catch (err) {
          s.log({
            event: "suggest_cache_write_failed",
            id: s.id,
            code: err && typeof err === "object" && "code" in err ? err.code : null,
          });
        }
      }
      s.done("ok");
      if (!res.destroyed) sendJson(res, 200, present(out.result));
      return;
    }
  } catch (err) {
    if (!settled) {
      try {
        await credits.refund(userId, opKey, { errorCode: "internal" });
      } catch {
        // The reservation expires by itself; the original error is what the route reports.
      }
    }
    throw err;
  }
}
