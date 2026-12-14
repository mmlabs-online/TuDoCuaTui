// @ts-check
// Account deletion engine (F-1204.1, D61 OQ-29/31/32/33). The only module with `account_deletions` SQL and the only
// caller of withAccountDeletion / withAccountPurge. Schedule (7-day grace, writes blocked), cancel, status, preview, the
// runner (claim with a lease, wait for in-flight work, Drive pass file by file, one purge transaction) and a timer.
// Results, audit rows and logs carry counts, dates and the identifier only: never item, photo, render or Drive data.
import { deleteAccountRow, lockAccount, readDeletionTarget } from "./accounts.js";
import { ADMIN_AUDIT_ACTIONS, recordAudit } from "./ai/adminAudit.js";
import { lockCreditUser } from "./ai/creditLock.js";
import { withAccountDeletion, withAccountPurge } from "./db.js";
import { DriveError, renderFilesQuery, taggedFilesQuery, userFolderQuery } from "./drive.js";
import { lockPhotoQuota } from "./photos.js";
import { toUserId } from "./user.js";

export const GRACE_HOURS = 168;
export const LEASE_MINUTES = 15;
export const DRIVE_MAX_FAILED_RUNS = 5;
const MAX_PAGES = 1000;
const COUNT_KEYS = Object.freeze([
  "items",
  "photos",
  "wearLogs",
  "locations",
  "renders",
  "suggestCache",
  "aiSettings",
  "creditOps",
  "creditGrants",
  "accounts",
  "driveDeleted",
  "driveLeftovers",
]);

/** The text the admin must type: the stored email, else the full user id. @param {string | null} email @param {string} userId */
export const confirmIdentifier = (email, userId) => (email !== null ? email : userId);

/** @param {string} s */
const norm = (s) => s.normalize("NFC").trim().toLowerCase();

/**
 * Typed confirmation. With an email: NFC, trim and lower-case on both sides. Without: the exact user id.
 * @param {unknown} input @param {string | null} email @param {string} userId
 */
export function confirmationMatches(input, email, userId) {
  if (typeof input !== "string") return false;
  if (email === null) return input.trim() === userId;
  const a = norm(input);
  return a !== "" && a === norm(email);
}

/**
 * Why an account cannot be deleted: owner beats self beats admin.
 * @param {{ userId: string, actorUserId: string, origin: "admin" | "self", ownerSub: string | null, adminRole: boolean }} o
 * @returns {"owner" | "self" | "admin" | null}
 */
export function protectedReason({ userId, actorUserId, origin, ownerSub, adminRole }) {
  if (origin === "self" && actorUserId !== userId)
    throw new Error("self deletion needs actor = user");
  if (ownerSub !== null && userId === ownerSub) return "owner";
  if (origin === "admin" && actorUserId === userId) return "self";
  if (adminRole) return "admin";
  return null;
}

/** @param {unknown} v */
const iso = (v) => new Date(/** @type {any} */ (v)).toISOString();

/**
 * @typedef {{ state: "scheduled" | "purging" | "done" | "cancelled", scheduledAt: string, purgeAfter: string,
 *   finishedAt: string | null, counts: Record<string, number> | null }} DeletionStatus
 */
/** Allow-list mapping of a job row: no id, requester, lease or attempt fields. @param {any} row @returns {DeletionStatus} */
export function toDeletionStatus(row) {
  return {
    state: row.state,
    scheduledAt: iso(row.scheduled_at),
    purgeAfter: iso(row.purge_after),
    finishedAt: row.finished_at ? iso(row.finished_at) : null,
    counts: row.counts ?? null,
  };
}

/** A Drive file the purge may delete by tag: ours (tudo / tudo-render) and tagged with this user. @param {{ appProperties?: Record<string, string> }} f @param {string} userId */
export const isOwnFile = (f, userId) =>
  (f.appProperties?.app === "tudo" || f.appProperties?.app === "tudo-render") &&
  f.appProperties?.userId === userId;

/** Fixed key set, non-negative integers only. @param {Record<string, unknown>} raw @returns {Record<string, number>} */
export function purgeCounts(raw) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const k of COUNT_KEYS) {
    const v = raw[k];
    out[k] = typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0;
  }
  return out;
}

/** @param {unknown} id @param {string} name */
function need(id, name) {
  if (typeof id !== "string" || toUserId(id) !== id) throw new Error(`${name} invalid`);
}

