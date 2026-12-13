// @ts-check
// Admin API for the app-wide AI config (F-1201.4, D61):
//   GET /api/admin/ai-config  - the stored values (fresh read, not the cache) plus bounds and canRaiseCap
//   PUT /api/admin/ai-config  - replace prices, monthly cap and the try-on switch; one audit row per real change
// Admins and the owner may call it; only the owner may raise the cap (OQ-36), checked inside the update transaction.
// Logs carry fixed fields only (no amounts, no user ids).
import { readJson, sendError, sendJson } from "../http.js";
import { canAdmin, isOwner } from "../me.js";
import { parseAiConfigBody } from "./adminValidate.js";
import { toAiConfigView } from "./aiConfigRules.js";

const MAX_BODY_BYTES = 4096;

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{
 *   userId: string,
 *   isAdmin?: boolean,
 *   ownerSub: string | null,
 *   aiConfig: ReturnType<typeof import("./aiConfig.js").createAiConfig> | null,
 *   id: string,
 *   log: (entry: Record<string, unknown>) => void,
 * }} ctx
 */
export async function handleAdminAiConfig(
  req,
  res,
  { userId, isAdmin, ownerSub, aiConfig, id, log },
) {
  /** @param {string} action @param {string} code */
  const note = (action, code) => log({ event: "admin_ai_config", id, action, code });
  if (!canAdmin(userId, ownerSub, isAdmin)) {
    note("auth", "forbidden");
    return sendError(res, 403, "forbidden");
  }
  if (!aiConfig) {
    note("init", "db_unavailable");
    return sendError(res, 503, "db_unavailable");
  }
  const canRaiseCap = isOwner(userId, ownerSub);
  const action = req.method === "GET" ? "get" : "put";
  try {
    if (action === "get") {
      const view = toAiConfigView(await aiConfig.readFresh(), canRaiseCap);
      note(action, "ok");
      return sendJson(res, 200, view);
    }
    const body = await readJson(req, { limit: MAX_BODY_BYTES });
    if (!body.ok) {
      note(action, body.code);
      return sendError(res, body.status, body.code);
    }
    const parsed = parseAiConfigBody(body.value);
    if (!parsed.ok) {
      note(action, "invalid_input");
      return sendError(res, 400, "invalid_input", { field: parsed.field, reason: parsed.reason });
    }
    const result = await aiConfig.update(parsed.value, { actorUserId: userId, canRaiseCap });
    if (result.status === "forbidden_raise") {
      note(action, "owner_only");
      return sendError(res, 403, "forbidden");
    }
    note(action, "ok");
    return sendJson(res, 200, toAiConfigView(result.config, canRaiseCap));
  } catch {
    note(action, "db_unavailable");
    return sendError(res, 503, "db_unavailable");
  }
}
