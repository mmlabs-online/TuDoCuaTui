// @vitest-environment node
// The app-wide AI config (F-1201.1) against real Postgres, run as the NOSUPERUSER owner role so RLS and FORCE apply.
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool, withAiConfig, withMaintenance, withSpendMeter, withUser } from "../db.js";
import { runMigrations } from "../migrator.js";
import { OWNER_A } from "../test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "../test/pg.js";
import { createAiConfig } from "./aiConfig.js";
import { DEFAULT_AI_CONFIG } from "./aiConfigRules.js";
import { creditPrice } from "./creditMath.js";
import { createCreditLedger } from "./credits.js";

const realDir = path.resolve(import.meta.dirname, "../../db/migrations");
const T0 = Date.parse("2026-11-15T05:00:00Z");
const RESET =
  "update ai_config set price_photo_fill = 1, price_suggest = 3, price_outfit_render = 13, monthly_cap_micro_usd = 20000000, tryon_enabled = true";

describe.skipIf(!dbAvailable)("ai_config (real Postgres, owner role)", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let admin: ReturnType<typeof createPool>;
  const rows = async (sql: string, values: unknown[] = []) =>
    (await admin.query(sql, values)).rows as Record<string, any>[];
  const codeOf = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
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
    await admin.query(RESET);
    await admin.query("truncate credit_ops, credit_grants cascade");
  });

  it("seeded single row equals DEFAULT_AI_CONFIG; second insert 23505; id false 23514", async () => {
    const r = await rows("select * from ai_config");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      id: true,
      price_photo_fill: DEFAULT_AI_CONFIG.prices.photo_fill,
      price_suggest: DEFAULT_AI_CONFIG.prices.suggest,
      price_outfit_render: DEFAULT_AI_CONFIG.prices.outfit_render,
      monthly_cap_micro_usd: DEFAULT_AI_CONFIG.capMicroUsd,
      tryon_enabled: DEFAULT_AI_CONFIG.tryOnEnabled,
    });
    expect(await codeOf(admin.query("insert into ai_config default values"))).toBe("23505");
    expect(await codeOf(admin.query("insert into ai_config (id) values (false)"))).toBe("23514");
  });

  it("migration 20261213170000 sets price_suggest 3 only where it is still 1 (re-run on the forced table)", async () => {
    expect((await rows("select price_suggest from ai_config"))[0].price_suggest).toBe(3);
    const sql = readFileSync(
      path.join(realDir, "20261213170000_ai_config_suggest_price.sql"),
      "utf8",
    );
    await admin.query("update ai_config set price_suggest = 1");
    await admin.query(sql);
    expect((await rows("select price_suggest from ai_config"))[0].price_suggest).toBe(3);
    await admin.query("update ai_config set price_suggest = 7");
    await admin.query(sql);
    expect((await rows("select price_suggest from ai_config"))[0].price_suggest).toBe(7);
  });

  it("check constraints: each price -1 / 101, cap -1 / 20000001 -> 23514; 0 and the maxima accepted", async () => {
    for (const col of ["price_photo_fill", "price_suggest", "price_outfit_render"]) {
      for (const v of [-1, 101]) {
        expect(await codeOf(admin.query(`update ai_config set ${col} = ${v}`)), `${col} ${v}`).toBe(
          "23514",
        );
      }
      expect(await codeOf(admin.query(`update ai_config set ${col} = 0`))).toBe("ok");
      expect(await codeOf(admin.query(`update ai_config set ${col} = 100`))).toBe("ok");
    }
    for (const v of [-1, 20_000_001]) {
      expect(await codeOf(admin.query(`update ai_config set monthly_cap_micro_usd = ${v}`))).toBe(
        "23514",
      );
    }
    expect(await codeOf(admin.query("update ai_config set monthly_cap_micro_usd = 0"))).toBe("ok");
    expect(await codeOf(admin.query("update ai_config set monthly_cap_micro_usd = 20000000"))).toBe(
      "ok",
    );
  });

  it("RLS: withUser sees 0 rows and cannot write; photo-sweep sees 0 rows; withAiConfig and withSpendMeter see 1 row and cannot update; only 'ai-config-admin' updates", async () => {
    await withUser(pool, OWNER_A, async (c) => {
      expect((await c.query("select 1 from ai_config")).rowCount).toBe(0);
      expect((await c.query("update ai_config set tryon_enabled = false")).rowCount).toBe(0);
      expect((await c.query("delete from ai_config")).rowCount).toBe(0);
    });
    expect(
      await codeOf(withUser(pool, OWNER_A, (c) => c.query("insert into ai_config default values"))),
    ).toBe("42501");
    await withMaintenance(pool, "photo-sweep", async (c: any) => {
      expect((await c.query("select 1 from ai_config")).rowCount).toBe(0);
    });
    // Read-only transaction cannot write at all; the spend meter's read-write path is denied by policy.
    expect(
      await withAiConfig(pool, async (c) => (await c.query("select 1 from ai_config")).rowCount),
    ).toBe(1);
    await withSpendMeter(pool, async (c) => {
      expect((await c.query("select 1 from ai_config")).rowCount).toBe(1);
      expect((await c.query("update ai_config set tryon_enabled = false")).rowCount).toBe(0);
      expect((await c.query("delete from ai_config")).rowCount).toBe(0);
    });
    // The writer value, set the way F-1201.4's wrapper will (owner role through the app pool).
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('tudo.maintenance', 'ai-config-admin', true)");
      expect((await client.query("update ai_config set tryon_enabled = false")).rowCount).toBe(1);
      expect((await client.query("delete from ai_config")).rowCount).toBe(0);
      await client.query("rollback");
    } finally {
      client.release();
    }
    expect((await rows("select tryon_enabled from ai_config"))[0].tryon_enabled).toBe(true);
  });

  it("credit_ops_credits_check exists with 0..1000", async () => {
    const r = await rows(
      "select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'credit_ops_credits_check' and conrelid = 'credit_ops'::regclass",
    );
    expect(r).toHaveLength(1);
    expect(r[0].def.replace(/[()\s]/g, "")).toMatch(/credits>=0ANDcredits<=1000/);
  });

  it("price change: op A reserved at the configured 13, price set to 5 + invalidate, op B reserves 5; commit A -> credits 13 and balance -13; refund B -> balance restored; A's row never changes credits", async () => {
    await admin.query(
      "insert into credit_grants (user_id, bucket, amount, approved_at) values ($1, 'welcome', 100, now())",
      [OWNER_A],
    );
    const ledger = createCreditLedger(pool, { now: () => T0 });
    const cfg = createAiConfig(pool);
    const priceOf = async () => creditPrice("outfit_render", (await cfg.get()).prices) as number;

    expect(await priceOf()).toBe(13);
    const a = await ledger.reserve(OWNER_A, "op-a", "outfit_render", await priceOf());
    expect(a.status).toBe("reserved");
    await admin.query("update ai_config set price_outfit_render = 5");
    cfg.invalidate();
    expect(await priceOf()).toBe(5);
    const b = await ledger.reserve(OWNER_A, "op-b", "outfit_render", await priceOf());
    expect(b.status).toBe("reserved");
    const credits = async (k: string) =>
      (await rows("select credits from credit_ops where op_key = $1", [k]))[0].credits;
    expect(await credits("op-a")).toBe(13);
    expect(await credits("op-b")).toBe(5);

    await ledger.commit(OWNER_A, "op-a", { result: {} } as never);
    expect(await credits("op-a")).toBe(13);
    expect((await ledger.balance(OWNER_A)).total).toBe(60 + 100 - 13 - 5);
    await ledger.refund(OWNER_A, "op-b", { errorCode: "provider_unavailable" } as never);
    expect((await ledger.balance(OWNER_A)).total).toBe(60 + 100 - 13);
    expect(await credits("op-a")).toBe(13);
    expect(await credits("op-b")).toBe(5);
  });

  it("a 0-price kind reserves a 0-credit op, replays on the same key, commits; balance unchanged (also with welcome pending and empty balance)", async () => {
    const ledger = createCreditLedger(pool, { now: () => T0 });
    const before = (await ledger.balance(OWNER_A)).total;
    const r1 = await ledger.reserve(OWNER_A, "free-1", "suggest", 0);
    expect(r1.status).toBe("reserved");
    expect(await ledger.reserve(OWNER_A, "free-1", "suggest", 0)).toMatchObject({
      status: "replay",
    });
    expect((await ledger.commit(OWNER_A, "free-1", {} as never)).status).toBe("committed");
    expect(await rows("select state, credits from credit_ops")).toEqual([
      { state: "committed", credits: 0 },
    ]);
    expect((await ledger.balance(OWNER_A)).total).toBe(before);

    // Empty balance (the 60 monthly credits spent) with the welcome grant pending: a free op still reserves.
    await admin.query("truncate credit_ops, credit_grants cascade");
    expect((await ledger.reserve(OWNER_A, "spend-all", "outfit_render", 60)).status).toBe(
      "reserved",
    );
    expect((await ledger.reserve(OWNER_A, "paid", "suggest", 1)).status).toBe("welcome_pending");
    expect((await ledger.reserve(OWNER_A, "free-2", "photo_fill", 0)).status).toBe("reserved");
  });
});
