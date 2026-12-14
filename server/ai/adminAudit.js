// @ts-check
// Append-only admin audit log (F-1202, D61, OQ-29). The only module with admin_audit SQL. Writes happen on the
// admin action's own transaction client (recordAudit), reads through withAdminAudit. Values are hard-coded flat
// shapes (provider names, amounts, versions): never secrets, key hints or user content.
import { withAdminAudit } from "../db.js";
import { toUserId } from "../user.js";

export const ADMIN_AUDIT_ACTIONS = Object.freeze({
  AI_KEY_REPLACED: "ai_key.replaced",
  AI_KEY_DELETED: "ai_key.deleted",
  CREDIT_SETTINGS_UPDATED: "credit_settings.updated",
  WELCOME_APPROVED: "welcome.approved",
  CREDITS_MANUAL_ADDED: "credits.manual_added",
  CHARACTER_GENERATED: "character.generated",
  AI_CONFIG_UPDATED: "ai_config.updated",
  ACCOUNT_DELETE_SCHEDULED: "account.delete_scheduled",
  ACCOUNT_DELETE_CANCELLED: "account.delete_cancelled",
  ACCOUNT_DELETE_COMPLETED: "account.delete_completed",
});

/** Every state-changing admin route ("<METHOD> <template>", as in OWNER_ONLY_ROUTES) and the action it records. */
export const AUDITED_ADMIN_ROUTES = Object.freeze({
  "PUT /api/admin/ai-keys/:provider": ADMIN_AUDIT_ACTIONS.AI_KEY_REPLACED,
  "DELETE /api/admin/ai-keys/:provider": ADMIN_AUDIT_ACTIONS.AI_KEY_DELETED,
  "PUT /api/admin/credits/settings": ADMIN_AUDIT_ACTIONS.CREDIT_SETTINGS_UPDATED,
  "POST /api/admin/credits/pending/:userId/approve": ADMIN_AUDIT_ACTIONS.WELCOME_APPROVED,
  "POST /api/admin/credits/users/:userId/grants": ADMIN_AUDIT_ACTIONS.CREDITS_MANUAL_ADDED,
  "POST /api/admin/characters/:id/generate": ADMIN_AUDIT_ACTIONS.CHARACTER_GENERATED,
  "PUT /api/admin/ai-config": ADMIN_AUDIT_ACTIONS.AI_CONFIG_UPDATED,
  "PUT /api/admin/accounts/:userId/deletion": ADMIN_AUDIT_ACTIONS.ACCOUNT_DELETE_SCHEDULED,
  "DELETE /api/admin/accounts/:userId/deletion": ADMIN_AUDIT_ACTIONS.ACCOUNT_DELETE_CANCELLED,
});

/** Non-GET admin routes that change no state. */
export const AUDIT_EXEMPT_ADMIN_ROUTES = Object.freeze(["POST /api/admin/ai-keys/:provider/test"]);

const MAX_VALUE_BYTES = 2048;
const SECRET_KEY_RE = /key|hint|cipher|secret|token|prompt/i;

/**
 * @param {unknown} v @param {string} name
 * @returns {string | null} the JSON text, or null for a null value
 */
function valueJson(v, name) {
  if (v === null) return null;
  if (typeof v !== "object" || Array.isArray(v) || Object.getPrototypeOf(v) !== Object.prototype) {
    throw new Error(`${name} must be a flat object or null`);
  }
  for (const [k, leaf] of Object.entries(v)) {
    if (SECRET_KEY_RE.test(k)) throw new Error(`${name} has a forbidden key`);
    if (leaf !== null && !["number", "string", "boolean"].includes(typeof leaf)) {
      throw new Error(`${name} must be flat`);
    }
  }
  const json = JSON.stringify(v);
  if (Buffer.byteLength(json) > MAX_VALUE_BYTES) throw new Error(`${name} too large`);
  return json;
}

/**
 * Inserts one audit row on `client`, which must be inside a transaction opened by a wrapper whose value is in
 * ADMIN_AUDIT_WRITERS. Call it as the last statement of the action's fn so a failure rolls the action back.
 * Throws on invalid input before any query.
 * @param {{ query(text: string, values?: unknown[]): Promise<any> }} client
 * @param {{ actorUserId: string, action: string, targetUserId?: string | null, oldValue?: Record<string, unknown> | null, newValue?: Record<string, unknown> | null }} entry
 */
export async function recordAudit(
  client,
  { actorUserId, action, targetUserId = null, oldValue = null, newValue = null },
) {
  if (typeof actorUserId !== "string" || toUserId(actorUserId) !== actorUserId) {
    throw new Error("actorUserId required");
  }
  if (!(/** @type {string[]} */ (Object.values(ADMIN_AUDIT_ACTIONS)).includes(action)))
    throw new Error("unknown audit action");
  if (
    targetUserId !== null &&
    (typeof targetUserId !== "string" || toUserId(targetUserId) !== targetUserId)
  ) {
    throw new Error("targetUserId invalid");
  }
  const oldJson = valueJson(oldValue, "oldValue");
  const newJson = valueJson(newValue, "newValue");
  await client.query(
    `insert into admin_audit (actor_user_id, action, target_user_id, old_value, new_value)
     values ($1, $2, $3, $4::jsonb, $5::jsonb)`,
    [actorUserId, action, targetUserId, oldJson, newJson],
  );
}

/** @param {unknown} actorUserId */
export function needActor(actorUserId) {
  if (typeof actorUserId !== "string" || toUserId(actorUserId) !== actorUserId) {
    throw new Error("actorUserId required");
  }
}

/** @param {{ connect?(): Promise<any> }} pool */
export function createAdminAuditLog(pool) {
  return {
    /**
     * Latest first, keyset on id. `nextBefore` is the id to pass as `before` for the next page, or null.
     * @param {{ before?: string | null, limit?: number }} [q]
     * @returns {Promise<{ entries: Array<{ id: string, createdAt: string, actorUserId: string, action: string, targetUserId: string | null, oldValue: Record<string, unknown> | null, newValue: Record<string, unknown> | null }>, nextBefore: string | null }>}
     */
    async list({ before = null, limit = 20 } = {}) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 50)
        throw new Error("limit out of range");
      return withAdminAudit(pool, async (client) => {
        const res = await client.query(
          `select id, created_at, actor_user_id, action, target_user_id, old_value, new_value
             from admin_audit where ($1::bigint is null or id < $1::bigint)
            order by id desc limit $2`,
          [before, limit + 1],
        );
        /** @type {any[]} */
        const rows = res.rows;
        const page = rows.slice(0, limit);
        const entries = page.map((r) => ({
          id: String(r.id),
          createdAt: new Date(r.created_at).toISOString(),
          actorUserId: r.actor_user_id,
          action: r.action,
          targetUserId: r.target_user_id ?? null,
          oldValue: r.old_value ?? null,
          newValue: r.new_value ?? null,
        }));
        return {
          entries,
          nextBefore: rows.length > limit ? entries[entries.length - 1].id : null,
        };
      });
    },
  };
}
