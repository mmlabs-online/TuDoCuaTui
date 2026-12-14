// @ts-check
// The account registry (F-1203.1, D61 amends D50(1)): the only module with `accounts` SQL and the cross-user
// aggregate SQL of the admin list. Counts, sums and dates only: no item, photo, render or Drive column is selected.
import { computeBalance } from "./ai/credits.js";
import { withAccountAdmin, withAccountTouch } from "./db.js";
import { toUserId } from "./user.js";
import { isCalendarDate, vnToday } from "./validate.js";

/** The only keys of an admin account row. A new field needs a plan that updates this and the allow-list test. */
export const ADMIN_ACCOUNT_FIELDS = Object.freeze({
  top: Object.freeze([
    "userId",
    "email",
    "firstSeenOn",
    "lastActiveOn",
    "itemCount",
    "photoCount",
    "photoCap",
    "renderCount",
    "renderBytes",
    "credits",
    "welcome",
    "aiNoticeAccepted",
  ]),
  credits: Object.freeze(["monthly", "lasting", "total"]),
});

/**
 * Trimmed email, or null when not a string, outside 3..320 chars or containing a control character.
 * @param {unknown} email @returns {string | null}
 */
export function normalizeEmail(email) {
  if (typeof email !== "string") return null;
  const t = email.trim();
  if (t.length < 3 || t.length > 320 || /[\u0000-\u001f\u007f-\u009f]/.test(t)) return null;
  return t;
}

/** @param {string | null} lastActiveOn @param {string} userId */
export const encodeCursor = (lastActiveOn, userId) =>
  Buffer.from(`${lastActiveOn ?? ""}|${userId}`, "utf8").toString("base64url");

/**
 * Strict decode: exact format, valid date or empty, valid uuid. @param {unknown} raw
 * @returns {{ lastActiveOn: string | null, userId: string } | null}
 */
export function decodeCursor(raw) {
  if (typeof raw !== "string" || raw === "" || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  const text = Buffer.from(raw, "base64url").toString("utf8");
  if (Buffer.from(text, "utf8").toString("base64url") !== raw) return null;
  const parts = text.split("|");
  if (parts.length !== 2) return null;
  const [date, userId] = parts;
  if (date !== "" && !isCalendarDate(date)) return null;
  if (toUserId(userId) !== userId) return null;
  return { lastActiveOn: date === "" ? null : date, userId };
}

/** @param {{ approved_at: unknown } | undefined} row @returns {"approved" | "pending" | "none"} */
export const welcomeState = (row) => (!row ? "none" : row.approved_at ? "approved" : "pending");

/**
 * Allow-list mapping: any other column of the input is dropped.
 * @param {{ user_id: string, email: string | null, first_seen_on: string, last_active_on: string | null }} account
 * @param {{ itemCount: number, photoCount: number, renderCount: number, renderBytes: number,
 *   credits: { monthly: number, lasting: number, total: number }, welcome: "approved" | "pending" | "none" }} stats
 * @param {number | null} photoCap
 */
export function toAdminAccount(account, stats, photoCap) {
  return {
    userId: account.user_id,
    email: account.email,
    firstSeenOn: account.first_seen_on,
    lastActiveOn: account.last_active_on,
    itemCount: stats.itemCount,
    photoCount: stats.photoCount,
    photoCap,
    renderCount: stats.renderCount,
    renderBytes: stats.renderBytes,
    credits: {
      monthly: stats.credits.monthly,
      lasting: stats.credits.lasting,
      total: stats.credits.total,
    },
    welcome: stats.welcome,
    aiNoticeAccepted: /** @type {boolean | null} */ (null), // no server-side record yet (plan Q1)
  };
}

/** The only keys of an admin grant-history row (F-1203.2). A new field needs a plan that updates this and its test. */
export const ADMIN_GRANT_FIELDS = Object.freeze([
  "bucket",
  "amount",
  "period",
  "approvedAt",
  "createdAt",
]);
export const GRANT_HISTORY_LIMIT = 100;

/** @param {unknown} v @returns {string | null} */
const iso = (v) => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));

