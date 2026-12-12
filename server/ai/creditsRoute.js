// @ts-check
// GET /api/ai/credits: the signed-in user's balance, welcome state, per-action costs, whether the app-wide cap is
// reached and which shared provider is configured (F-706.9, for F-706.7). Read-only toward providers: it never opens
// the shared key, reserves, commits or refunds. The body carries no spend numbers, no sticker cost and no key data.
// F-711.5.1: costs.outfit_render and render {provider, capReached} tell the try-on screen whether the image AI is on.
import { dbLogFields, mapDbError } from "../errors.js";
import { sendError, sendJson } from "../http.js";
import { CREDIT_PRICES } from "./credits.js";
import { SHARED_IMAGE, SHARED_TEXT } from "./shared.js";

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{ ai: import("./routes.js").AiContext | null, userId: string, id: string, log: (entry: Record<string, unknown>) => void }} ctx
 */
export async function handleAiCredits(req, res, { ai, userId, id, log }) {
  if (!ai) return sendError(res, 503, "server_misconfigured");
  const { credits, spend, appKeys } = ai;
  if (!credits || !spend || !appKeys) return sendError(res, 503, "db_unavailable");
  try {
    // balance() is a write transaction on purpose: it applies the lazy grants (idempotent, on conflict do nothing)
    // and takes the per-user lock, so clients fetch on mount and after a paid call, never on a timer.
    const [b, capReached, hasKey, hasImageKey, imageCapReached] = await Promise.all([
      credits.balance(userId),
      spend.capReached({ provider: SHARED_TEXT.provider, model: SHARED_TEXT.model }),
      appKeys.has(SHARED_TEXT.provider),
      appKeys.has(SHARED_IMAGE.provider),
      spend.capReached({
        provider: SHARED_IMAGE.provider,
        model: SHARED_IMAGE.model,
        kind: "outfit_render",
      }),
    ]);
    return sendJson(res, 200, {
      credits: {
        balance: { period: b.period, monthly: b.monthly, lasting: b.lasting, total: b.total },
        welcome: b.welcome,
        capReached,
        costs: {
          photo_fill: CREDIT_PRICES.photo_fill,
          suggest: CREDIT_PRICES.suggest,
          outfit_render: CREDIT_PRICES.outfit_render,
        },
        provider: hasKey ? SHARED_TEXT.provider : null,
        render: {
          provider: hasImageKey ? SHARED_IMAGE.provider : null,
          capReached: imageCapReached,
        },
      },
    });
  } catch (err) {
    const mapped = mapDbError(err);
    log({ event: "ai_credits", id, code: mapped.code, ...dbLogFields(err) });
    const extra = mapped.code === "internal" ? { requestId: id } : {};
    return sendError(res, mapped.status, mapped.code, extra);
  }
}
