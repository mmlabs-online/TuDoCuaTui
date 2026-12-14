// @vitest-environment node
// Account deletion runner (F-1204.1) against real Postgres (NOSUPERUSER owner role) and an in-memory Drive fake.
import { randomBytes } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAccountStore, tryLockAccount } from "./accounts.js";
import { createAccountDeletion } from "./accountDeletion.js";
import { createCreditAdmin } from "./ai/creditAdmin.js";
import { createCreditLedger } from "./ai/credits.js";
import { importKek } from "./ai/crypto.js";
import { completeRender } from "./ai/renders.js";
import { createApp } from "./app.js";
import { createPool } from "./db.js";
import { renderFilesQuery, taggedFilesQuery, userFolderQuery } from "./drive.js";
import { runMigrations } from "./migrator.js";
import { headerAuth, OWNER_A, OWNER_B, OWNER_C } from "./test/auth.js";
import { rowCounts, seedUser, USER_TABLES, type Seed } from "./test/deletionSeed.js";
import { createTestDb, dbAvailable, type TestDb } from "./test/pg.js";

const realDir = path.resolve(import.meta.dirname, "../db/migrations");
// Anchored to the real time: the insert guard compares scheduled_at with the DB clock (5 min).
let T0 = Math.floor(Date.now() / 1000) * 1000;
let PURGE_AT = T0 + 168 * 3_600_000;
const ROOT = "rootfolder0123456789";
const ORPHAN = "orphanFileA00000001";
const MISSING = "missingFile00000001";

type Node = { id: string; parent: string; folder: boolean; props: Record<string, string> };

/** In-memory Drive: answers the exact query builders of drive.js, records deletes, can fail ids, never deletes a folder. */
function fakeDrive(guardUser: string | null) {
  const nodes = new Map<string, Node>();
  const deletes: string[] = [];
  const failIds = new Set<string>();
  const violations: string[] = [];
  const add = (id: string, parent: string, props: Record<string, string>, folder = false) =>
    nodes.set(id, { id, parent, folder, props });
  const drive = {
    rootFolderId: ROOT,
    async listFiles({ q }: { q: string; pageToken?: string }) {
      const files = (pred: (n: Node) => boolean) => ({
        files: [...nodes.values()]
          .filter(pred)
          .map((n) => ({ id: n.id, createdTime: null, appProperties: n.props })),
        nextPageToken: undefined,
      });
      const folderUser = /key='userId' and value='([^']+)'/.exec(q)?.[1];
      if (folderUser && q === userFolderQuery(ROOT, folderUser)) {
        return files((n) => n.folder && n.parent === ROOT && n.props.userId === folderUser);
      }
      for (const n of nodes.values()) {
        if (!n.folder) continue;
        if (q === taggedFilesQuery(n.id)) {
          return files((x) => !x.folder && x.parent === n.id && x.props.app === "tudo");
        }
        if (q === renderFilesQuery(n.id)) {
          return files((x) => !x.folder && x.parent === n.id && x.props.app === "tudo-render");
        }
      }
      throw new Error("unexpected query");
    },
    async deleteFile(id: string) {
      deletes.push(id);
      const n = nodes.get(id);
      if (n?.folder) {
        violations.push("folder");
        throw new Error("folder delete");
      }
      if (n && guardUser !== null && n.props.userId !== guardUser) {
        violations.push(id);
        throw new Error("foreign delete");
      }
      if (failIds.has(id)) throw Object.assign(new Error("fail"), { code: "drive_http_error" });
      nodes.delete(id);
    },
  };
  return { drive, nodes, deletes, failIds, violations, add };
}

