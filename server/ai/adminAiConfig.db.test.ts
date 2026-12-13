// @vitest-environment node
// The AI config admin API (F-1201.4) through createApp against real Postgres, run as the NOSUPERUSER owner role.
import { randomBytes } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createPool } from "../db.js";
import { runMigrations } from "../migrator.js";
import { headerAuth, OWNER_A } from "../test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "../test/pg.js";
import { importKek } from "./crypto.js";

const realDir = path.resolve(import.meta.dirname, "../../db/migrations");
const RESET =
  "update ai_config set price_photo_fill = 1, price_suggest = 1, price_outfit_render = 13, monthly_cap_micro_usd = 20000000, tryon_enabled = true, updated_at = '2026-01-01T00:00:00Z'";
const BODY = {
  prices: { photo_fill: 2, suggest: 1, outfit_render: 13 },
  capMicroUsd: 20_000_000,
  tryOnEnabled: true,
};

describe.skipIf(!dbAvailable)("PUT /api/admin/ai-config (real Postgres, owner role)", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let admin: ReturnType<typeof createPool>;
  let server: http.Server;
  let base: string;
  let floor = "0";
  const rows = async (sql: string) => (await admin.query(sql)).rows as Record<string, any>[];

  beforeAll(async () => {
    db = await createTestDb({ owner: true });
    await runMigrations({ connectionString: db.url, dir: realDir });
    pool = createPool(db.url);
    admin = createPool(db.adminUrl);
    const kek = await importKek(randomBytes(32).toString("base64"));
    server = http.createServer(
      createApp({
        pool: pool as never,
        ai: { kek } as never,
        distDir: "/nonexistent",
        auth: headerAuth(),
        ownerSub: OWNER_A,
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
    await admin.query(RESET);
    floor = String((await rows("select coalesce(max(id), 0) as m from admin_audit"))[0].m);
  });

  const put = async (body: unknown, who: "owner" | "admin" | "member" = "owner") => {
    const res = await fetch(`${base}/api/admin/ai-config`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "x-test-user": who === "owner" ? "a" : "b",
        ...(who === "admin" ? { "x-test-admin": "1" } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const audit = () =>
    rows(
      `select * from admin_audit where action = 'ai_config.updated' and id > ${floor} order by id`,
    );
  const stored = async () => (await rows("select * from ai_config"))[0];

  it("owner PUT change: 200, ai_config updated, one audit row with actor, null target, old/new flat values; GET /api/ai/credits shows the new price at once", async () => {
    const before = await fetch(`${base}/api/ai/credits`, { headers: { "x-test-user": "a" } });
    expect(((await before.json()) as any).credits.costs.photo_fill).toBe(1);
    const r = await put(BODY);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ prices: BODY.prices, canRaiseCap: true });
    expect((await stored()).price_photo_fill).toBe(2);
    const a = await audit();
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ actor_user_id: OWNER_A, target_user_id: null });
    expect(a[0].old_value).toEqual({
      photoFill: 1,
      suggest: 1,
      outfitRender: 13,
      capMicroUsd: 20_000_000,
      tryOnEnabled: true,
    });
    expect(a[0].new_value).toMatchObject({ photoFill: 2 });
    const after = await fetch(`${base}/api/ai/credits`, { headers: { "x-test-user": "a" } });
    expect(((await after.json()) as any).credits.costs.photo_fill).toBe(2);
  });

  it("no-op PUT: 200, no audit row, updated_at unchanged", async () => {
    const r = await put({ ...BODY, prices: { photo_fill: 1, suggest: 1, outfit_render: 13 } });
    expect(r.status).toBe(200);
    expect(await audit()).toEqual([]);
    expect(new Date((await stored()).updated_at).toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });

  it("non-owner admin raise is 403 with row and audit unchanged; lower is 200 with one audit row; member is 403", async () => {
    await admin.query("update ai_config set monthly_cap_micro_usd = 5000000");
    const raise = await put({ ...BODY, capMicroUsd: 6_000_000 }, "admin");
    expect(raise.status).toBe(403);
    expect((await stored()).monthly_cap_micro_usd).toBe(5_000_000);
    expect(await audit()).toEqual([]);
    const lower = await put({ ...BODY, capMicroUsd: 1_000_000 }, "admin");
    expect(lower.status).toBe(200);
    expect(lower.body.canRaiseCap).toBe(false);
    expect((await stored()).monthly_cap_micro_usd).toBe(1_000_000);
    expect(await audit()).toHaveLength(1);
    expect((await put(BODY, "member")).status).toBe(403);
    expect(await audit()).toHaveLength(1);
  });

  it("owner sets prices 0 and 100 and cap 0 and 20000000: 200 and stored; 101 and 20000001 are 400 with the row unchanged", async () => {
    const lo = await put({
      prices: { photo_fill: 0, suggest: 0, outfit_render: 0 },
      capMicroUsd: 0,
      tryOnEnabled: false,
    });
    expect(lo.status).toBe(200);
    expect(await stored()).toMatchObject({
      price_photo_fill: 0,
      monthly_cap_micro_usd: 0,
      tryon_enabled: false,
    });
    const hi = await put({
      prices: { photo_fill: 100, suggest: 100, outfit_render: 100 },
      capMicroUsd: 20_000_000,
      tryOnEnabled: true,
    });
    expect(hi.status).toBe(200);
    expect(await stored()).toMatchObject({
      price_outfit_render: 100,
      monthly_cap_micro_usd: 20_000_000,
    });
    const snap = await stored();
    expect((await put({ ...BODY, prices: { ...BODY.prices, suggest: 101 } })).status).toBe(400);
    expect((await put({ ...BODY, capMicroUsd: 20_000_001 })).status).toBe(400);
    expect(await stored()).toEqual(snap);
  });

  it("audit insert failing (fail_audit trigger) is 503 db_unavailable with the row unchanged; trigger dropped in finally", async () => {
    await admin.query(`create function fail_audit() returns trigger language plpgsql as
      $$ begin raise exception 'audit down'; end $$`);
    await admin.query(
      "create trigger fail_audit before insert on admin_audit for each row execute function fail_audit()",
    );
    try {
      const r = await put(BODY);
      expect(r.status).toBe(503);
      expect(r.body).toEqual({ error: { code: "db_unavailable" } });
      expect((await stored()).price_photo_fill).toBe(1);
    } finally {
      await admin.query("drop trigger fail_audit on admin_audit");
      await admin.query("drop function fail_audit()");
    }
  });

  it("concurrent owner raise and admin lower serialize on for update: two audit rows, second old equals first new", async () => {
    await admin.query("update ai_config set monthly_cap_micro_usd = 5000000");
    const [a, b] = await Promise.all([
      put({ ...BODY, capMicroUsd: 8_000_000 }, "owner"),
      put({ ...BODY, capMicroUsd: 2_000_000 }, "admin"),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const au = await audit();
    expect(au).toHaveLength(2);
    expect(au[1].old_value).toEqual(au[0].new_value);
    expect((await stored()).monthly_cap_micro_usd).toBe(au[1].new_value.capMicroUsd);
  });
});