/**
 * Allow-list mapping of a credit_grants row: id and user_id are dropped.
 * @param {{ bucket: string, amount: number, period: string | null, approved_at: unknown, created_at: unknown }} row
 */
export function toAdminGrant(row) {
  return {
    bucket: row.bucket,
    amount: row.amount,
    period: row.period ?? null,
    approvedAt: iso(row.approved_at),
    createdAt: /** @type {string} */ (iso(row.created_at)),
  };
}

/** Advisory lock key shared with the F-1204.1 purge. @param {string} userId */
const LOCK_SQL = "hashtextextended('account:' || $1::text, 0)";
/** Blocking lock for the transaction that deletes or schedules an account. @param {any} client @param {string} userId */
export async function lockAccount(client, userId) {
  await client.query(`select pg_advisory_xact_lock(${LOCK_SQL})`, [userId]);
}
/** @param {any} client @param {string} userId @returns {Promise<boolean>} */
export async function tryLockAccount(client, userId) {
  const r = await client.query(`select pg_try_advisory_xact_lock(${LOCK_SQL}) as ok`, [userId]);
  return r.rows[0].ok === true;
}

/**
 * Aggregates for at most 50 ids; call inside an account-admin transaction.
 * @param {any} client @param {string[]} userIds @param {number} nowMs
 */
export async function statsFor(client, userIds, nowMs) {
  const stats = new Map();
  if (userIds.length === 0) return stats;
  // Sequential: one client runs one query at a time.
  const items = await client.query(
    "select user_id, count(*)::int as n from items where user_id = any($1::uuid[]) group by user_id",
    [userIds],
  );
  const photos = await client.query(
    "select user_id, count(*)::int as n from item_photos where user_id = any($1::uuid[]) group by user_id",
    [userIds],
  );
  const renders = await client.query(
    `select user_id, count(*)::int as n, coalesce(sum(bytes), 0)::float8 as bytes from tryon_renders
      where user_id = any($1::uuid[]) and state = 'ready' group by user_id`,
    [userIds],
  );
  const welcome = await client.query(
    `select user_id, approved_at from credit_grants
      where user_id = any($1::uuid[]) and bucket = 'welcome'`,
    [userIds],
  );
  /** @param {{ rows: any[] }} r */
  const byUser = (r) => new Map(r.rows.map((/** @type {any} */ x) => [x.user_id, x]));
  const [im, pm, rm, wm] = [items, photos, renders, welcome].map(byUser);
  const period = vnToday(nowMs).slice(0, 7); // credit month, as vnMonth
  const nowIso = new Date(nowMs).toISOString();
  for (const id of userIds) {
    const b = await computeBalance(client, id, period, nowIso);
    stats.set(id, {
      itemCount: im.get(id)?.n ?? 0,
      photoCount: pm.get(id)?.n ?? 0,
      renderCount: rm.get(id)?.n ?? 0,
      renderBytes: rm.get(id)?.bytes ?? 0,
      credits: { monthly: b.monthly, lasting: b.lasting, total: b.total },
      welcome: welcomeState(wm.get(id)),
    });
  }
  return stats;
}

const KEY = "coalesce(last_active_on, date '0001-01-01')";

/**
 * @param {{ connect?(): Promise<any> }} pool @param {{ now?: () => number }} [opts]
 */
