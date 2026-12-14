// @vitest-environment node
// accounts (F-1203.1, D61) against real Postgres, run as the NOSUPERUSER owner role so RLS and FORCE apply.
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ADMIN_ACCOUNT_FIELDS,
  createAccountStore,
  deleteAccountRow,
  lockAccount,
  readDeletionTarget,
} from "./accounts.js";
import { createCreditLedger } from "./ai/credits.js";
import {
  createPool,
  withAccountAdmin,
  withAccountDeletion,
  withAccountPurge,
  withUser,
} from "./db.js";
import { runMigrations } from "./migrator.js";
import { OWNER_A, OWNER_B } from "./test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "./test/pg.js";

const realDir = path.resolve(import.meta.dirname, "../db/migrations");
const U3 = "33333333-3333-4333-8333-333333333333";
const SET = "select set_config('tudo.maintenance', $1, true), set_config('app.user_id', $2, true)";
const T = (iso: string) => Date.parse(iso);
const hex = (n: number) => String(n).padStart(64, "0");
const photoCap = (u: string) => (u === OWNER_A ? null : 500);

describe.skipIf(!dbAvailable)("accounts (real Postgres, owner role)", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let admin: ReturnType<typeof createPool>;
  let clock = T("2026-12-14T03:00:00Z");
  const store = () => createAccountStore(pool, { now: () => clock });
  const rows = async () =>
    (
      await admin.query(
        "select user_id, email, first_seen_on::text f, last_active_on::text l, xmin::text x from accounts order by user_id",
      )
    ).rows as Record<string, string | null>[];
  const code = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: { code?: string }) => e.code,
    );

  /** Runs sql on the app pool in a transaction with maintenance `value` and app.user_id `user`. */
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
    clock = T("2026-12-14T03:00:00Z");
    await admin.query(
      "truncate accounts, items, item_photos, tryon_renders, credit_ops, credit_grants cascade",
    );
  });

  describe("touch", () => {
    it("creates the row (email, first_seen_on = last_active_on = UTC+7 today)", async () => {
      await store().touch(OWNER_B, "  b@example.com ");
      expect(await rows()).toMatchObject([
        { user_id: OWNER_B, email: "b@example.com", f: "2026-12-14", l: "2026-12-14" },
      ]);
    });

    it("twice the same day writes no new tuple (xmin unchanged)", async () => {
      await store().touch(OWNER_B, "b@example.com");
      const before = await rows();
      await store().touch(OWNER_B, "b@example.com");
      expect(await rows()).toEqual(before);
    });

    it("next day updates last_active_on only; an earlier clock never moves it back", async () => {
      await store().touch(OWNER_B, "b@example.com");
      clock = T("2026-12-15T03:00:00Z");
      await store().touch(OWNER_B, "b@example.com");
      expect(await rows()).toMatchObject([{ f: "2026-12-14", l: "2026-12-15" }]);
      clock = T("2026-12-10T03:00:00Z");
      await store().touch(OWNER_B, "b@example.com");
      expect(await rows()).toMatchObject([{ f: "2026-12-14", l: "2026-12-15" }]);
    });

    it("changed email updates; null email keeps the stored one; backfilled row (email null) gets the email", async () => {
      await store().touch(OWNER_B, "b@example.com");
      await store().touch(OWNER_B, "new@example.com");
      expect(await rows()).toMatchObject([{ email: "new@example.com" }]);
      await store().touch(OWNER_B, undefined);
      expect(await rows()).toMatchObject([{ email: "new@example.com" }]);
      await admin.query("update accounts set email = null, last_active_on = null");
      await store().touch(OWNER_B, "back@example.com");
      expect(await rows()).toMatchObject([{ email: "back@example.com", l: "2026-12-14" }]);
    });

    it("UTC vs UTC+7: now = 2026-12-14T17:30Z stores 2026-12-15", async () => {
      clock = T("2026-12-14T17:30:00Z");
      await store().touch(OWNER_B, "b@example.com");
      expect(await rows()).toMatchObject([{ f: "2026-12-15", l: "2026-12-15" }]);
    });

    it("writes only email/last_active_on (a column added later is untouched)", async () => {
      await admin.query("alter table accounts add column x text");
      try {
        await store().touch(OWNER_B, "b@example.com");
        await admin.query("update accounts set x = 'keep'");
        clock = T("2026-12-16T03:00:00Z");
        await store().touch(OWNER_B, "c@example.com");
        expect((await admin.query("select x from accounts")).rows).toEqual([{ x: "keep" }]);
      } finally {
        await admin.query("alter table accounts drop column x");
      }
    });

    it("while another tx holds lockAccount -> skipped, no write, no wait", async () => {
      const c = await admin.connect();
      try {
        await c.query("begin");
        await lockAccount(c, OWNER_B);
        expect(await store().touch(OWNER_B, "b@example.com")).toEqual({ status: "skipped" });
        expect(await rows()).toEqual([]);
        await c.query("rollback");
      } finally {
        c.release();
      }
      expect(await store().touch(OWNER_B, "b@example.com")).toEqual({ status: "ok" });
    });
  });

  describe("admin_role and deletion helpers (F-1204.1)", () => {
    const role = async () =>
      (await admin.query("select admin_role, xmin::text x from accounts")).rows[0];

    it("touch isAdmin true sets admin_role; the next touch with isAdmin false the same day clears it; same role writes no tuple", async () => {
      await store().touch(OWNER_B, "b@example.com", { isAdmin: true });
      expect((await role()).admin_role).toBe(true);
      const x = (await role()).x;
      await store().touch(OWNER_B, "b@example.com", { isAdmin: true });
      expect((await role()).x).toBe(x);
      await store().touch(OWNER_B, "b@example.com", { isAdmin: false });
      expect((await role()).admin_role).toBe(false);
      await store().touch(OWNER_B, "b@example.com");
      expect((await role()).admin_role).toBe(false);
    });

    it("readDeletionTarget / deleteAccountRow inside withAccountDeletion / withAccountPurge", async () => {
      await store().touch(OWNER_B, "b@example.com", { isAdmin: true });
      await store().touch(OWNER_A, "a@example.com");
      expect(await withAccountDeletion(pool, (c) => readDeletionTarget(c, OWNER_B))).toEqual({
        email: "b@example.com",
        adminRole: true,
      });
      expect(await withAccountDeletion(pool, (c) => readDeletionTarget(c, U3))).toBeNull();
      expect(await withAccountDeletion(pool, (c) => deleteAccountRow(c, OWNER_B))).toBe(0);
      expect(await withAccountPurge(pool, OWNER_B, (c) => deleteAccountRow(c, OWNER_B))).toBe(1);
      expect((await rows()).map((r) => r.user_id)).toEqual([OWNER_A]);
    });
  });

  describe("row level security", () => {
    beforeEach(async () => {
      await store().touch(OWNER_A, "a@example.com");
      await store().touch(OWNER_B, "b@example.com");
    });

    it("withUser sees 0 rows (own included); account-touch sees only the caller's; other maintenance values 0; withAccountAdmin all", async () => {
      for (const u of [OWNER_A, OWNER_B]) {
        const n = await withUser(
          pool,
          u,
          async (c) => (await c.query("select * from accounts")).rowCount,
        );
        expect(n).toBe(0);
      }
      const touchA = await asCtx("account-touch", OWNER_A, "select user_id from accounts");
      expect(touchA.rows).toEqual([{ user_id: OWNER_A }]);
      for (const v of ["photo-sweep", "render-sweep", "admin-audit", "credit-admin", ""]) {
        expect((await asCtx(v, "", "select 1 from accounts")).rowCount, v).toBe(0);
      }
      const all = await withAccountAdmin(
        pool,
        async (c) => (await c.query("select 1 from accounts")).rowCount,
      );
      expect(all).toBe(2);
    });

    it("account-touch as A cannot insert or update B's row; account-admin cannot insert, update or delete", async () => {
      expect(
        await code(
          asCtx(
            "account-touch",
            OWNER_A,
            "insert into accounts (user_id, first_seen_on) values ($1, '2026-01-01')",
            [U3],
          ),
        ),
      ).toBe("42501");
      expect(
        (
          await asCtx(
            "account-touch",
            OWNER_A,
            "update accounts set email = 'x@y.z' where user_id = $1",
            [OWNER_B],
          )
        ).rowCount,
      ).toBe(0);
      expect(
        await code(
          withAccountAdmin(pool, (c) =>
            c.query("insert into accounts (user_id, first_seen_on) values ($1, '2026-01-01')", [
              U3,
            ]),
          ),
        ),
      ).toBeTruthy();
      for (const sql of ["update accounts set email = 'x@y.z'", "delete from accounts"]) {
        const r = await asCtx("account-admin", "", sql).catch(() => null); // read-only tx may also reject
        expect(r?.rowCount ?? 0, sql).toBe(0);
      }
      expect((await rows()).length).toBe(2);
    });
  });

  describe("list", () => {
    it("empty table -> { accounts: [], nextCursor: null }", async () => {
      expect(await store().listForAdmin({ cursor: null, limit: 20, photoCap })).toEqual({
        accounts: [],
        nextCursor: null,
      });
    });

    it("3 accounts (two share last_active_on, one null) at limit 2: 2 + cursor, then 1 + null; no duplicates, spec order", async () => {
      await admin.query(
        `insert into accounts (user_id, first_seen_on, last_active_on) values
           ($1, '2026-12-01', '2026-12-10'), ($2, '2026-12-02', '2026-12-10'), ($3, '2026-12-03', null)`,
        [OWNER_B, OWNER_A, U3],
      );
      const s = store();
      const p1 = await s.listForAdmin({ cursor: null, limit: 2, photoCap });
      expect(p1.accounts.map((a: { userId: string }) => a.userId)).toEqual([OWNER_A, OWNER_B]);
      expect(p1.nextCursor).toEqual(expect.any(String));
      const { decodeCursor } = await import("./accounts.js");
      const p2 = await s.listForAdmin({ cursor: decodeCursor(p1.nextCursor), limit: 2, photoCap });
      expect(p2.accounts.map((a: { userId: string }) => a.userId)).toEqual([U3]);
      expect(p2.nextCursor).toBeNull();
      expect(p2.accounts[0]).toMatchObject({ lastActiveOn: null, firstSeenOn: "2026-12-03" });
    });

    it("aggregates: counts items/photos, ready renders only, bytes sum, owner cap null; other users not counted", async () => {
      await admin.query(
        `insert into accounts (user_id, first_seen_on) values ($1, '2026-12-01'), ($2, '2026-12-01')`,
        [OWNER_A, OWNER_B],
      );
      const item = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
      await admin.query(
        "insert into items (id, user_id, name, category) values ($1, $2, 'x', 'top'), ($3, $2, 'y', 'top'), ($4, $5, 'z', 'top')",
        [
          item,
          OWNER_B,
          "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
          "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
          OWNER_A,
        ],
      );
      await admin.query(
        "insert into item_photos (user_id, item_id, drive_file_id, is_primary) values ($1, $2, 'photoFile0000000001', true)",
        [OWNER_B, item],
      );
      const ins = (key: number, state: string, bytes: number | null, user: string) =>
        admin.query(
          `insert into tryon_renders (user_id, cache_key, state, photo_ids, character_ref_id, style_version, model,
             drive_file_id, mime_type, bytes, claim_expires_at, ready_at)
           values ($1, $2, $3, array[gen_random_uuid()], 'c1', 1, 'm', $4, $5, $6, $7, $8)`,
          [
            user,
            hex(key),
            state,
            state === "ready" ? `renderFile${String(key).padStart(8, "0")}` : null,
            state === "ready" ? "image/webp" : null,
            bytes,
            state === "ready" ? null : new Date(Date.now() + 60000),
            state === "ready" ? new Date() : null,
          ],
        );
      await ins(1, "ready", 1000, OWNER_B);
      await ins(2, "ready", 2500, OWNER_B);
      await ins(3, "pending", null, OWNER_B);
      await ins(4, "ready", 7, OWNER_A);
      const page = await store().listForAdmin({ cursor: null, limit: 20, photoCap });
      const by = Object.fromEntries(page.accounts.map((a: { userId: string }) => [a.userId, a]));
      expect(by[OWNER_B]).toMatchObject({
        itemCount: 2,
        photoCount: 1,
        photoCap: 500,
        renderCount: 2,
        renderBytes: 3500,
      });
      expect(by[OWNER_A]).toMatchObject({
        itemCount: 1,
        photoCount: 0,
        photoCap: null,
        renderCount: 1,
        renderBytes: 7,
      });
    });

    it("credits parity with ledger.balance; welcome states; listing creates no grants", async () => {
      await admin.query("update credit_settings set welcome_amount = 300, monthly_amount = 60");
      const ledger = createCreditLedger(pool, { now: () => clock });
      await admin.query(
        `insert into accounts (user_id, first_seen_on) values ($1, '2026-12-01'), ($2, '2026-12-01')`,
        [OWNER_B, U3],
      );
      await ledger.balance(OWNER_B);
      await ledger.reserve(OWNER_B, "op1", "suggest", 3);
      await ledger.commit(OWNER_B, "op1");
      const expected = await ledger.balance(OWNER_B);
      const grants = (await admin.query("select count(*)::int n from credit_grants")).rows[0].n;
      const page = await store().listForAdmin({ cursor: null, limit: 20, photoCap });
      const by = Object.fromEntries(page.accounts.map((a: { userId: string }) => [a.userId, a]));
      expect(by[OWNER_B].credits).toEqual({
        monthly: expected.monthly,
        lasting: expected.lasting,
        total: expected.total,
      });
      expect(by[OWNER_B].welcome).toBe("pending");
      expect(by[U3]).toMatchObject({
        welcome: "none",
        credits: { monthly: 0, lasting: 0, total: 0 },
      });
      expect((await admin.query("select count(*)::int n from credit_grants")).rows[0].n).toBe(
        grants,
      );
    });

    it("privacy: no seeded item/photo/render/drive ids or names in the page; no forbidden key", async () => {
      await admin.query(`insert into accounts (user_id, first_seen_on) values ($1, '2026-12-01')`, [
        OWNER_B,
      ]);
      const item = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
      const photo = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
      const render = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";
      await admin.query(
        "insert into items (id, user_id, name, brand, category) values ($1, $2, 'SecretName', 'SecretBrand', 'top')",
        [item, OWNER_B],
      );
      await admin.query(
        "insert into item_photos (id, user_id, item_id, drive_file_id, is_primary) values ($1, $2, $3, 'photoDriveFile0001', true)",
        [photo, OWNER_B, item],
      );
      await admin.query(
        `insert into tryon_renders (id, user_id, cache_key, state, photo_ids, character_ref_id, style_version, model,
           drive_file_id, mime_type, bytes, ready_at)
         values ($1, $2, $3, 'ready', array[$4::uuid], 'c1', 1, 'm', 'renderDriveFile01', 'image/webp', 10, now())`,
        [render, OWNER_B, hex(9), photo],
      );
      const page = await store().listForAdmin({ cursor: null, limit: 20, photoCap });
      const json = JSON.stringify(page);
      for (const secret of [
        item,
        photo,
        render,
        "SecretName",
        "SecretBrand",
        "photoDriveFile0001",
        "renderDriveFile01",
      ]) {
        expect(json).not.toContain(secret);
      }
      const keys = (v: unknown): string[] =>
        v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keys(x)]) : [];
      for (const k of keys(page)) {
        expect(k).not.toMatch(
          /drive|file|url|thumb|photoId|itemId|name|brand|note|tag|location|prompt/i,
        );
      }
    });
  });

  describe("getAccount", () => {
    const grant = (
      user: string,
      bucket: string,
      amount: number,
      period: string | null,
      approved: boolean,
      createdAt: string,
    ) =>
      admin.query(
        `insert into credit_grants (user_id, bucket, amount, period, approved_at, created_at)
         values ($1, $2, $3, $4, $5, $6)`,
        [user, bucket, amount, period, approved ? createdAt : null, createdAt],
      );

    it("unknown id -> null", async () => {
      expect(await store().getAccount({ userId: OWNER_B, photoCap })).toBeNull();
    });

    it("3 grants newest first, other users' grants excluded, account equals the list entry, read-only", async () => {
      await admin.query(
        `insert into accounts (user_id, first_seen_on, last_active_on) values ($1, '2026-12-01', '2026-12-10'), ($2, '2026-12-01', null)`,
        [OWNER_B, U3],
      );
      await grant(OWNER_B, "welcome", 300, null, false, "2026-12-01T00:00:00Z");
      await grant(OWNER_B, "monthly", 60, "2026-12", true, "2026-12-02T00:00:00Z");
      await grant(OWNER_B, "manual", 5, null, true, "2026-12-03T00:00:00Z");
      await grant(U3, "manual", 9, null, true, "2026-12-04T00:00:00Z");
      const before = (await admin.query("select count(*)::int n from credit_grants")).rows[0].n;
      const s = store();
      const d = (await s.getAccount({ userId: OWNER_B, photoCap }))!;
      expect(d.grants.map((g: { bucket: string }) => g.bucket)).toEqual([
        "manual",
        "monthly",
        "welcome",
      ]);
      expect(d.grants[2]).toMatchObject({ approvedAt: null, period: null, amount: 300 });
      expect(d.grants[1]).toMatchObject({
        period: "2026-12",
        approvedAt: "2026-12-02T00:00:00.000Z",
      });
      const list = await s.listForAdmin({ cursor: null, limit: 20, photoCap });
      expect(d.account).toEqual(
        list.accounts.find((a: { userId: string }) => a.userId === OWNER_B),
      );
      expect((await admin.query("select count(*)::int n from credit_grants")).rows[0].n).toBe(
        before,
      );
    });

    it("more than 100 grants -> the 100 newest", async () => {
      await admin.query(`insert into accounts (user_id, first_seen_on) values ($1, '2026-12-01')`, [
        OWNER_B,
      ]);
      await admin.query(
        `insert into credit_grants (user_id, bucket, amount, approved_at, created_at)
         select $1, 'manual', 1, now(), timestamptz '2026-01-01' + n * interval '1 minute' from generate_series(1, 105) n`,
        [OWNER_B],
      );
      const d = (await store().getAccount({ userId: OWNER_B, photoCap }))!;
      expect(d.grants).toHaveLength(100);
      expect(d.grants[0].createdAt > d.grants[99].createdAt).toBe(true);
    });

    it("privacy: no seeded item/photo/render/drive ids, names or grant ids in the JSON; no forbidden key", async () => {
      await admin.query(`insert into accounts (user_id, first_seen_on) values ($1, '2026-12-01')`, [
        OWNER_B,
      ]);
      const item = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
      const photo = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
      await admin.query(
        "insert into items (id, user_id, name, brand, category) values ($1, $2, 'SecretName', 'SecretBrand', 'top')",
        [item, OWNER_B],
      );
      await admin.query(
        "insert into item_photos (id, user_id, item_id, drive_file_id, is_primary) values ($1, $2, $3, 'photoDriveFile0001', true)",
        [photo, OWNER_B, item],
      );
      await grant(OWNER_B, "manual", 5, null, true, "2026-12-03T00:00:00Z");
      const gid = (await admin.query("select id from credit_grants where user_id = $1", [OWNER_B]))
        .rows[0].id;
      const d = (await store().getAccount({ userId: OWNER_B, photoCap }))!;
      const json = JSON.stringify(d);
      for (const secret of [item, photo, gid, "SecretName", "SecretBrand", "photoDriveFile0001"]) {
        expect(json).not.toContain(secret);
      }
      const keys = (v: unknown): string[] =>
        v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keys(x)]) : [];
      for (const k of keys(d)) {
        expect(k).not.toMatch(
          /drive|file|url|thumb|photoId|itemId|name|brand|note|tag|location|prompt/i,
        );
      }
    });
  });
});
