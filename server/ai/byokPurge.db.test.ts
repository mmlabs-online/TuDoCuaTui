// @vitest-environment node
// F-706.8: 20261207120000_ai_settings_purge_byok nulls every BYOK key column, as the NOSUPERUSER owner with FORCE RLS.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../db.js";
import { runMigrations } from "../migrator.js";
import { OWNER_A, OWNER_B } from "../test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "../test/pg.js";

const realDir = path.resolve(import.meta.dirname, "../../db/migrations");
const NEW = "20261207120000_ai_settings_purge_byok.sql";
const OWNER_C = "33333333-3333-4333-8333-333333333333";
const SHARED_TABLES = [
  "ai_app_keys",
  "credit_settings",
  "credit_grants",
  "credit_ops",
  "ai_spend_ops",
];

describe.skipIf(!dbAvailable)("ai_settings purge migration (real Postgres)", () => {
  let db: TestDb;
  let admin: ReturnType<typeof createPool>;
  let before: string;
  const tmp: string[] = [];

  const rows = async (sql: string) => (await admin.query(sql)).rows as Record<string, any>[];
  const snapshot = async (table: string) =>
    (await rows(`select to_jsonb(t) as j from ${table} t order by to_jsonb(t)::text`)).map(
      (r) => r.j,
    );
  const settings = () =>
    rows(
      "select user_id, provider, model, key_ciphertext, key_hint, key_updated_at from ai_settings order by user_id",
    );

  beforeAll(async () => {
    db = await createTestDb({ owner: true });
    before = fs.mkdtempSync(path.join(os.tmpdir(), "tudo-mig-"));
    tmp.push(before);
    for (const f of fs.readdirSync(realDir)) {
      if (f.endsWith(".sql") && f < NEW) {
        fs.copyFileSync(path.join(realDir, f), path.join(before, f));
      }
    }
    await runMigrations({ connectionString: db.url, dir: before, ownerSub: OWNER_A });
    admin = createPool(db.adminUrl);

    await admin.query(
      `insert into ai_settings (user_id, provider, model, key_ciphertext, key_hint, key_updated_at) values
         ($1, 'gemini', 'gemini-2.5-flash', 'v2:AAAA', 'cdef', now()),
         ($2, 'claude', 'claude-haiku-5-5', 'v2:BBBB', 'wxyz', now())`,
      [OWNER_A, OWNER_B],
    );
    await admin.query(
      "insert into ai_settings (user_id, provider, model) values ($1, 'claude', 'claude-haiku-5-5')",
      [OWNER_C],
    );
    await admin.query(
      "insert into ai_app_keys (provider, key_ciphertext, key_hint) values ('gemini', 'app-v1:AAAA', 'abcd')",
    );
    await admin.query(
      `insert into credit_grants (user_id, bucket, period, amount, approved_at) values
         ($1, 'manual', null, 50, now()), ($1, 'monthly', '2026-12', 60, now())`,
      [OWNER_A],
    );
    await admin.query(
      `insert into credit_ops (user_id, op_key, kind, credits, monthly_part, lasting_part, period, state, expires_at, settled_at)
       values ($1, 'k', 'photo_fill', 1, 1, 0, '2026-12', 'reserved', '2026-12-07T06:00:00Z', null)`,
      [OWNER_A],
    );
    await admin.query(
      `insert into ai_spend_ops (period, provider, model, kind, price_version, estimate_micro_usd, state, settled_at)
       values ('2026-12', 'gemini', 'gemini-2.5-flash', 'suggest', '2026-11-22', 1000, 'charged', now())`,
    );
  });
  afterAll(async () => {
    await admin?.end();
    await db?.drop();
    for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
  });

  let seededSettings: Record<string, any>[];
  const seededShared: Record<string, unknown[]> = {};

  it("purges key columns of every user, as the NOSUPERUSER owner with FORCE RLS", async () => {
    seededSettings = await settings();
    expect(seededSettings.filter((r) => r.key_ciphertext !== null)).toHaveLength(2);
    for (const t of SHARED_TABLES) seededShared[t] = await snapshot(t);

    await runMigrations({ connectionString: db.url, dir: realDir, ownerSub: OWNER_A });

    const after = await settings();
    expect(after).toHaveLength(seededSettings.length);
    expect(after.map((r) => [r.user_id, r.provider, r.model])).toEqual(
      seededSettings.map((r) => [r.user_id, r.provider, r.model]),
    );
    for (const r of after) {
      expect([r.key_ciphertext, r.key_hint, r.key_updated_at]).toEqual([null, null, null]);
    }
    const left = await rows(
      "select count(*)::int as n from ai_settings where key_ciphertext is not null or key_hint is not null or key_updated_at is not null",
    );
    expect(left[0].n).toBe(0);
    const forced = await rows(
      "select relforcerowsecurity as f from pg_class where oid = 'ai_settings'::regclass",
    );
    expect(forced[0].f).toBe(true);
  });

  it("ai_app_keys, credit_settings, credit_grants, credit_ops and ai_spend_ops are identical before and after", async () => {
    for (const t of SHARED_TABLES) {
      expect(seededShared[t].length).toBeGreaterThan(0);
      expect(await snapshot(t)).toEqual(seededShared[t]);
    }
  });

  it("re-running the purge body is a no-op", async () => {
    const snap = await settings();
    await admin.query(fs.readFileSync(path.join(realDir, NEW), "utf8"));
    expect(await settings()).toEqual(snap);
  });

  it("the guard fails the file when the no-force wrap is missing", async () => {
    const db2 = await createTestDb({ owner: true });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tudo-mig-"));
    tmp.push(dir);
    const admin2 = createPool(db2.adminUrl);
    try {
      for (const f of fs.readdirSync(before))
        fs.copyFileSync(path.join(before, f), path.join(dir, f));
      await runMigrations({ connectionString: db2.url, dir, ownerSub: OWNER_A });
      await admin2.query(
        `insert into ai_settings (user_id, provider, model, key_ciphertext, key_hint, key_updated_at) values
           ($1, 'claude', 'claude-haiku-5-5', 'v2:AAAA', 'cdef', now()),
           ($2, 'claude', 'claude-haiku-5-5', 'v2:BBBB', 'wxyz', now())`,
        [OWNER_A, OWNER_B],
      );
      const src = fs.readFileSync(path.join(realDir, NEW), "utf8");
      const broken = src.replace("alter table ai_settings no force row level security;", "");
      expect(broken).not.toBe(src);
      fs.writeFileSync(path.join(dir, NEW), broken);
      await expect(
        runMigrations({ connectionString: db2.url, dir, ownerSub: OWNER_A }),
      ).rejects.toThrow(/byok purge/);
      const left = (
        await admin2.query(
          "select count(*)::int as n from ai_settings where key_ciphertext is not null",
        )
      ).rows[0];
      expect(left.n).toBe(2);
      const recorded = await admin2.query(
        "select 1 from information_schema.tables where table_name = 'schema_migrations'",
      );
      if (recorded.rowCount) {
        const v = await admin2.query("select * from schema_migrations");
        expect(JSON.stringify(v.rows)).not.toContain("ai_settings_purge_byok");
      }
    } finally {
      await admin2.end();
      await db2.drop();
    }
  });
});
