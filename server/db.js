// @ts-check
// Connection pool for the Node API (D24: plain postgres:// URL, no SSL). Never logs the URL.
import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
import { toUserId } from "./user.js";

/**
 * @param {string} connectionString
 * @param {(entry: Record<string, unknown>) => void} [log]
 */
export function createPool(connectionString, log = () => {}) {
  const pool = new pg.Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30000,
    statement_timeout: 5000,
    application_name: "tudocuatui-api",
    // date (1082) stays 'YYYY-MM-DD'; per-pool so the global parsers are untouched.
    types: {
      getTypeParser: /** @type {any} */ (
        (/** @type {number} */ oid, /** @type {any} */ fmt) =>
          oid === 1082
            ? (/** @type {string} */ v) => v
            : pg.types.getTypeParser(/** @type {any} */ (oid), fmt)
      ),
    },
  });
  pool.on("error", (err) =>
    log({ event: "pool_error", code: /** @type {{ code?: string }} */ (err).code }),
  );
  return pool;
}

/** @param {{ query(sql: string): Promise<unknown> }} pool */
export async function ping(pool) {
  await pool.query("select 1");
}

const MAINTENANCE_TASKS = ["photo-sweep", "render-sweep"];
/**
 * Maintenance values allowed to insert into admin_audit (policy admin_audit_insert). A new admin wrapper adds its
 * value here AND in an `alter policy` migration; adminAudit.db.test.ts checks both match.
 */
export const ADMIN_AUDIT_WRITERS = Object.freeze([
  "app-keys",
  "credit-admin",
  "character-admin",
  "ai-config-admin",
  "account-deletion",
]);

const inTransaction = new AsyncLocalStorage();

/**
 * One transaction with a per-transaction setting (T-019.4). `setting` is [set_config sql, value]; value only as $1.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool @param {[string, string]} setting
 * @param {boolean} readOnly @param {(client: any) => Promise<T>} fn @returns {Promise<T>}
 */
async function inTx(pool, [setSql, value], readOnly, fn) {
  if (!pool.connect) throw new Error("pool has no connect()");
  if (inTransaction.getStore()) throw new Error("nested transaction");
  const client = await pool.connect();
  /** @type {T} */
  let out;
  try {
    out = await inTransaction.run(true, async () => {
      await client.query(readOnly ? "begin read only" : "begin");
      await client.query(setSql, [value]);
      const result = await fn(client);
      // Postgres answers COMMIT of an aborted transaction with a ROLLBACK tag and no error.
      const done = await client.query("commit");
      if (done?.command === "ROLLBACK") throw new Error("transaction was rolled back");
      return result;
    });
  } catch (err) {
    await client.query("rollback").catch(() => {});
    client.release(/** @type {any} */ (err));
    throw err;
  }
  client.release();
  return out;
}

/**
 * Runs `fn(client)` in a transaction whose app.user_id is the caller (RLS, D32). The only way to touch user tables.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool @param {string} userId
 * @param {(client: any) => Promise<T>} fn @param {{ readOnly?: boolean }} [opts] @returns {Promise<T>}
 */
export async function withUser(pool, userId, fn, { readOnly = false } = {}) {
  if (typeof userId !== "string" || toUserId(userId) !== userId) {
    throw new Error("userId required");
  }
  return inTx(
    pool,
    [
      "select set_config('app.user_id', $1, true), set_config('tudo.maintenance', '', true)",
      userId,
    ],
    readOnly,
    fn,
  );
}

/**
 * Read-only transaction for a named maintenance task (the photo sweep, the render sweep): see policies
 * photo_sweep_read and render_sweep_read.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool @param {string} task
 * @param {(client: any) => Promise<T>} fn @returns {Promise<T>}
 */
export async function withMaintenance(pool, task, fn) {
  if (!MAINTENANCE_TASKS.includes(task)) throw new Error("unknown maintenance task");
  return inTx(
    pool,
    ["select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)", task],
    true,
    fn,
  );
}

/**
 * Read-write transaction for the app-wide AI spend meter (F-706.2): policies ai_spend_*. Only server/ai/spend.js calls it.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool
 * @param {(client: any) => Promise<T>} fn
 * @param {{ readOnly?: boolean }} [opts]
 * @returns {Promise<T>}
 */
export async function withSpendMeter(pool, fn, { readOnly = false } = {}) {
  return inTx(
    pool,
    [
      "select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)",
      "ai-spend",
    ],
    readOnly,
    fn,
  );
}