/**
 * @param {{
 *   pool: { connect?(): Promise<any> },
 *   drive: Pick<ReturnType<typeof import("./drive.js").createDriveClient>, "listFiles" | "deleteFile" | "rootFolderId"> | null,
 *   accountStore: { getAccount(q: { userId: string, photoCap: (u: string) => number | null }): Promise<{ account: any } | null> } | null,
 *   ownerSub?: string | null,
 *   photoCap?: (userId: string) => number | null,
 *   busy?: (userId: string) => number,
 *   now?: () => number,
 *   log?: (entry: Record<string, unknown>) => void,
 *   onStep?: (step: "claimed" | "drive_done" | "purge_deleted") => void | Promise<void>,
 * }} deps
 */
export function createAccountDeletion({
  pool,
  drive,
  accountStore,
  ownerSub = null,
  photoCap = () => null,
  busy = () => 0,
  now = () => Date.now(),
  log = () => {},
  onStep,
}) {
  const nowIso = () => new Date(now()).toISOString();
  /** @param {string | number | undefined} job @param {string} action @param {string} code */
  const note = (job, action, code) =>
    log({
      event: "account_deletion",
      ...(job !== undefined ? { job: Number(job) } : {}),
      action,
      code,
    });

  /** One Drive listing with a page budget and a seen-token guard. @param {NonNullable<typeof drive>} d @param {string} q */
  async function listAll(d, q, budget = { pages: 0 }) {
    const seen = new Set();
    /** @type {string | undefined} */
    let pageToken;
    const out = [];
    do {
      if (++budget.pages > MAX_PAGES) throw new DriveError("drive_bad_response");
      const page = await d.listFiles({ q, pageToken });
      out.push(...page.files);
      pageToken = page.nextPageToken;
      if (pageToken !== undefined) {
        if (seen.has(pageToken)) throw new DriveError("drive_bad_response");
        seen.add(pageToken);
      }
    } while (pageToken !== undefined);
    return out;
  }

  /**
   * The Drive pass: this user's own referenced files plus tagged files in the user's folder(s), one by one; folders are
   * only used as parents. @param {NonNullable<typeof drive>} d @param {string} userId
   * @returns {Promise<{ deleted: number, failed: number }>}
   */
  async function drivePass(d, userId) {
    /** @type {Set<string>} */
    const ids = new Set();
    let failed = 0;
    const refs = await withAccountPurge(pool, userId, (c) =>
      c.query(
        `select drive_file_id from item_photos where user_id = $1 and drive_file_id is not null
         union select drive_file_id from tryon_renders where user_id = $1 and drive_file_id is not null`,
        [userId],
      ),
    );
    for (const r of refs.rows) ids.add(r.drive_file_id);
    try {
      const budget = { pages: 0 };
      for (const folder of await listAll(d, userFolderQuery(d.rootFolderId, userId), budget)) {
        for (const q of [taggedFilesQuery(folder.id), renderFilesQuery(folder.id)]) {
          for (const f of await listAll(d, q, budget)) if (isOwnFile(f, userId)) ids.add(f.id);
        }
      }
    } catch {
      failed++; // cannot list: leftovers stay tagged for the sweeps
    }
    let deleted = 0;
    for (const id of ids) {
      try {
        await d.deleteFile(id);
        deleted++;
      } catch {
        failed++;
      }
    }
    return { deleted, failed };
  }

  /** @param {any} job @param {string} userId @param {{ deleted: number, failed: number }} drv */
  async function purge(job, userId, drv) {
    await withAccountPurge(pool, userId, async (c) => {
      await c.query("set local statement_timeout = '30s'");
      const cur = (
        await c.query("select attempts, state from account_deletions where id = $1 for update", [
          job.id,
        ])
      ).rows[0];
      if (!cur || cur.state !== "purging" || cur.attempts !== job.attempts) {
        throw Object.assign(new Error("lease lost"), { code: "lease_lost" });
      }
      await lockCreditUser(c, userId);
      await lockPhotoQuota(c, userId);
      await lockAccount(c, userId);
      const n = async (/** @type {string} */ sql) => (await c.query(sql, [userId])).rows[0].n;
      const photos = await n("select count(*)::int as n from item_photos where user_id = $1");
      const wearLogs = await n("select count(*)::int as n from wear_logs where user_id = $1");
      /** @param {string} table */
      const del = async (table) =>
        (await c.query(`delete from ${table} where user_id = $1`, [userId])).rowCount ?? 0;
      const counts = {
        renders: await del("tryon_renders"),
        items: await del("items"),
        locations: await del("locations"),
        suggestCache: await del("suggest_cache"),
        aiSettings: await del("ai_settings"),
        creditOps: await del("credit_ops"),
        creditGrants: await del("credit_grants"),
        accounts: await deleteAccountRow(c, userId),
        photos,
        wearLogs,
        driveDeleted: drv.deleted,
        driveLeftovers: drv.failed,
      };
      await onStep?.("purge_deleted");
      const final = purgeCounts(counts);
      await c.query(
        `update account_deletions set state = 'done', finished_at = $2::timestamptz, counts = $3::jsonb,
                lease_expires_at = null where id = $1`,
        [job.id, nowIso(), JSON.stringify(final)],
      );
      await recordAudit(c, {
        actorUserId: job.requested_by,
        action: ADMIN_AUDIT_ACTIONS.ACCOUNT_DELETE_COMPLETED,
        targetUserId: userId,
        newValue: final,
      });
    });
  }

  /** Releases the lease (no error), optionally counting a failed Drive run. @param {any} job @param {boolean} driveFailed */
  const defer = (job, driveFailed) =>
    withAccountDeletion(pool, (c) =>
      c.query(
        `update account_deletions set lease_expires_at = null,
                drive_failures = drive_failures + $3::int where id = $1 and attempts = $2`,
        [job.id, job.attempts, driveFailed ? 1 : 0],
      ),
    );

  /** Ends a job whose account became protected (owner or admin): cancelled, audited, never purged. @param {any} job @param {string} userId */
  const cancelProtected = (job, userId) =>
    withAccountDeletion(pool, async (c) => {
      const up = await c.query(
        `update account_deletions set state = 'cancelled', finished_at = $3::timestamptz, cancelled_by = $4,
                lease_expires_at = null where id = $1 and attempts = $2 and state = 'purging' returning purge_after`,
        [job.id, job.attempts, nowIso(), job.requested_by],
      );
      if (!up.rows[0]) return;
      await recordAudit(c, {
        actorUserId: job.requested_by,
        action: ADMIN_AUDIT_ACTIONS.ACCOUNT_DELETE_CANCELLED,
        targetUserId: userId,
        oldValue: { purgeAfter: iso(up.rows[0].purge_after) },
        newValue: { reason: "protected" },
      });
    });

  /** @param {any} job @returns {Promise<"done" | "deferred">} */
  async function process(job) {
    const userId = job.user_id;
    await onStep?.("claimed");
    if (busy(userId) > 0) {
      await defer(job, false);
      note(job.id, "run", "busy");
      return "deferred";
    }
    const pending = await withAccountPurge(pool, userId, (c) =>
      c.query(
        "select 1 from tryon_renders where user_id = $1 and state = 'pending' and claim_expires_at > $2::timestamptz",
        [userId, nowIso()],
      ),
    );
    if (pending.rowCount) {
      await defer(job, false);
      note(job.id, "run", "render_pending");
      return "deferred";
    }
    if (!drive) {
      await defer(job, false);
      note(job.id, "run", "drive_not_configured");
      return "deferred";
    }
    const target = await withAccountDeletion(pool, (c) => readDeletionTarget(c, userId), {
      readOnly: true,
    });
    if (
      protectedReason({
        userId,
        actorUserId: "",
        origin: "admin",
        ownerSub: ownerSub ?? null,
        adminRole: target?.adminRole ?? false,
      })
    ) {
      await cancelProtected(job, userId);
      note(job.id, "run", "protected");
      return "deferred";
    }
    const drv = await drivePass(drive, userId);
    if (drv.failed > 0 && job.drive_failures + 1 < DRIVE_MAX_FAILED_RUNS) {
      await defer(job, true);
      note(job.id, "run", "drive_failed");
      return "deferred";
    }
    await onStep?.("drive_done");
    await purge(job, userId, drv);
    note(job.id, "run", drv.failed > 0 ? "done_with_leftovers" : "done");
    return "done";
  }

  return {
    /**
     * @param {string} userId @param {{ actorUserId: string, origin: "admin" | "self" }} o
     */
    async preview(userId, { actorUserId, origin }) {
      need(userId, "userId");
      need(actorUserId, "actorUserId");
      if (origin !== "admin" && origin !== "self") throw new Error("origin invalid");
      if (!accountStore) throw new Error("no account store");
      const found = await accountStore.getAccount({ userId, photoCap });
      if (!found) return null;
      const { account } = found;
      const { target, job } = await withAccountDeletion(
        pool,
        async (c) => ({
          target: await readDeletionTarget(c, userId),
          job: (
            await c.query(
              "select * from account_deletions where user_id = $1 order by id desc limit 1",
              [userId],
            )
          ).rows[0],
        }),
        { readOnly: true },
      );
      if (!target) return null;
      return {
        account,
        protected: protectedReason({
          userId,
          actorUserId,
          origin,
          ownerSub: ownerSub ?? null,
          adminRole: target.adminRole,
        }),
        confirmIdentifier: confirmIdentifier(target.email, userId),
        job: job ? toDeletionStatus(job) : null,
      };
    },

    /**
     * @param {string} userId @param {{ actorUserId: string, origin: "admin" | "self", confirm: unknown }} o
     * @returns {Promise<{ status: "scheduled", purgeAfter: string } | { status: "already_scheduled", state: string, purgeAfter: string }
     *   | { status: "protected", reason: "owner" | "self" | "admin" } | { status: "confirm_mismatch" } | { status: "not_found" }>}
     */
    async schedule(userId, { actorUserId, origin, confirm }) {
      need(userId, "userId");
      need(actorUserId, "actorUserId");
      if (origin !== "admin" && origin !== "self") throw new Error("origin invalid");
      const early = protectedReason({
        userId,
        actorUserId,
        origin,
        ownerSub: ownerSub ?? null,
        adminRole: false,
      });
      if (early) return { status: "protected", reason: early };
      const at = nowIso();
      const result = await withAccountDeletion(pool, async (c) => {
        await lockAccount(c, userId);
        const target = await readDeletionTarget(c, userId);
        if (!target) return /** @type {const} */ ({ status: "not_found" });
        if (target.adminRole)
          return /** @type {const} */ ({ status: "protected", reason: "admin" });
        if (!confirmationMatches(confirm, target.email, userId)) {
          return /** @type {const} */ ({ status: "confirm_mismatch" });
        }
        const ins = await c.query(
          `insert into account_deletions (user_id, requested_by, scheduled_at, purge_after)
           values ($1, $2, $3::timestamptz, $3::timestamptz + interval '${GRACE_HOURS} hours')
           on conflict (user_id) where state in ('scheduled', 'purging') do nothing returning purge_after`,
          [userId, actorUserId, at],
        );
        if (!ins.rows[0]) {
          const cur = (
            await c.query(
              "select state, purge_after from account_deletions where user_id = $1 and state in ('scheduled', 'purging')",
              [userId],
            )
          ).rows[0];
          if (!cur) throw new Error("job vanished");
          return /** @type {const} */ ({
            status: "already_scheduled",
            state: cur.state,
            purgeAfter: iso(cur.purge_after),
          });
        }
        const purgeAfter = iso(ins.rows[0].purge_after);
        await recordAudit(c, {
          actorUserId,
          action: ADMIN_AUDIT_ACTIONS.ACCOUNT_DELETE_SCHEDULED,
          targetUserId: userId,
          newValue: { purgeAfter },
        });
        return /** @type {const} */ ({ status: "scheduled", purgeAfter });
      });
      note(undefined, "schedule", result.status);
      return result;
    },

    /** @param {string} userId @param {{ actorUserId: string }} o @returns {Promise<{ status: "cancelled" | "not_scheduled" | "too_late" }>} */
    async cancel(userId, { actorUserId }) {
      need(userId, "userId");
      need(actorUserId, "actorUserId");
      const at = nowIso();
      const result = await withAccountDeletion(pool, async (c) => {
        const up = await c.query(
          `update account_deletions set state = 'cancelled', finished_at = $2::timestamptz, cancelled_by = $3
            where user_id = $1 and state = 'scheduled' returning purge_after`,
          [userId, at, actorUserId],
        );
        if (up.rows[0]) {
          await recordAudit(c, {
            actorUserId,
            action: ADMIN_AUDIT_ACTIONS.ACCOUNT_DELETE_CANCELLED,
            targetUserId: userId,
            oldValue: { purgeAfter: iso(up.rows[0].purge_after) },
          });
          return /** @type {const} */ ({ status: "cancelled" });
        }
        const cur = await c.query(
          "select state from account_deletions where user_id = $1 and state in ('scheduled', 'purging')",
          [userId],
        );
        return cur.rows[0]?.state === "purging"
          ? /** @type {const} */ ({ status: "too_late" })
          : /** @type {const} */ ({ status: "not_scheduled" });
      });
      note(undefined, "cancel", result.status);
      return result;
    },

    /** @param {string} userId @returns {Promise<DeletionStatus | null>} */
    async status(userId) {
      need(userId, "userId");
      const row = await withAccountDeletion(
        pool,
        async (c) =>
          (
            await c.query(
              "select * from account_deletions where user_id = $1 order by id desc limit 1",
              [userId],
            )
          ).rows[0],
        { readOnly: true },
      );
      return row ? toDeletionStatus(row) : null;
    },

    /** @param {string} userId */
    async isWriteBlocked(userId) {
      need(userId, "userId");
      return withAccountDeletion(
        pool,
        async (c) =>
          (
            await c.query(
              "select exists (select 1 from account_deletions where user_id = $1 and state in ('scheduled', 'purging')) as blocked",
              [userId],
            )
          ).rows[0].blocked === true,
        { readOnly: true },
      );
    },

    /** @param {{ limit?: number }} [o] @returns {Promise<{ done: number, deferred: number, failed: number }>} */
    async runDue({ limit = 5 } = {}) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 20)
        throw new Error("limit out of range");
      const out = { done: 0, deferred: 0, failed: 0 };
      /** Jobs deferred in this call are not claimed again until the next one. @type {string[]} */
      const skip = [];
      for (let i = 0; i < limit; i++) {
        const at = nowIso();
        const job = await withAccountDeletion(
          pool,
          async (c) =>
            (
              await c.query(
                `update account_deletions set state = 'purging', started_at = coalesce(started_at, $1::timestamptz),
                      lease_expires_at = $1::timestamptz + interval '${LEASE_MINUTES} minutes', attempts = attempts + 1
                where id = (select id from account_deletions where state in ('scheduled', 'purging')
                              and purge_after <= $1::timestamptz and id <> all($2::bigint[])
                              and (lease_expires_at is null or lease_expires_at < $1::timestamptz)
                            order by purge_after limit 1 for update skip locked)
            returning id, user_id, requested_by, attempts, drive_failures`,
                [at, skip],
              )
            ).rows[0],
        );
        if (!job) break;
        try {
          const r = await process(job);
          out[r]++;
          if (r === "deferred") skip.push(job.id);
        } catch (err) {
          out.failed++;
          note(job.id, "run", /** @type {any} */ (err)?.code ?? "error");
        }
      }
      return out;
    },

    /** Counts for the CLI dry run. @returns {Promise<{ due: number, purging: number }>} */
    async dueCounts() {
      const at = nowIso();
      const r = await withAccountDeletion(
        pool,
        (c) =>
          c.query(
            `select count(*) filter (where purge_after <= $1::timestamptz)::int as due,
                    count(*) filter (where state = 'purging')::int as purging
               from account_deletions where state in ('scheduled', 'purging')`,
            [at],
          ),
        { readOnly: true },
      );
      return { due: r.rows[0].due, purging: r.rows[0].purging };
    },
  };
}