describe.skipIf(!dbAvailable)("account deletion runner (real Postgres, Drive fake)", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let admin: ReturnType<typeof createPool>;
  let clock = T0;
  let busy = 0;
  let hook: ((step: string) => void | Promise<void>) | undefined;
  let logs: Record<string, unknown>[] = [];
  let fd: ReturnType<typeof fakeDrive>;
  let A: Seed;
  let B: Seed;
  let auditMark = "0";
  const store = () => createAccountStore(pool, { now: () => clock });
  const engine = () =>
    createAccountDeletion({
      pool,
      drive: fd.drive as never,
      accountStore: store(),
      ownerSub: null,
      photoCap: () => 500,
      busy: () => busy,
      now: () => clock,
      log: (e) => logs.push(e),
      onStep: (s) => hook?.(s),
    });
  const job = async () =>
    (
      await admin.query("select * from account_deletions where user_id = $1 order by id", [
        A.userId,
      ])
    ).rows[0];
  const completedAudit = async () =>
    (
      await admin.query(
        "select actor_user_id, target_user_id, new_value from admin_audit where id > $1 and action = 'account.delete_completed'",
        [auditMark],
      )
    ).rows;

  /** Seeds A and B (rows + Drive files); schedules A at T0 and moves the clock to its deadline. */
  async function setup() {
    A = await seedUser(admin, OWNER_B, 1);
    B = await seedUser(admin, OWNER_C, 2);
    await admin.query(
      "insert into item_photos (user_id, item_id, drive_file_id) values ($1, $2, $3)",
      [A.userId, A.itemId, MISSING],
    );
    fd = fakeDrive(A.userId);
    for (const [u, s] of [
      [A.userId, A],
      [B.userId, B],
    ] as const) {
      const folder = `folder${s.photoDriveId}`;
      fd.add(folder, ROOT, { app: "tudo-folder", userId: u }, true);
      fd.add(s.photoDriveId, folder, { app: "tudo", userId: u });
      fd.add(s.renderDriveId, ROOT, { app: "tudo-render", userId: u }); // legacy root file
    }
    fd.add(ORPHAN, `folder${A.photoDriveId}`, { app: "tudo", userId: A.userId });
    fd.add("foreignInA0000000001", `folder${A.photoDriveId}`, { app: "tudo", userId: B.userId });
    await engine().schedule(A.userId, {
      actorUserId: OWNER_A,
      origin: "admin",
      confirm: A.email,
    });
    clock = PURGE_AT;
  }
  const snapshot = async () => ({
    a: await rowCounts(admin, A.userId),
    b: await rowCounts(admin, B.userId),
    state: (await job()).state,
    counts: (await job()).counts,
    drive: [...fd.nodes.keys()].sort(),
    completed: (await completedAudit()).length,
  });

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
    T0 = Math.floor(Date.now() / 1000) * 1000;
    PURGE_AT = T0 + 168 * 3_600_000;
    clock = T0;
    busy = 0;
    hook = undefined;
    logs = [];
    await admin.query(
      "truncate accounts, items, item_photos, tryon_renders, credit_ops, credit_grants, ai_settings, suggest_cache, locations, ai_spend_ops, account_deletions cascade",
    );
    auditMark = (await admin.query("select coalesce(max(id), 0)::text m from admin_audit")).rows[0]
      .m;
    await setup();
  });

  it("runDue one ms before purgeAfter claims nothing; at purgeAfter it claims (state purging, started_at, attempts 1, lease = now + 15 min)", async () => {
    clock = PURGE_AT - 1;
    expect(await engine().runDue({})).toEqual({ done: 0, deferred: 0, failed: 0 });
    expect((await job()).state).toBe("scheduled");
    clock = PURGE_AT;
    hook = (s) => {
      if (s === "claimed") throw new Error("crash");
    };
    expect(await engine().runDue({})).toEqual({ done: 0, deferred: 0, failed: 1 });
    const j = await job();
    expect(j).toMatchObject({ state: "purging", attempts: 1 });
    expect(new Date(j.started_at).getTime()).toBe(PURGE_AT);
    expect(new Date(j.lease_expires_at).getTime()).toBe(PURGE_AT + 15 * 60_000);
  });

  it("re-checks protection at purge time: admin_role set during the grace, or A became the owner -> deferred protected, nothing deleted", async () => {
    const { state: _s, counts: _c, ...before } = await snapshot();
    const same = async () => {
      const { state: _s2, counts: _c2, ...now } = await snapshot();
      expect(now).toEqual(before);
    };
    const latest = async () =>
      (
        await admin.query(
          "select state, cancelled_by, finished_at from account_deletions where user_id = $1 order by id desc limit 1",
          [A.userId],
        )
      ).rows[0];
    const cancelledAudit = async () =>
      (
        await admin.query(
          "select actor_user_id, new_value from admin_audit where id > $1 and action = 'account.delete_cancelled' and target_user_id = $2",
          [auditMark, A.userId],
        )
      ).rows;
    const expectEnded = async (e: ReturnType<typeof engine>, n: number) => {
      await same();
      expect(await latest()).toMatchObject({ state: "cancelled", cancelled_by: OWNER_A });
      expect((await latest()).finished_at).not.toBeNull();
      expect(await e.isWriteBlocked(A.userId)).toBe(false);
      const rows = await cancelledAudit();
      expect(rows).toHaveLength(n);
      expect(rows[n - 1]).toMatchObject({
        actor_user_id: OWNER_A,
        new_value: { reason: "protected" },
      });
    };
    await admin.query("update accounts set admin_role = true where user_id = $1", [A.userId]);
    expect(await engine().runDue({})).toEqual({ done: 0, deferred: 1, failed: 0 });
    await expectEnded(engine(), 1);
    await admin.query("update accounts set admin_role = false where user_id = $1", [A.userId]);
    await engine().schedule(A.userId, { actorUserId: OWNER_A, origin: "admin", confirm: A.email });
    clock += 168 * 3_600_000;
    const owner = createAccountDeletion({
      pool,
      drive: fd.drive as never,
      accountStore: store(),
      ownerSub: A.userId,
      photoCap: () => 500,
      busy: () => 0,
      now: () => clock,
      log: (e) => logs.push(e),
    });
    expect(await owner.runDue({})).toEqual({ done: 0, deferred: 1, failed: 0 });
    await expectEnded(owner, 2);
    expect(logs.some((l) => l.code === "protected")).toBe(true);
  });

  it("purge: every public table with a user_id column has 0 rows for A; no Drive file of A; folder kept; counts; one completed audit row", async () => {
    const bBefore = await rowCounts(admin, B.userId);
    expect(await engine().runDue({})).toEqual({ done: 1, deferred: 0, failed: 0 });
    const tables = (
      await admin.query(
        `select c.table_name from information_schema.columns c
           join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
          where c.table_schema = 'public' and c.column_name = 'user_id' and t.table_type = 'BASE TABLE'
            and c.table_name not in ('account_deletions')`,
      )
    ).rows.map((r) => r.table_name as string);
    expect(tables.sort()).toEqual([...USER_TABLES].sort());
    for (const t of tables) {
      expect(
        (await admin.query(`select 1 from ${t} where user_id = $1`, [A.userId])).rowCount,
        t,
      ).toBe(0);
    }
    expect(await rowCounts(admin, B.userId)).toEqual(bBefore);
    const left = [...fd.nodes.values()].filter((n) => n.props.userId === A.userId);
    expect(left.map((n) => n.id)).toEqual([`folder${A.photoDriveId}`]);
    expect(fd.violations).toEqual([]);
    const counts = {
      items: 1,
      photos: 2,
      wearLogs: 1,
      locations: 1,
      renders: 1,
      suggestCache: 1,
      aiSettings: 1,
      creditOps: 1,
      creditGrants: 1,
      accounts: 1,
      driveDeleted: 4, // photo, 404 reference, legacy root render, orphan found by tag
      driveLeftovers: 0,
    };
    const j = await job();
    expect(j).toMatchObject({ state: "done", counts, lease_expires_at: null });
    expect(j.finished_at).not.toBeNull();
    expect(await completedAudit()).toEqual([
      { actor_user_id: OWNER_A, target_user_id: A.userId, new_value: counts },
    ]);
  });

  it("Drive delete fails: 4 runs deferred (drive_failures + 1 each, no row deleted); the 5th completes with driveLeftovers 1; the file keeps its tags and has no DB row", async () => {
    fd.failIds.add(ORPHAN);
    const before = await rowCounts(admin, A.userId);
    for (let i = 1; i <= 4; i++) {
      expect(await engine().runDue({})).toEqual({ done: 0, deferred: 1, failed: 0 });
      expect((await job()).drive_failures).toBe(i);
      expect(await rowCounts(admin, A.userId)).toEqual(before);
    }
    expect(await engine().runDue({})).toEqual({ done: 1, deferred: 0, failed: 0 });
    expect((await job()).counts).toMatchObject({ driveLeftovers: 1, driveDeleted: 3 });
    expect(fd.nodes.get(ORPHAN)?.props).toEqual({ app: "tudo", userId: A.userId });
    const refs = await admin.query(
      "select 1 from item_photos where drive_file_id = $1 union all select 1 from tryon_renders where drive_file_id = $1",
      [ORPHAN],
    );
    expect(refs.rowCount).toBe(0);
  });

  it("two users: B's rows and Drive files are unchanged; the fake throws on any non-A delete and it never did", async () => {
    const bRows = await rowCounts(admin, B.userId);
    const bFiles = [...fd.nodes.values()]
      .filter((n) => n.props.userId === B.userId)
      .map((n) => n.id);
    await engine().runDue({});
    expect(await rowCounts(admin, B.userId)).toEqual(bRows);
    for (const id of bFiles) expect(fd.nodes.has(id), id).toBe(true);
    expect(fd.violations).toEqual([]);
    expect(fd.deletes.every((id) => !bFiles.includes(id))).toBe(true);
  });

  describe("crash and re-run", () => {
    it.each(["claimed", "drive_done", "purge_deleted"])(
      "crash at %s: re-run after the lease expires reaches the uninterrupted final state; one more run changes nothing",
      async (step) => {
        // reference: an uninterrupted run on identical data
        await engine().runDue({});
        const reference = await snapshot();
        await admin.query(
          "truncate accounts, items, item_photos, tryon_renders, credit_ops, credit_grants, ai_settings, suggest_cache, locations, account_deletions cascade",
        );
        clock = T0;
        auditMark = (await admin.query("select max(id)::text m from admin_audit")).rows[0].m;
        await setup();

        hook = (s) => {
          if (s === step) throw new Error("crash");
        };
        expect(await engine().runDue({})).toEqual({ done: 0, deferred: 0, failed: 1 });
        if (step === "purge_deleted") expect((await rowCounts(admin, A.userId)).items).toBe(1);
        hook = undefined;
        expect(await engine().runDue({})).toEqual({ done: 0, deferred: 0, failed: 0 }); // lease still live
        clock += 16 * 60_000;
        expect(await engine().runDue({})).toEqual({ done: 1, deferred: 0, failed: 0 });
        const after = await snapshot();
        expect(after.a).toEqual(reference.a);
        expect(after.b).toEqual(reference.b);
        expect(after.drive).toEqual(reference.drive);
        expect(after.completed).toBe(1);
        expect(after.counts).toMatchObject({
          ...reference.counts,
          driveDeleted: expect.any(Number),
        });

        const calls = fd.deletes.length;
        expect(await engine().runDue({})).toEqual({ done: 0, deferred: 0, failed: 0 });
        expect(fd.deletes.length).toBe(calls);
        expect(await snapshot()).toEqual(after);
      },
    );

    it("a runner whose attempts no longer match the row aborts the purge transaction without changes", async () => {
      hook = async (s) => {
        if (s === "drive_done")
          await admin.query("update account_deletions set attempts = attempts + 1");
      };
      const before = await rowCounts(admin, A.userId);
      expect(await engine().runDue({})).toEqual({ done: 0, deferred: 0, failed: 1 });
      expect(await rowCounts(admin, A.userId)).toEqual(before);
      expect((await job()).state).toBe("purging");
      expect(await completedAudit()).toEqual([]);
    });
  });

  describe("in-flight work: wait, not refuse", () => {
    it("busy(A) > 0 -> deferred, lease cleared, no Drive call, no row deleted; busy 0 -> done", async () => {
      busy = 1;
      const before = await rowCounts(admin, A.userId);
      expect(await engine().runDue({})).toEqual({ done: 0, deferred: 1, failed: 0 });
      expect(fd.deletes).toEqual([]);
      expect(await rowCounts(admin, A.userId)).toEqual(before);
      expect(await job()).toMatchObject({ state: "purging", lease_expires_at: null });
      busy = 0;
      expect(await engine().runDue({})).toEqual({ done: 1, deferred: 0, failed: 0 });
    });

    it("a pending render with a live claim -> deferred; after claim_expires_at -> done and the row is deleted with the rest", async () => {
      await admin.query(
        `insert into tryon_renders (user_id, cache_key, state, photo_ids, character_ref_id, style_version, model, claim_expires_at)
         values ($1, $2, 'pending', array[gen_random_uuid()], 'c1', 1, 'm', $3)`,
        [A.userId, "f".repeat(64), new Date(PURGE_AT + 60_000)],
      );
      expect(await engine().runDue({})).toEqual({ done: 0, deferred: 1, failed: 0 });
      expect(fd.deletes).toEqual([]);
      clock = PURGE_AT + 120_000;
      expect(await engine().runDue({})).toEqual({ done: 1, deferred: 0, failed: 0 });
      expect((await rowCounts(admin, A.userId)).tryon_renders).toBe(0);
    });

    it("completeRender after the purge returns null; settling a purged credit op is a no-op", async () => {
      const r = await admin.query(
        `insert into tryon_renders (user_id, cache_key, state, photo_ids, character_ref_id, style_version, model, claim_expires_at)
         values ($1, $2, 'pending', array[gen_random_uuid()], 'c1', 1, 'm', $3) returning id`,
        [A.userId, "e".repeat(64), new Date(PURGE_AT - 60_000)],
      );
      await engine().runDue({});
      expect(
        await completeRender(pool as never, A.userId, r.rows[0].id, {
          driveFileId: "lateRenderFile00001",
          bytes: 100,
          mimeType: "image/webp",
        }),
      ).toBeNull();
      const res = await createCreditLedger(pool, { now: () => clock }).commit(A.userId, "k1", {});
      expect(res.status).toBe("not_found");
    });
  });

  it("the purge transaction holds the account lock (touch's try-lock fails) and the job is still purging until the commit; the gate is open after", async () => {
    const e = engine();
    let during: boolean | undefined;
    let blocked: string | undefined;
    hook = async (s) => {
      if (s !== "purge_deleted") return;
      // Raw admin connections: the in-process transaction guard would reject touch()/isWriteBlocked() here.
      const c = await admin.connect();
      try {
        await c.query("begin");
        during = await tryLockAccount(c, A.userId);
        await c.query("rollback");
      } finally {
        c.release();
      }
      blocked = (await job()).state;
    };
    expect(await e.runDue({})).toEqual({ done: 1, deferred: 0, failed: 0 });
    expect(during).toBe(false);
    expect(blocked).toBe("purging");
    expect(await e.isWriteBlocked(A.userId)).toBe(false);
  });

  it("a schedule after a done job creates a second job; it purges again", async () => {
    await engine().runDue({});
    await seedUser(admin, A.userId, 1);
    clock = T0 + 10 * 86_400_000;
    expect(
      await engine().schedule(A.userId, {
        actorUserId: OWNER_A,
        origin: "admin",
        confirm: A.email,
      }),
    ).toMatchObject({ status: "scheduled" });
    clock += 168 * 3_600_000;
    expect(await engine().runDue({})).toEqual({ done: 1, deferred: 0, failed: 0 });
    expect(
      (
        await admin.query("select state from account_deletions where user_id = $1 order by id", [
          A.userId,
        ])
      ).rows,
    ).toEqual([{ state: "done" }, { state: "done" }]);
    expect((await rowCounts(admin, A.userId)).items).toBe(0);
  });

  it("OQ-32: ai_spend_ops count and sum are unchanged, admin_audit rows targeting A remain", async () => {
    await admin.query(
      `insert into ai_spend_ops (period, provider, model, kind, price_version, estimate_micro_usd, state)
       values ('2026-12', 'claude', 'claude-haiku-5-5', 'suggest', '2026-11-22', 1500, 'reserved'),
              ('2026-12', 'claude', 'claude-haiku-5-5', 'suggest', '2026-11-22', 700, 'reserved')`,
    );
    const spend = async () =>
      (
        await admin.query(
          "select count(*)::int n, sum(estimate_micro_usd)::int s from ai_spend_ops",
        )
      ).rows[0];
    const before = await spend();
    const audit = async () =>
      (
        await admin.query("select count(*)::int n from admin_audit where target_user_id = $1", [
          A.userId,
        ])
      ).rows[0].n;
    const a0 = await audit();
    await engine().runDue({});
    expect(await spend()).toEqual(before);
    expect(await audit()).toBe(a0 + 1);
  });

  it("log lines of a run carry only event, job number, action, code (no user id, email or Drive id)", async () => {
    fd.failIds.add(ORPHAN);
    await engine().runDue({});
    fd.failIds.clear();
    await engine().runDue({});
    expect(logs.length).toBeGreaterThan(1);
    for (const l of logs) {
      expect(Object.keys(l).every((k) => ["event", "job", "action", "code"].includes(k))).toBe(
        true,
      );
    }
    const text = JSON.stringify(logs);
    for (const secret of [A.userId, A.email, A.photoDriveId, A.renderDriveId, ORPHAN, A.itemName]) {
      expect(text).not.toContain(secret);
    }
    const done = (await completedAudit())[0];
    expect(JSON.stringify(done.new_value)).not.toContain(A.email);
  });

  describe("re-join through the API", () => {
    let server: http.Server;
    let base: string;
    beforeAll(async () => {
      const kek = await importKek(randomBytes(32).toString("base64"));
      server = http.createServer(
        createApp({
          pool: pool as never,
          ai: { kek } as never,
          distDir: "/nonexistent",
          auth: headerAuth(),
          log: () => {},
        }),
      );
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(async () => {
      server?.closeAllConnections();
      await new Promise((r) => server?.close(r));
    });

    it("after the purge /api/auth/me creates a new account, credits welcome is pending, items are empty, the admin pending list has A, writes work", async () => {
      await engine().runDue({});
      expect((await rowCounts(admin, A.userId)).accounts).toBe(0);
      const h = { "x-test-user": "b", "content-type": "application/json" };
      expect((await fetch(`${base}/api/auth/me`, { headers: h })).status).toBe(200);
      const acc = await admin.query(
        "select first_seen_on::text f from accounts where user_id = $1",
        [A.userId],
      );
      expect(acc.rows).toHaveLength(1);
      expect(acc.rows[0].f).toBe(new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10));
      const credits = (await (await fetch(`${base}/api/ai/credits`, { headers: h })).json()) as any;
      expect(credits.credits.welcome).toBe("pending");
      expect(await (await fetch(`${base}/api/items`, { headers: h })).json()).toEqual({
        items: [],
      });
      const pending = await createCreditAdmin(pool, { now: () => Date.now() }).listPending();
      expect(pending.map((p) => p.userId)).toContain(A.userId);
      const put = await fetch(`${base}/api/items/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, {
        method: "PUT",
        headers: h,
        body: JSON.stringify({ name: "Áo mới" }),
      });
      expect(put.status).toBeLessThan(300);
    });
  });
});