/**
 * Read-only transaction for the app-wide AI config (F-1201.1): policy ai_config_read. Only server/ai/aiConfig.js calls it.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool
 * @param {(client: any) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withAiConfig(pool, fn) {
  return inTx(
    pool,
    [
      "select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)",
      "ai-config",
    ],
    true,
    fn,
  );
}

/**
 * Read-write transaction for the AI config admin update (F-1201.4): policies ai_config_read, ai_config_admin_update and
 * admin_audit_insert. Only server/ai/aiConfig.js calls it.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool
 * @param {(client: any) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withAiConfigAdmin(pool, fn) {
  return inTx(
    pool,
    [
      "select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)",
      "ai-config-admin",
    ],
    false,
    fn,
  );
}

/**
 * Transaction for shared app keys (F-706.3): policies ai_app_keys_*. Only server/ai/appKeys.js calls it.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool
 * @param {(client: any) => Promise<T>} fn
 * @param {{ readOnly?: boolean }} [opts]
 * @returns {Promise<T>}
 */
export async function withAppKeys(pool, fn, { readOnly = false } = {}) {
  return inTx(
    pool,
    [
      "select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)",
      "app-keys",
    ],
    readOnly,
    fn,
  );
}

/**
 * Transaction for the owner-only credit admin path (F-706.5): policies credit_admin_*. Only server/ai/creditAdmin.js calls it.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool
 * @param {(client: any) => Promise<T>} fn
 * @param {{ readOnly?: boolean }} [opts]
 * @returns {Promise<T>}
 */
export async function withCreditAdmin(pool, fn, { readOnly = false } = {}) {
  return inTx(
    pool,
    [
      "select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)",
      "credit-admin",
    ],
    readOnly,
    fn,
  );
}

/**
 * Transaction for the owner-only character reference writes (F-711.3): policies character_admin_*. Only
 * server/ai/characterStore.js calls it.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool
 * @param {(client: any) => Promise<T>} fn
 * @param {{ readOnly?: boolean }} [opts]
 * @returns {Promise<T>}
 */
export async function withCharacterAdmin(pool, fn, { readOnly = false } = {}) {
  return inTx(
    pool,
    [
      "select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)",
      "character-admin",
    ],
    readOnly,
    fn,
  );
}

/**
 * Read-only transaction for the admin audit list (F-1202): policy admin_audit_read. Only server/ai/adminAudit.js calls it.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool
 * @param {(client: any) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withAdminAudit(pool, fn) {
  return inTx(
    pool,
    [
      "select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)",
      "admin-audit",
    ],
    true,
    fn,
  );
}

/**
 * Read-write transaction for accounts.touch (F-1203.1): policies accounts_touch_*, sees only the caller's accounts row.
 * Only server/accounts.js calls it.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool @param {string} userId
 * @param {(client: any) => Promise<T>} fn @returns {Promise<T>}
 */
export async function withAccountTouch(pool, userId, fn) {
  if (typeof userId !== "string" || toUserId(userId) !== userId) {
    throw new Error("userId required");
  }
  return inTx(
    pool,
    [
      "select set_config('app.user_id', $1, true), set_config('tudo.maintenance', 'account-touch', true)",
      userId,
    ],
    false,
    fn,
  );
}

/**
 * Read-only transaction for the admin account list (F-1203.1): policies account_admin_read on accounts, items,
 * item_photos, tryon_renders, credit_grants, credit_ops. Only server/accounts.js calls it; aggregate SQL only.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool
 * @param {(client: any) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withAccountAdmin(pool, fn) {
  return inTx(
    pool,
    [
      "select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)",
      "account-admin",
    ],
    true,
    fn,
  );
}

/**
 * Transaction for account deletion jobs (F-1204.1): policies account_deletions_*, accounts_deletion_read and
 * admin_audit_insert, with no pinned user (app.user_id = ''). Only server/accountDeletion.js calls it.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool
 * @param {(client: any) => Promise<T>} fn
 * @param {{ readOnly?: boolean }} [opts]
 * @returns {Promise<T>}
 */
export async function withAccountDeletion(pool, fn, { readOnly = false } = {}) {
  return inTx(
    pool,
    [
      "select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)",
      "account-deletion",
    ],
    readOnly,
    fn,
  );
}

/**
 * Read-write purge transaction for one user (F-1204.1): the only context that pins a user AND sets a maintenance
 * value, so owner_only and the purge DELETE policies (accounts, credit_grants, credit_ops) match that user only.
 * Only server/accountDeletion.js calls it.
 * @template T
 * @param {{ connect?(): Promise<any> }} pool @param {string} userId
 * @param {(client: any) => Promise<T>} fn @returns {Promise<T>}
 */
export async function withAccountPurge(pool, userId, fn) {
  if (typeof userId !== "string" || toUserId(userId) !== userId) {
    throw new Error("userId required");
  }
  return inTx(
    pool,
    [
      "select set_config('app.user_id', $1, true), set_config('tudo.maintenance', 'account-deletion', true)",
      userId,
    ],
    false,
    fn,
  );
}
