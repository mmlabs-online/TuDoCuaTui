// @vitest-environment node
// GET /api/ai/credits through createApp against real Postgres (F-706.9), run as the NOSUPERUSER owner role.
import { randomBytes } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createPool } from "../db.js";
import { runMigrations } from "../migrator.js";
import { headerAuth, OWNER_A, OWNER_B } from "../test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "../test/pg.js";
import { createAppKeyStore } from "./appKeys.js";
import { importKek } from "./crypto.js";
import { SHARED_IMAGE } from "./shared.js";
import {
  estimateMicroUsd,
  MONTHLY_CAP_MICRO_USD,
  PRICE_VERSION,
  spendPeriod,
} from "./spendPrices.js";

const realDir = path.resolve(import.meta.dirname, "../../db/migrations");

describe.skipIf(!dbAvailable)("GET /api/ai/credits (real Postgres, owner role)", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let admin: ReturnType<typeof createPool>;
  let kek: Awaited<ReturnType<typeof importKek>>;
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    db = await createTestDb({ owner: true });
    await runMigrations({ connectionString: db.url, dir: realDir });
    pool = createPool(db.url);
    admin = createPool(db.adminUrl);
    kek = await importKek(randomBytes(32).toString("base64"));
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
    await pool?.end();
    await admin?.end();
    await db?.drop();
  });
  beforeEach(async () => {
    await admin.query("truncate credit_ops, credit_grants, ai_spend_ops, ai_app_keys");
    await admin.query("update credit_settings set welcome_amount = 300, monthly_amount = 60");
  });

  const get = async (user: "a" | "b" = "a") => {
    const res = await fetch(`${base}/api/ai/credits`, { headers: { "x-test-user": user } });
    return { status: res.status, body: (await res.json()) as any };
  };

  it('new user: 200, welcome "pending", monthly 60, lasting 0, total 60; one monthly and one pending welcome row exist', async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.credits.welcome).toBe("pending");
    expect(body.credits.balance).toMatchObject({ monthly: 60, lasting: 0, total: 60 });
    expect(body.credits.balance.period).toMatch(/^\d{4}-\d{2}$/);
    const rows = (
      await admin.query(
        "select bucket, approved_at is null as pending from credit_grants where user_id = $1 order by bucket",
        [OWNER_A],
      )
    ).rows;
    expect(rows).toEqual([
      { bucket: "monthly", pending: false },
      { bucket: "welcome", pending: true },
    ]);
  });

  it('existing user with an approved welcome row: welcome "approved", lasting 300, total 360', async () => {
    await admin.query(
      "insert into credit_grants (user_id, bucket, amount, approved_at) values ($1, 'welcome', 300, now())",
      [OWNER_A],
    );
    const { body } = await get();
    expect(body.credits.welcome).toBe("approved");
    expect(body.credits.balance).toMatchObject({ monthly: 60, lasting: 300, total: 360 });
  });

  it("user B's GET never shows A's lasting credits", async () => {
    await admin.query(
      "insert into credit_grants (user_id, bucket, amount, approved_at) values ($1, 'welcome', 300, now())",
      [OWNER_A],
    );
    expect((await get("a")).body.credits.balance.lasting).toBe(300);
    const b = await get("b");
    expect(b.body.credits.balance.lasting).toBe(0);
    expect(b.body.credits.welcome).toBe("pending");
    expect(OWNER_B).not.toBe(OWNER_A);
  });

  it("provider null with no ai_app_keys row, gemini after put; capReached false on an empty meter", async () => {
    expect((await get()).body.credits).toMatchObject({ provider: null, capReached: false });
    await createAppKeyStore(pool, kek).put("gemini", "AIza-test-gemini-key-0123456789", OWNER_A);
    expect((await get()).body.credits).toMatchObject({ provider: "gemini", capReached: false });
  });

  it("costs.outfit_render 13; render.provider null without an openai key, 'openai' after put; render.capReached true at CAP - estimate + 1 while text capReached stays false", async () => {
    let c = (await get()).body.credits;
    expect(c.costs.outfit_render).toBe(13);
    expect(c.render).toEqual({ provider: null, capReached: false });
    await createAppKeyStore(pool, kek).put("openai", "sk-test-render-key-0123456789", OWNER_A);
    expect((await get()).body.credits.render).toEqual({ provider: "openai", capReached: false });
    const est = estimateMicroUsd("openai", SHARED_IMAGE.model, "outfit_render")!;
    await admin.query(
      `insert into ai_spend_ops (period, provider, model, kind, price_version, estimate_micro_usd, state, settled_at)
       values ($1, 'openai', $2, 'outfit_render', $3, $4, 'charged', now())`,
      [spendPeriod(Date.now()), SHARED_IMAGE.model, PRICE_VERSION, MONTHLY_CAP_MICRO_USD - est + 1],
    );
    c = (await get()).body.credits;
    expect(c.render.capReached).toBe(true);
    expect(c.capReached).toBe(false);
  });
});