/**
 * Runs `engine.runDue` after `firstDelayMs`, then every `intervalMs`; errors are logged by code only.
 * @param {{ engine: { runDue(o?: { limit?: number }): Promise<{ done: number, deferred: number, failed: number }> },
 *   log: (entry: Record<string, unknown>) => void, intervalMs?: number, firstDelayMs?: number,
 *   setTimeout?: typeof globalThis.setTimeout, clearTimeout?: typeof globalThis.clearTimeout }} o
 * @returns {() => Promise<void>} stop: clears the timer and awaits a run in progress
 */
export function startAccountDeletionTimer({
  engine,
  log,
  intervalMs = 600_000,
  firstDelayMs = 60_000,
  setTimeout: st = globalThis.setTimeout,
  clearTimeout: ct = globalThis.clearTimeout,
}) {
  /** @type {any} */
  let timer = null;
  /** @type {Promise<void> | null} */
  let running = null;
  let stopped = false;
  /** @param {number} ms */
  const arm = (ms) => {
    if (stopped) return;
    timer = st(tick, ms);
    timer?.unref?.();
  };
  async function tick() {
    timer = null;
    if (!running) {
      running = (async () => {
        try {
          const r = await engine.runDue({});
          if (r.done + r.deferred + r.failed > 0) {
            log({ event: "account_deletion_runner", code: "ran", ...r });
          }
        } catch (err) {
          log({
            event: "account_deletion_runner",
            code: /** @type {any} */ (err)?.code ?? "error",
          });
        }
      })();
      await running;
      running = null;
    }
    arm(intervalMs);
  }
  log({ event: "account_deletion_runner", code: "started" });
  arm(firstDelayMs);
  return async () => {
    stopped = true;
    if (timer) ct(timer);
    timer = null;
    await running;
  };
}
