// @vitest-environment node
// Account deletion engine, scheduling side (F-1204.1) against real Postgres as the NOSUPERUSER owner role.
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAccountStore } from "./accounts.js";
import { createAccountDeletion } from "./accountDeletion.js";
import { createPool } from "./db.js";
import { runMigrations } from "./migrator.js";
import { OWNER_A, OWNER_B, OWNER_C, OWNER_D } from "./test/auth.js";
import { rowCounts, seedUser } from "./test/deletionSeed.js";
import { createTestDb, dbAvailable, type TestDb } from "./test/pg.js";

const realDir = path.resolve(import.meta.dirname, "../db/migrations");
const SET = "select set_config('tudo.maintenance', $1, true), set_config('app.user_id', $2, true)";
const nowMs = () => Math.floor(Date.now() / 1000) * 1000;
const H = 3_600_000;
const LETTERS = "abcdefab-abcd-4abc-8abc-abcdefabcdef";
const FORBIDDEN_KEY = /drive|file|url|thumb|photoId|itemId|name|brand|note|tag|location|prompt/i;

describe.skipIf(!dbAvailable)("account deletion: schedule, cancel, status (real Postgres)", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let admin: ReturnType<typeof createPool>;
  let base = nowMs();
  let clock = base;
  const at = (ms: number) => new Date(ms).toISOString();
  const engine = (ownerSub: string | null = OWNER_A) =>
    createAccountDeletion({
      pool,
      drive: null,
      accountStore: createAccountStore(pool, { now: () => clock }),
      ownerSub,
      photoCap: () => 500,
      now: () => clock,
    });
  const jobs = async (user = OWNER_B) =>
    (await admin.query("select * from account_deletions where user_id = $1 order by id", [user]))
      .rows;
  let auditMark = "0";
  const audit = async () =>
    (
      await admin.query(
        "select action, actor_user_id, target_user_id, old_value, new_value from admin_audit where id > $1 order by id",
        [auditMark],
      )
    ).rows;
  const sched = (
    confirm: unknown = "u1@example.com",
    actor = OWNER_C,
    origin: "admin" | "self" = "admin",
  ) => engine().schedule(OWNER_B, { actorUserId: actor, origin, confirm });

  async function asCtx(value: string, user: string, sql: string, params: unknown[] = []) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query(SET, [value, user]);
      return await c.query(sql, params);
    } finally {
      await c.query("rollback");
      c.release();
    }
  }
  const code = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: { code?: string }) => e.code,
    );

  beforeAll(async () => {
    db = await createTestDb({ owner: true });
    await runMigrations({ connectionString: db.url, dir: realDir });
    pool = createPool(db.url);
    admin = createPool(db.adminUrl);
  });
  afterAll(async () => {
    await pool?.end();
    await admin?.end();
    await db?.drop();
  });
  beforeEach(async () => {
    base = nowMs();
    clock = base;
    await admin.query(
      "truncate accounts, items, item_photos, tryon_renders, credit_ops, credit_grants, ai_settings, suggest_cache, locations cascade",
    );
    // admin_audit is append-only (guard triggers): each test reads only the rows after this mark.
    auditMark = (await admin.query("select coalesce(max(id), 0)::text m from admin_audit")).rows[0]
      .m;
    await admin.query("truncate account_deletions");
  });

  describe("schedule", () => {
    it("scheduled, purgeAfter = now + 168 h; requested_by = actor; one account.delete_scheduled row with target and { purgeAfter }", async () => {
      await seedUser(admin, OWNER_B, 1);
      expect(await sched(" U1@Example.COM ")).toEqual({
        status: "scheduled",
        purgeAfter: at(base + 168 * H),
      });
      const [job] = await jobs();
      expect(job).toMatchObject({ state: "scheduled", requested_by: OWNER_C, attempts: 0 });
      expect(new Date(job.scheduled_at).toISOString()).toBe(at(base));
      expect(await audit()).toEqual([
        {
          action: "account.delete_scheduled",
          actor_user_id: OWNER_C,
          target_user_id: OWNER_B,
          old_value: null,
          new_value: { purgeAfter: at(base + 168 * H) },
        },
      ]);
    });

    it("twice -> already_scheduled with the same purgeAfter, one job, one audit row", async () => {
      await seedUser(admin, OWNER_B, 1);
      await sched();
      clock += 3_600_000;
      expect(await sched()).toEqual({
        status: "already_scheduled",
        state: "scheduled",
        purgeAfter: at(base + 168 * H),
      });
      expect(await jobs()).toHaveLength(1);
      expect(await audit()).toHaveLength(1);
    });

    it("two schedules in parallel -> exactly one scheduled, one already_scheduled, one audit row", async () => {
      await seedUser(admin, OWNER_B, 1);
      const r = await Promise.all([sched(), sched()]);
      expect(r.map((x) => x.status).sort()).toEqual(["already_scheduled", "scheduled"]);
      expect(await jobs()).toHaveLength(1);
      expect(await audit()).toHaveLength(1);
    });

    it("refuses owner, self (origin admin), admin_role, wrong or empty confirm, unknown user; no job and no audit row", async () => {
      await seedUser(admin, OWNER_B, 1);
      await seedUser(admin, OWNER_D, 2, "admin@example.com");
      await admin.query("update accounts set admin_role = true where user_id = $1", [OWNER_D]);
      await seedUser(admin, OWNER_A, 3, "owner@example.com");
      const e = engine();
      expect(
        await e.schedule(OWNER_A, {
          actorUserId: OWNER_C,
          origin: "admin",
          confirm: "owner@example.com",
        }),
      ).toEqual({ status: "protected", reason: "owner" });
      expect(await sched("u1@example.com", OWNER_B)).toEqual({
        status: "protected",
        reason: "self",
      });
      expect(
        await e.schedule(OWNER_D, {
          actorUserId: OWNER_C,
          origin: "admin",
          confirm: "admin@example.com",
        }),
      ).toEqual({ status: "protected", reason: "admin" });
      for (const bad of ["nope@example.com", "", "   ", null, 5]) {
        expect(await sched(bad)).toEqual({ status: "confirm_mismatch" });
      }
      expect(
        await e.schedule("55555555-5555-4555-8555-555555555555", {
          actorUserId: OWNER_C,
          origin: "admin",
          confirm: "x@example.com",
        }),
      ).toEqual({ status: "not_found" });
      expect((await admin.query("select 1 from account_deletions")).rowCount).toBe(0);
      expect(await audit()).toEqual([]);
    });

    it("origin self: actor = target schedules (F-104 path); another actor throws", async () => {
      await seedUser(admin, OWNER_B, 1);
      expect(await sched("u1@example.com", OWNER_B, "self")).toMatchObject({ status: "scheduled" });
      await expect(sched("u1@example.com", OWNER_C, "self")).rejects.toThrow();
    });

    it("an account without an email is confirmed by its exact user id", async () => {
      await seedUser(admin, LETTERS, 1);
      await admin.query("update accounts set email = null");
      const go = (confirm: string) =>
        engine().schedule(LETTERS, { actorUserId: OWNER_C, origin: "admin", confirm });
      expect(await go(LETTERS.toUpperCase())).toEqual({ status: "confirm_mismatch" });
      expect(await go(LETTERS)).toMatchObject({ status: "scheduled" });
    });
  });

  describe("constraints", () => {
    it("guard trigger: insert with scheduled_at in the past -> 23514; update of user_id, requested_by, scheduled_at or purge_after -> 23514", async () => {
      expect(
        await code(
          admin.query(
            "insert into account_deletions (user_id, requested_by, scheduled_at, purge_after) values ($1, $1, now() - interval '1 hour', now() + interval '167 hours')",
            [OWNER_B],
          ),
        ),
      ).toBe("23514");
      await seedUser(admin, OWNER_B, 1);
      await sched();
      for (const set of [
        "user_id = requested_by",
        `requested_by = '${OWNER_B}'`,
        "scheduled_at = scheduled_at - interval '8 days', purge_after = purge_after - interval '8 days'",
      ]) {
        expect(
          await code(
            admin.query(`update account_deletions set ${set} where user_id = $1`, [OWNER_B]),
          ),
          set,
        ).toBe("23514");
      }
      expect(
        await code(
          admin.query("update account_deletions set attempts = 1 where user_id = $1", [OWNER_B]),
        ),
      ).toBeNull();
    });

    it("insert with purge_after = scheduled_at + 1 day -> check violation; update of a cancelled or done row -> 0 rows", async () => {
      expect(
        await code(
          admin.query(
            "insert into account_deletions (user_id, requested_by, scheduled_at, purge_after) values ($1, $1, now(), now() + interval '1 day')",
            [OWNER_B],
          ),
        ),
      ).toBe("23514");
      await seedUser(admin, OWNER_B, 1);
      await sched();
      await engine().cancel(OWNER_B, { actorUserId: OWNER_C });
      const r = await asCtx(
        "account-deletion",
        "",
        "update account_deletions set attempts = 9 where user_id = $1",
        [OWNER_B],
      );
      expect(r.rowCount).toBe(0);
    });
  });

  describe("cancel", () => {
    it("scheduled -> cancelled (finished_at, cancelled_by) + one audit row; repeat -> not_scheduled; never scheduled -> not_scheduled", async () => {
      await seedUser(admin, OWNER_B, 1);
      expect(await engine().cancel(OWNER_B, { actorUserId: OWNER_C })).toEqual({
        status: "not_scheduled",
      });
      await sched();
      clock += 1000;
      expect(await engine().cancel(OWNER_B, { actorUserId: OWNER_C })).toEqual({
        status: "cancelled",
      });
      const [job] = await jobs();
      expect(job).toMatchObject({ state: "cancelled", cancelled_by: OWNER_C });
      expect(new Date(job.finished_at).toISOString()).toBe(at(base + 1000));
      const rows = await audit();
      expect(rows).toHaveLength(2);
      expect(rows[1]).toMatchObject({
        action: "account.delete_cancelled",
        actor_user_id: OWNER_C,
        target_user_id: OWNER_B,
        old_value: { purgeAfter: at(base + 168 * H) },
      });
      expect(await engine().cancel(OWNER_B, { actorUserId: OWNER_C })).toEqual({
        status: "not_scheduled",
      });
      expect(await audit()).toHaveLength(2);
    });

    it("purging -> too_late, job unchanged", async () => {
      await seedUser(admin, OWNER_B, 1);
      await sched();
      await admin.query("update account_deletions set state = 'purging'");
      expect(await engine().cancel(OWNER_B, { actorUserId: OWNER_C })).toEqual({
        status: "too_late",
      });
      expect((await jobs())[0].state).toBe("purging");
      expect(await audit()).toHaveLength(1);
    });
  });

  describe("status and isWriteBlocked", () => {
    it("status: null when none; the latest job after cancel then re-schedule", async () => {
      await seedUser(admin, OWNER_B, 1);
      expect(await engine().status(OWNER_B)).toBeNull();
      await sched();
      await engine().cancel(OWNER_B, { actorUserId: OWNER_C });
      expect(await engine().status(OWNER_B)).toMatchObject({ state: "cancelled" });
      clock += 86_400_000;
      await sched();
      expect(await engine().status(OWNER_B)).toEqual({
        state: "scheduled",
        scheduledAt: at(base + 24 * H),
        purgeAfter: at(base + 192 * H),
        finishedAt: null,
        counts: null,
      });
    });

    it("isWriteBlocked: true for scheduled and purging, false for none, cancelled, done and for another user", async () => {
      await seedUser(admin, OWNER_B, 1);
      const e = engine();
      expect(await e.isWriteBlocked(OWNER_B)).toBe(false);
      await sched();
      expect(await e.isWriteBlocked(OWNER_B)).toBe(true);
      expect(await e.isWriteBlocked(OWNER_C)).toBe(false);
      await admin.query("update account_deletions set state = 'purging'");
      expect(await e.isWriteBlocked(OWNER_B)).toBe(true);
      await admin.query(
        "update account_deletions set state = 'done', finished_at = now(), counts = '{}'",
      );
      expect(await e.isWriteBlocked(OWNER_B)).toBe(false);
      await sched();
      await e.cancel(OWNER_B, { actorUserId: OWNER_C });
      expect(await e.isWriteBlocked(OWNER_B)).toBe(false);
    });
  });

  describe("preview", () => {
    it("account aggregates, protected reasons, confirmIdentifier, job; null for an unknown user", async () => {
      await seedUser(admin, OWNER_B, 1);
      const e = engine();
      const p = await e.preview(OWNER_B, { actorUserId: OWNER_C, origin: "admin" });
      expect(p).toMatchObject({
        account: {
          userId: OWNER_B,
          email: "u1@example.com",
          itemCount: 1,
          photoCount: 1,
          renderCount: 1,
        },
        protected: null,
        confirmIdentifier: "u1@example.com",
        job: null,
      });
      expect(await e.preview(OWNER_B, { actorUserId: OWNER_B, origin: "admin" })).toMatchObject({
        protected: "self",
      });
      expect(
        await engine(OWNER_B).preview(OWNER_B, { actorUserId: OWNER_C, origin: "admin" }),
      ).toMatchObject({ protected: "owner" });
      await admin.query("update accounts set admin_role = true, email = null");
      expect(await e.preview(OWNER_B, { actorUserId: OWNER_C, origin: "admin" })).toMatchObject({
        protected: "admin",
        confirmIdentifier: OWNER_B,
      });
      expect(
        await e.preview("55555555-5555-4555-8555-555555555555", {
          actorUserId: OWNER_C,
          origin: "admin",
        }),
      ).toBeNull();
    });
  });

  describe("row level security", () => {
    it("withUser(target/other) and every other maintenance value see 0 job rows and cannot insert or update; no context deletes a job row", async () => {
      await seedUser(admin, OWNER_B, 1);
      await sched();
      const insert =
        "insert into account_deletions (user_id, requested_by, scheduled_at, purge_after) values ($1, $1, now(), now() + interval '168 hours')";
      for (const [value, user] of [
        ["", OWNER_B],
        ["", OWNER_C],
        ["photo-sweep", ""],
        ["render-sweep", ""],
        ["admin-audit", ""],
        ["credit-admin", ""],
        ["account-admin", ""],
        ["account-touch", OWNER_B],
      ]) {
        expect((await asCtx(value, user, "select 1 from account_deletions")).rowCount).toBe(0);
        expect(await code(asCtx(value, user, insert, [OWNER_C]))).toBe("42501");
        expect(
          (await asCtx(value, user, "update account_deletions set attempts = 5")).rowCount,
        ).toBe(0);
      }
      expect((await asCtx("account-deletion", "", "delete from account_deletions")).rowCount).toBe(
        0,
      );
      expect(
        (await asCtx("account-deletion", OWNER_B, "delete from account_deletions")).rowCount,
      ).toBe(0);
      expect(await jobs()).toHaveLength(1);
    });

    it("purge policies: withAccountPurge deletes only the pinned user's accounts/credit rows; unpinned deletes 0; the user context deletes 0 credit rows", async () => {
      await seedUser(admin, OWNER_B, 1);
      await seedUser(admin, OWNER_C, 2);
      for (const t of ["accounts", "credit_grants", "credit_ops"]) {
        const sql = `delete from ${t} where true`;
        expect((await asCtx("account-deletion", OWNER_B, sql)).rowCount, t).toBe(1);
        expect((await asCtx("account-deletion", "", sql)).rowCount, t).toBe(0);
        if (t !== "accounts") expect((await asCtx("", OWNER_B, sql)).rowCount, t).toBe(0);
      }
      expect((await rowCounts(admin, OWNER_C)).credit_grants).toBe(1);
    });
  });

  describe("privacy", () => {
    it("results and audit rows contain none of the seeded ids, names or Drive ids; no forbidden key", async () => {
      const seed = await seedUser(admin, OWNER_B, 1);
      const e = engine();
      const out = [
        await e.preview(OWNER_B, { actorUserId: OWNER_C, origin: "admin" }),
        await sched(),
        await e.status(OWNER_B),
        await e.cancel(OWNER_B, { actorUserId: OWNER_C }),
      ];
      const forbidden = [
        seed.itemId,
        seed.itemName,
        seed.photoDriveId,
        seed.renderDriveId,
        seed.renderId,
        seed.locationName,
      ];
      const keys: string[] = [];
      const walk = (v: unknown) => {
        if (v && typeof v === "object") {
          for (const [k, x] of Object.entries(v)) {
            keys.push(k);
            walk(x);
          }
        }
      };
      walk(out);
      const json = JSON.stringify({ out, audit: await audit() });
      for (const f of forbidden) expect(json).not.toContain(f);
      expect(keys.filter((k) => FORBIDDEN_KEY.test(k))).toEqual([]);
    });
  });

  it("validation: a non-uuid or uppercase user id and a bad actor throw before any query", async () => {
    const calls: string[] = [];
    const e = createAccountDeletion({
      pool: {
        connect: async () => {
          calls.push("connect");
          throw new Error("no");
        },
      },
      drive: null,
      accountStore: null,
    });
    for (const bad of ["nope", LETTERS.toUpperCase(), ""]) {
      await expect(e.status(bad)).rejects.toThrow();
      await expect(e.isWriteBlocked(bad)).rejects.toThrow();
      await expect(e.cancel(bad, { actorUserId: OWNER_C })).rejects.toThrow();
    }
    await expect(e.cancel(OWNER_B, { actorUserId: "x" })).rejects.toThrow();
    await expect(
      e.schedule(OWNER_B, { actorUserId: "x", origin: "admin", confirm: "a" }),
    ).rejects.toThrow();
    for (const limit of [0, 21, 1.5]) await expect(e.runDue({ limit })).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});
