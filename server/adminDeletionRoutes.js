// @ts-check
// Admin API for deleting an account (F-1204.2, D61 OQ-31/34). Admin or owner (D60).
//   GET    /api/admin/accounts/:userId/deletion   - what would be removed (counts only) and the current job
//   PUT    /api/admin/accounts/:userId/deletion   - schedule it (body { confirm }: the typed identifier)
//   DELETE /api/admin/accounts/:userId/deletion   - cancel it during the grace period
// The handler never deletes anything: it only calls the engine's preview / schedule / cancel (F-1204.1). Protection
// (owner, self, admin) and the typed confirmation are decided by the engine. Responses carry counts, the purge time
// and the identifier to type; no photo, render, item or Drive ids. Logs carry fixed fields only.
import { readJson, sendError, sendJson } from "./http.js";
import { canAdmin } from "./me.js";
import { parseUserIdParam } from "./ai/adminValidate.js";

const MAX_BODY_BYTES = 4096;
const MAX_CONFIRM_CHARS = 320;

export const DELETION_PREVIEW_FIELDS = Object.freeze([
  "counts",
  "protected",
  "confirmIdentifier",
  "deletion",
]);

/**
 * Body of PUT: exactly `{ confirm: string }`, 1..320 characters.
 * @param {unknown} body
 * @returns {{ ok: true, value: { confirm: string } } | { ok: false, field: string, reason: "invalid" | "unknown" }}
 */
export function parseDeletionBody(body) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, field: "body", reason: "invalid" };
  }
  const rec = /** @type {Record<string, unknown>} */ (body);
  for (const k of Object.keys(rec)) {
    if (k !== "confirm") return { ok: false, field: k, reason: "unknown" };
  }
  const { confirm } = rec;
  if (typeof confirm !== "string" || confirm === "" || confirm.length > MAX_CONFIRM_CHARS) {
    return { ok: false, field: "confirm", reason: "invalid" };
  }
  return { ok: true, value: { confirm } };
}

/**
 * Allow-list copy of the engine preview: nothing but the fields above (and their listed sub-keys).
 * @param {any} p
 */
export function toDeletionView(p) {
  const job = p.job;
  return {
    counts: {
      items: p.account.itemCount,
      photos: p.account.photoCount,
      renders: p.account.renderCount,
      renderBytes: p.account.renderBytes,
    },
    protected: p.protected,
    confirmIdentifier: p.confirmIdentifier,
    deletion: job
      ? {
          state: job.state,
          scheduledAt: job.scheduledAt,
          purgeAfter: job.purgeAfter,
          finishedAt: job.finishedAt,
        }
      : null,
  };
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{
 *   parts: string[],
 *   userId: string,
 *   ownerSub: string | null,
 *   isAdmin?: boolean,
 *   accountDeletion: any,
 *   id: string,
 *   log: (entry: Record<string, unknown>) => void,
 * }} ctx
 */
export async function handleAdminDeletion(
  req,
  res,
  { parts, userId, ownerSub, isAdmin, accountDeletion, id, log },
) {
  const method = req.method ?? "";
  const action = method === "GET" ? "preview" : method === "PUT" ? "schedule" : "cancel";
  /** @param {string} code */
  const note = (code) => log({ event: "admin_deletion", id, action, code });
  if (!canAdmin(userId, ownerSub, isAdmin)) {
    note("forbidden");
    return sendError(res, 403, "forbidden");
  }
  if (!accountDeletion) {
    note("db_unavailable");
    return sendError(res, 503, "db_unavailable");
  }
  const target = parseUserIdParam(parts[4]);
  if (!target) {
    note("invalid_input");
    return sendError(res, 400, "invalid_input", { field: "userId", reason: "idInvalid" });
  }
  try {
    if (method === "GET") {
      const p = await accountDeletion.preview(target, { actorUserId: userId, origin: "admin" });
      if (!p) {
        note("not_found");
        return sendError(res, 404, "not_found");
      }
      note("ok");
      return sendJson(res, 200, toDeletionView(p));
    }
    if (method === "PUT") {
      const body = await readJson(req, { limit: MAX_BODY_BYTES });
      if (!body.ok) {
        note(body.code);
        return sendError(res, body.status, body.code);
      }
      const parsed = parseDeletionBody(body.value);
      if (!parsed.ok) {
        note("invalid_input");
        return sendError(res, 400, "invalid_input", { field: parsed.field, reason: parsed.reason });
      }
      const r = await accountDeletion.schedule(target, {
        actorUserId: userId,
        origin: "admin",
        confirm: parsed.value.confirm,
      });
      note(r.status);
      if (r.status === "scheduled") {
        return sendJson(res, 201, {
          status: "scheduled",
          purgeAfter: r.purgeAfter,
          replay: false,
        });
      }
      if (r.status === "already_scheduled") {
        return sendJson(res, 200, {
          status: "scheduled",
          state: r.state,
          purgeAfter: r.purgeAfter,
          replay: true,
        });
      }
      if (r.status === "protected") {
        return sendError(res, 403, "account_protected", { reason: r.reason });
      }
      if (r.status === "confirm_mismatch") return sendError(res, 400, "confirm_mismatch");
      return sendError(res, 404, "not_found");
    }
    // DELETE
    const r = await accountDeletion.cancel(target, { actorUserId: userId });
    note(r.status);
    if (r.status === "too_late") return sendError(res, 409, "deletion_too_late");
    return sendJson(res, 200, { status: r.status });
  } catch {
    note("db_unavailable");
    return sendError(res, 503, "db_unavailable");
  }
}