export function createAccountStore(pool, { now = () => Date.now() } = {}) {
  return {
    /**
     * Records the sign-in day and email; writes nothing on a same-day repeat; never waits for the purge lock.
     * `isAdmin` (the verified token role) is recorded as admin_role (F-1204.1: protects other admins).
     * @param {string} userId @param {unknown} email @param {{ isAdmin?: boolean }} [opts]
     * @returns {Promise<{ status: "ok" | "skipped" }>}
     */
    touch(userId, email, { isAdmin = false } = {}) {
      return withAccountTouch(pool, userId, async (c) => {
        if (!(await tryLockAccount(c, userId))) return { status: /** @type {const} */ ("skipped") };
        const today = vnToday(now());
        await c.query(
          `insert into accounts (user_id, email, first_seen_on, last_active_on, admin_role) values ($1, $2, $3, $3, $4)
           on conflict (user_id) do update set
             email = coalesce(excluded.email, accounts.email),
             last_active_on = greatest(coalesce(accounts.last_active_on, excluded.last_active_on), excluded.last_active_on),
             admin_role = excluded.admin_role
           where accounts.last_active_on is null or accounts.last_active_on < excluded.last_active_on
              or (excluded.email is not null and accounts.email is distinct from excluded.email)
              or accounts.admin_role is distinct from excluded.admin_role`,
          [userId, normalizeEmail(email), today, isAdmin === true],
        );
        return { status: /** @type {const} */ ("ok") };
      });
    },

    /**
     * One account with its grant history (newest first, at most 100), or null when it has no `accounts` row.
     * @param {{ userId: string, photoCap: (userId: string) => number | null }} q
     */
    getAccount({ userId, photoCap }) {
      return withAccountAdmin(pool, async (c) => {
        const row = (
          await c.query(
            `select user_id, email, first_seen_on::text as first_seen_on, last_active_on::text as last_active_on
               from accounts where user_id = $1::uuid`,
            [userId],
          )
        ).rows[0];
        if (!row) return null;
        const stats = await statsFor(c, [userId], now());
        const grants = (
          await c.query(
            `select bucket, amount, period, approved_at, created_at from credit_grants
              where user_id = $1::uuid order by created_at desc, id desc limit ${GRANT_HISTORY_LIMIT}`,
            [userId],
          )
        ).rows;
        return {
          account: toAdminAccount(row, stats.get(userId), photoCap(userId)),
          grants: grants.map(toAdminGrant),
        };
      });
    },

    /**
     * One page, most recently active first (never-seen last). @param {{
     *   cursor: { lastActiveOn: string | null, userId: string } | null, limit: number,
     *   photoCap: (userId: string) => number | null }} q
     */
    listForAdmin({ cursor, limit, photoCap }) {
      return withAccountAdmin(pool, async (c) => {
        const values = /** @type {unknown[]} */ ([limit + 1]);
        let where = "";
        if (cursor) {
          values.push(cursor.lastActiveOn ?? "0001-01-01", cursor.userId);
          where = `where ${KEY} < $2::date or (${KEY} = $2::date and user_id > $3::uuid)`;
        }
        const rows = (
          await c.query(
            `select user_id, email, first_seen_on::text as first_seen_on, last_active_on::text as last_active_on
               from accounts ${where} order by ${KEY} desc, user_id asc limit $1`,
            values,
          )
        ).rows;
        const page = rows.slice(0, limit);
        const stats = await statsFor(
          c,
          page.map((/** @type {any} */ r) => r.user_id),
          now(),
        );
        const last = page[page.length - 1];
        return {
          accounts: page.map((/** @type {any} */ r) =>
            toAdminAccount(r, stats.get(r.user_id), photoCap(r.user_id)),
          ),
          nextCursor: rows.length > limit ? encodeCursor(last.last_active_on, last.user_id) : null,
        };
      });
    },
  };
}

/**
 * The email and admin marker of one account, inside the caller's account-deletion transaction (F-1204.1).
 * @param {any} client @param {string} userId
 * @returns {Promise<{ email: string | null, adminRole: boolean } | null>}
 */
export async function readDeletionTarget(client, userId) {
  const r = await client.query("select email, admin_role from accounts where user_id = $1", [
    userId,
  ]);
  return r.rows[0] ? { email: r.rows[0].email, adminRole: r.rows[0].admin_role === true } : null;
}

/** Deletes the accounts row inside the caller's purge transaction. @param {any} client @param {string} userId */
export async function deleteAccountRow(client, userId) {
  const r = await client.query("delete from accounts where user_id = $1", [userId]);
  return r.rowCount ?? 0;
}
