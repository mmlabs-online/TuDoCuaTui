// @ts-check
// GET /api/admin/audit (F-1202): the admin audit list, latest first, keyset paged. Admin or owner (D60).
// Logs carry the fixed event and a code only (no ids, no values).
import { sendError, sendJson } from "../http.js";
import { canAdmin } from "../me.js";
import { parseAuditQuery } from "./adminValidate.js";

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{
 *   query: string,
 *   userId: string,
 *   ownerSub: string | null,
 *   isAdmin?: boolean,
 *   adminAudit: ReturnType<typeof import("./adminAudit.js").createAdminAuditLog> | null,
 *   id: string,
 *   log: (entry: Record<string, unknown>) => void,
 * }} ctx
 */
export async function handleAdminAudit(
  req,
  res,
  { query, userId, ownerSub, isAdmin, adminAudit, id, log },
) {
  /** @param {string} code */
  const note = (code) => log({ event: "admin_audit", id, action: "list", code });
  if (!canAdmin(userId, ownerSub, isAdmin)) {
    note("forbidden");
    return sendError(res, 403, "forbidden");
  }
  if (req.method !== "GET") {
    return sendError(res, 405, "method_not_allowed", {}, { Allow: "GET" });
  }
  if (!adminAudit) {
    note("db_unavailable");
    return sendError(res, 503, "db_unavailable");
  }
  const parsed = parseAuditQuery(query);
  if (!parsed.ok) {
    note("invalid_input");
    return sendError(res, 400, "invalid_input", { field: parsed.field, reason: parsed.reason });
  }
  try {
    const page = await adminAudit.list(parsed.value);
    note("ok");
    return sendJson(res, 200, page);
  } catch {
    note("db_unavailable");
    return sendError(res, 503, "db_unavailable");
  }
}
