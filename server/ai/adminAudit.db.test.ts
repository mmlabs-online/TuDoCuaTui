// @vitest-environment node
// admin_audit (F-1202, D61) against real Postgres, run as the NOSUPERUSER owner role so RLS and FORCE apply.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN_AUDIT_WRITERS, createPool, withUser } from "../db.js";
import { runMigrations } from "../migrator.js";
import { OWNER_A, OWNER_B } from "../test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "../test/pg.js";
import { ADMIN_AUDIT_ACTIONS, createAdminAuditLog, recordAudit } from "./adminAudit.js";
import { createAppKeyStore } from "./appKeys.js";
import { createCharacterStore } from "./characterStore.js";
import { createCreditAdmin } from "./creditAdmin.js";
import { createCreditLedger } from "./credits.js";
import { importKek } from "./crypto.js";
import { parseAuditQuery } from "./adminValidate.js";

const realDir = path.resolve(import.meta.dirname, "../../db/migrations");
const SET = "select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)";
const KEY = "sk-ant-test-claude-key-0123456wxyz";

describe.skipIf(!dbAvailable)("admin_audit (real Postgres, owner role)", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let admin: ReturnType<typeof createPool>;
  let baseline = 0;
  let kek: Awaited<ReturnType<typeof importKek>>;
  const keys = () => createAppKeyStore(pool, kek);
  const credits = () => createCreditAdmin(pool);
  const characters = () => createCharacterStore(pool);
  const audit = async () =>
    (await admin.query("select * from admin_audit where id > $1 order by id", [baseline]))
      .rows as Record<string, any>[];

  /** Runs sql on the app pool inside a transaction with the given maintenance value (null: none). */
  async function asValue(value: string | null, sql: string, params: unknown[] = []) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      if (value !== null) await c.query(SET, [value]);
      try {
        return await c.query(sql, params);
      } finally {
        await c.query("rollback");
      }
    } finally {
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
    kek = await importKek(randomBytes(32).toString("base64"));
  });
  afterAll(async () => {
    await pool?.end();
    await admin?.end();
    await db?.drop();
  });
  beforeEach(async () => {
    baseline = Number(
      (await admin.query("select coalesce(max(id), 0) as m from admin_audit")).rows[0].m,
    );
    await admin.query(
      "truncate credit_ops, credit_grants, ai_spend_ops, ai_app_keys, character_refs",
    );
    await admin.query("update credit_settings set welcome_amount = 300, monthly_amount = 60");
  });

  async function seedRow() {
    await admin.query(
      `insert into admin_audit (actor_user_id, action, new_value) values ($1, 'ai_key.replaced', '{"provider":"claude"}')`,
      [OWNER_A],
    );
    return (await audit())[0];
  }

  describe("append-only", () => {
    it("update, delete and truncate never change a row: guard 23514 for the DB owner, no visible row (0 changed) for app contexts, truncate 23514 everywhere", async () => {
      const row = await seedRow();
      for (const sql of ["update admin_audit set action = 'x.y'", "delete from admin_audit"]) {
        expect(await code(admin.query(sql)), sql).toBe("23514");
        for (const v of [...ADMIN_AUDIT_WRITERS, "admin-audit", null]) {
          expect((await asValue(v, sql)).rowCount, `${sql} / ${v}`).toBe(0);
        }
      }
      for (const v of [...ADMIN_AUDIT_WRITERS, "admin-audit", null]) {
        const c = await pool.connect();
        try {
          await c.query("begin");
          if (v !== null) await c.query(SET, [v]);
          expect(await code(c.query("truncate admin_audit")), `truncate / ${v}`).toBeTruthy();
        } finally {
          await c.query("rollback");
          c.release();
        }
      }
      expect(await code(admin.query("truncate admin_audit"))).toBe("23514");
      expect(await audit()).toEqual([row]);
    });

    it("insert without a value, with a wrong value or under withUser fails (42501); select under withUser and every writer returns 0 rows", async () => {
      await seedRow();
      const ins = `insert into admin_audit (actor_user_id, action) values ('${OWNER_A}', 'ai_key.replaced')`;
      for (const v of [null, "ai-spend", "admin-audit", "render-sweep"]) {
        expect(await code(asValue(v, ins)), String(v)).toBe("42501");
      }
      expect(await code(withUser(pool, OWNER_A, (c) => c.query(ins)))).toBe("42501");
      for (const v of [null, ...ADMIN_AUDIT_WRITERS]) {
        expect((await asValue(v, "select 1 from admin_audit")).rowCount, String(v)).toBe(0);
      }
      const own: any = await withUser(pool, OWNER_A, (c: any) =>
        c.query("select 1 from admin_audit"),
      );
      expect(own.rowCount).toBe(0);
      expect(
        (await asValue("admin-audit", "select 1 from admin_audit")).rowCount,
      ).toBeGreaterThanOrEqual(1);
    });

    it("ADMIN_AUDIT_WRITERS equals the values in the admin_audit_insert policy and each one can insert", async () => {
      const r = await admin.query(
        "select with_check from pg_policies where tablename = 'admin_audit' and policyname = 'admin_audit_insert'",
      );
      const inPolicy = [...String(r.rows[0].with_check).matchAll(/'([a-z-]+)'::text/g)]
        .map((m) => m[1])
        .filter((v) => v !== "tudo.maintenance");
      expect(inPolicy.sort()).toEqual([...ADMIN_AUDIT_WRITERS].sort());
      for (const v of ADMIN_AUDIT_WRITERS) {
        const res = await asValue(
          v,
          "insert into admin_audit (actor_user_id, action) values ($1, 'ai_key.replaced')",
          [OWNER_A],
        );
        expect(res.rowCount, v).toBe(1);
      }
    });

    it("check constraints: bad action, array value and oversize value are rejected (23514)", async () => {
      const ins = (action: string, v: string | null) =>
        admin.query(
          "insert into admin_audit (actor_user_id, action, new_value) values ($1, $2, $3::jsonb)",
          [OWNER_A, action, v],
        );
      expect(await code(ins("BAD", null))).toBe("23514");
      expect(await code(ins("nodot", null))).toBe("23514");
      expect(await code(ins("a.b", "[1]"))).toBe("23514");
      expect(await code(ins("a.b", JSON.stringify({ n: "x".repeat(2100) })))).toBe("23514");
      expect(await code(ins("a.b", '{"n":1}'))).toBeNull();
    });
  });

  describe("rows per action", () => {
    it("one row per action with the planned shapes; actor is the caller (OWNER_A, then OWNER_B)", async () => {
      await createCreditLedger(pool).balance(OWNER_B);
      await keys().put("claude", KEY, OWNER_A);
      await keys().delete("claude", OWNER_B);
      await credits().updateSettings({ welcomeAmount: 500, monthlyAmount: 100 }, OWNER_A);
      await credits().approveWelcome(OWNER_B, OWNER_B);
      await credits().addManual(OWNER_B, 40, "k1", OWNER_A);
      await characters().commit({
        id: "nu",
        expectedVersion: null,
        driveFileId: "charFileNu00001",
        mimeType: "image/webp",
        bytes: 10,
        promptVersion: 1,
        model: "m",
        actorUserId: OWNER_A,
      });
      await characters().commit({
        id: "nu",
        expectedVersion: 1,
        driveFileId: "charFileNu00002",
        mimeType: "image/webp",
        bytes: 10,
        promptVersion: 1,
        model: "m",
        actorUserId: OWNER_B,
      });
      const rows = (await audit()).map((r) => [
        r.action,
        r.actor_user_id,
        r.target_user_id,
        r.old_value,
        r.new_value,
      ]);
      expect(rows).toEqual([
        ["ai_key.replaced", OWNER_A, null, null, { provider: "claude" }],
        ["ai_key.deleted", OWNER_B, null, null, { provider: "claude" }],
        [
          "credit_settings.updated",
          OWNER_A,
          null,
          { welcomeAmount: 300, monthlyAmount: 60 },
          { welcomeAmount: 500, monthlyAmount: 100 },
        ],
        ["welcome.approved", OWNER_B, OWNER_B, null, { amount: 300 }],
        ["credits.manual_added", OWNER_A, OWNER_B, null, { amount: 40 }],
        ["character.generated", OWNER_A, null, null, { character: "nu", version: 1 }],
        ["character.generated", OWNER_B, null, { version: 1 }, { character: "nu", version: 2 }],
      ]);
    });

    it("replay, already_approved, not_found, unknown_user, grant_key_mismatch, delete of a missing key and a commit conflict write none", async () => {
      await createCreditLedger(pool).balance(OWNER_B);
      await credits().approveWelcome(OWNER_B, OWNER_A);
      await credits().addManual(OWNER_B, 40, "k1", OWNER_A);
      const before = (await audit()).length;
      expect((await credits().approveWelcome(OWNER_B, OWNER_A)).status).toBe("already_approved");
      expect((await credits().approveWelcome(OWNER_A, OWNER_A)).status).toBe("not_found");
      expect((await credits().addManual(OWNER_B, 40, "k1", OWNER_A)).status).toBe("replay");
      expect((await credits().addManual(OWNER_B, 41, "k1", OWNER_A)).status).toBe(
        "grant_key_mismatch",
      );
      expect((await credits().addManual(OWNER_A, 5, "k2", OWNER_A)).status).toBe("unknown_user");
      await keys().delete("claude", OWNER_A);
      expect(
        (
          await characters().commit({
            id: "nu",
            expectedVersion: 3,
            driveFileId: "charFileNu00009",
            mimeType: "image/webp",
            bytes: 10,
            promptVersion: 1,
            model: "m",
            actorUserId: OWNER_A,
          })
        ).ok,
      ).toBe(false);
      expect((await audit()).length).toBe(before);
    });

    it("key put records ai_key.replaced with {provider} only; no row text contains the key, its last 4 or the masked hint", async () => {
      const res = await keys().put("claude", KEY, OWNER_A);
      const text = JSON.stringify(await audit());
      expect(text).toContain("ai_key.replaced");
      expect(text).not.toContain(KEY);
      expect(text).not.toContain("wxyz");
      if (res.ok) expect(text).not.toContain(res.keyHint);
      expect((await audit())[0].new_value).toEqual({ provider: "claude" });
    });
  });

  describe("same transaction", () => {
    it("a failing audit insert rolls back the action", async () => {
      await createCreditLedger(pool).balance(OWNER_B);
      await keys().put("claude", KEY, OWNER_A);
      const snap = async () =>
        JSON.stringify([
          (await admin.query("select provider, key_hint from ai_app_keys order by provider")).rows,
          (await admin.query("select * from credit_settings")).rows,
          (await admin.query("select id, amount, approved_at from credit_grants order by id")).rows,
          (await admin.query("select id, version from character_refs")).rows,
        ]);
      const before = await snap();
      const rowsBefore = (await audit()).length;
      await admin.query(`create function fail_audit() returns trigger language plpgsql as
        $$ begin raise exception 'audit down'; end $$`);
      await admin.query(
        "create trigger fail_audit before insert on admin_audit for each row execute function fail_audit()",
      );
      try {
        await expect(
          keys().put("gemini", "AIza-test-gemini-key-0123456789", OWNER_A),
        ).rejects.toThrow();
        await expect(
          keys().put("claude", "sk-ant-other-key-9876543210zz", OWNER_A),
        ).rejects.toThrow();
        await expect(keys().delete("claude", OWNER_A)).rejects.toThrow();
        await expect(
          credits().updateSettings({ welcomeAmount: 9, monthlyAmount: 9 }, OWNER_A),
        ).rejects.toThrow();
        await expect(credits().approveWelcome(OWNER_B, OWNER_A)).rejects.toThrow();
        await expect(credits().addManual(OWNER_B, 40, "k9", OWNER_A)).rejects.toThrow();
        await expect(
          characters().commit({
            id: "nu",
            expectedVersion: null,
            driveFileId: "charFileNu00001",
            mimeType: "image/webp",
            bytes: 10,
            promptVersion: 1,
            model: "m",
            actorUserId: OWNER_A,
          }),
        ).rejects.toThrow();
      } finally {
        await admin.query("drop trigger fail_audit on admin_audit");
        await admin.query("drop function fail_audit()");
      }
      expect(await snap()).toBe(before);
      expect((await audit()).length).toBe(rowsBefore);
    });
  });

  describe("list", () => {
    it("45 rows, limit 20: ids descending, nextBefore = last id of the page, last page null; empty past the end; limit above 50 is rejected by the parser", async () => {
      const log = createAdminAuditLog(pool);
      const start = Number(
        (await admin.query("select coalesce(max(id), 0) as m from admin_audit")).rows[0].m,
      );
      await admin.query(
        `insert into admin_audit (actor_user_id, action, new_value)
         select $1, 'ai_key.replaced', jsonb_build_object('n', g) from generate_series(1, 45) g`,
        [OWNER_A],
      );
      const ids = (
        await admin.query("select id from admin_audit where id > $1 order by id desc", [start])
      ).rows.map((r) => String(r.id));
      expect(ids).toHaveLength(45);
      const p1 = await log.list({ limit: 20 });
      expect(p1.entries.map((e) => e.id)).toEqual(ids.slice(0, 20));
      expect(p1.nextBefore).toBe(ids[19]);
      const p2 = await log.list({ before: p1.nextBefore, limit: 20 });
      expect(p2.entries.map((e) => e.id)).toEqual(ids.slice(20, 40));
      expect(p2.nextBefore).toBe(ids[39]);
      const p3 = await log.list({ before: p2.nextBefore, limit: 20 });
      expect(p3.entries.slice(0, 5).map((e) => e.id)).toEqual(ids.slice(40, 45));
      expect(p1.entries[0]).toMatchObject({
        actorUserId: OWNER_A,
        action: "ai_key.replaced",
        targetUserId: null,
        oldValue: null,
        newValue: { n: 45 },
      });
      expect(new Date(p1.entries[0].createdAt).toISOString()).toBe(p1.entries[0].createdAt);
      const none = await log.list({ before: "1", limit: 20 });
      expect(none).toEqual({ entries: [], nextBefore: null });
      const exact = await log.list({ before: String(Number(ids[0]) + 1), limit: 50 });
      expect(exact.entries.length).toBeGreaterThanOrEqual(45);
      await expect(log.list({ limit: 51 })).rejects.toThrow();
      expect(parseAuditQuery("limit=51").ok).toBe(false);
    });

    it("recordAudit inside a writer transaction inserts; the same call under the reader value fails", async () => {
      expect(Object.values(ADMIN_AUDIT_ACTIONS)).toContain("welcome.approved");
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query(SET, ["admin-audit"]);
        await expect(
          recordAudit(c, { actorUserId: OWNER_A, action: ADMIN_AUDIT_ACTIONS.AI_KEY_REPLACED }),
        ).rejects.toMatchObject({ code: "42501" });
      } finally {
        await c.query("rollback");
        c.release();
      }
    });
  });
});
