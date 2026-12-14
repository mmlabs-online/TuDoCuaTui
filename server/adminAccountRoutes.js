// @ts-check
// GET /api/admin/accounts (F-1203.1): the admin account list, keyset paged. Admin or owner (D60).
// The context has no Drive client: reading the list makes no Drive call. Logs carry the fixed event and a code only.
import { decodeCursor } from "./accounts.js";
import { toUserId } from "./user.js";
import { sendError, sendJson } from "./http.js";
import { canAdmin } from "./me.js";

/**
 * Query: `limit` (1..50, default 20) and `cursor` (opaque), each at most once.
 * @param {string} query
 * @returns {{ ok: true, value: { limit: number, cursor: { lastActiveOn: string | null, userId: string } | null } }
 *   | { ok: false, field: string, reason: string }}
 */
export function parseAccountsQuery(query) {
  const sp = new URLSearchParams(query);
  for (const k of new Set(sp.keys())) {
    if (k !== "cursor" && k !== "limit") return { ok: false, field: k, reason: "unknown" };
    if (sp.getAll(k).length > 1) return { ok: false, field: k, reason: "duplicate" };
  }
  const rawLimit = sp.get("limit");
  if (rawLimit !== null && !/^[1-9][0-9]?$/.test(rawLimit)) {
    return { ok: false, field: "limit", reason: "invalid" };
  }
  const limit = rawLimit === null ? 20 : Number(rawLimit);
  if (limit > 50) return { ok: false, field: "limit", reason: "invalid" };
  const rawCursor = sp.get("cursor");
  const cursor = rawCursor === null ? null : decodeCursor(rawCursor);
  if (rawCursor !== null && !cursor) return { ok: false, field: "cursor", reason: "invalid" };
  return { ok: true, value: { limit, cursor } };
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{
 *   query: string,
 *   userId: string,
 *   ownerSub: string | null,
 *   isAdmin?: boolean,
 *   accounts: ReturnType<typeof import("./accounts.js").createAccountStore> | null,
 *   photoCap: (userId: string) => number | null,
 *   id: string,
 *   log: (entry: Record<string, unknown>) => void,
 * }} ctx
 */
export async function handleAdminAccounts(
  req,
  res,
  { query, userId, ownerSub, isAdmin, accounts, photoCap, id, log },
) {
  /** @param {string} code */
  const note = (code) => log({ event: "admin_accounts", id, action: "list", code });
  if (!canAdmin(userId, ownerSub, isAdmin)) {
    note("forbidden");
    return sendError(res, 403, "forbidden");
  }
  if (req.method !== "GET") {
    return sendError(res, 405, "method_not_allowed", {}, { Allow: "GET" });
  }
  if (!accounts) {
    note("db_unavailable");
    return sendError(res, 503, "db_unavailable");
  }
  const parsed = parseAccountsQuery(query);
  if (!parsed.ok) {
    note("invalid_input");
    return sendError(res, 400, "invalid_input", { field: parsed.field, reason: parsed.reason });
  }
  try {
    const page = await accounts.listForAdmin({ ...parsed.value, photoCap });
    note("ok");
    return sendJson(res, 200, page);
  } catch {
    note("db_unavailable");
    return sendError(res, 503, "db_unavailable");
  }
}

/**
 * GET /api/admin/accounts/:userId (F-1203.2): one account with its grant history. No Drive client in the context.
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{
 *   query: string,
 *   targetId: string,
 *   userId: string,
 *   ownerSub: string | null,
 *   isAdmin?: boolean,
 *   accounts: ReturnType<typeof import("./accounts.js").createAccountStore> | null,
 *   photoCap: (userId: string) => number | null,
 *   id: string,
 *   log: (entry: Record<string, unknown>) => void,
 * }} ctx
 */
export async function handleAdminAccountDetail(
  req,
  res,
  { query, targetId, userId, ownerSub, isAdmin, accounts, photoCap, id, log },
) {
  /** @param {string} code */
  const note = (code) => log({ event: "admin_accounts", id, action: "detail", code });
  if (!canAdmin(userId, ownerSub, isAdmin)) {
    note("forbidden");
    return sendError(res, 403, "forbidden");
  }
  if (req.method !== "GET") {
    return sendError(res, 405, "method_not_allowed", {}, { Allow: "GET" });
  }
  if (!accounts) {
    note("db_unavailable");
    return sendError(res, 503, "db_unavailable");
  }
  const target = toUserId(targetId);
  if (!target || target !== targetId) {
    note("invalid_input");
    return sendError(res, 400, "invalid_input", { field: "userId", reason: "invalid" });
  }
  for (const k of new URLSearchParams(query).keys()) {
    note("invalid_input");
    return sendError(res, 400, "invalid_input", { field: k, reason: "unknown" });
  }
  try {
    const detail = await accounts.getAccount({ userId: target, photoCap });
    if (!detail) {
      note("not_found");
      return sendError(res, 404, "not_found");
    }
    note("ok");
    return sendJson(res, 200, detail);
  } catch {
    note("db_unavailable");
    return sendError(res, 503, "db_unavailable");
  }
}
