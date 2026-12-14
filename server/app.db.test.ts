// @vitest-environment node
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createPool } from "./db.js";
import { runMigrations } from "./migrator.js";
import { createTestDb, dbAvailable, type TestDb } from "./test/pg.js";
import { fixedAuth, headerAuth, OWNER_A, OWNER_B, OWNER_C, OWNER_D } from "./test/auth.js";
import { seedUser } from "./test/deletionSeed.js";

describe.skipIf(!dbAvailable)("app with real Postgres", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let server: http.Server;
  let dir: string;

  beforeAll(async () => {
    db = await createTestDb();
    pool = createPool(db.url);
    dir = fs.mkdtempSync(os.tmpdir() + "/tudo-appdb-");
    server = http.createServer(
      createApp({ pool, distDir: dir, auth: fixedAuth(OWNER_A), log: () => {} }),
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  });
  afterAll(async () => {
    await new Promise((r) => server.close(r));
    await pool.end();
    await db.drop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("/readyz -> 200 with a reachable DB", async () => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/readyz`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ready" });
  });

  it("pool returns `date` as 'YYYY-MM-DD' and leaves the global pg.types untouched", async () => {
    const r = await pool.query("select date '2026-03-04' as d");
    expect(r.rows[0].d).toBe("2026-03-04");
    expect(pg.types.getTypeParser(1082 as never)("2026-03-04")).toBeInstanceOf(Date);
  });
});

describe.skipIf(!dbAvailable)("GET /api/auth/me records the account (F-1203.1)", () => {
  it("stores the accounts row for the token's sub and email; a second call the same day leaves it unchanged", async () => {
    const db = await createTestDb({ owner: true });
    const pool = createPool(db.url);
    const admin = createPool(db.adminUrl);
    const dir = fs.mkdtempSync(os.tmpdir() + "/tudo-appdb-");
    const server = http.createServer(
      createApp({
        pool,
        distDir: dir,
        auth: fixedAuth(OWNER_A, "me@example.com"),
        log: () => {},
      }),
    );
    try {
      await runMigrations({
        connectionString: db.url,
        dir: path.resolve(import.meta.dirname, "../db/migrations"),
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/auth/me`;
      const read = async () =>
        (
          await admin.query(
            "select user_id, email, first_seen_on::text f, last_active_on::text l, xmin::text x from accounts",
          )
        ).rows;
      expect((await fetch(url)).status).toBe(200);
      const first = await read();
      expect(first).toMatchObject([{ user_id: OWNER_A, email: "me@example.com" }]);
      expect(first[0].f).toBe(first[0].l);
      expect((await fetch(url)).status).toBe(200);
      expect(await read()).toEqual(first);
    } finally {
      await new Promise((r) => server.close(r));
      await pool.end();
      await admin.end();
      await db.drop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe.skipIf(!dbAvailable)("account deletion gate end to end (F-1204.1)", () => {
  it("scheduled: writes 403 and rows unchanged, reads 200, another user unaffected; after cancel writes work again", async () => {
    const db = await createTestDb({ owner: true });
    const pool = createPool(db.url);
    const admin = createPool(db.adminUrl);
    const dir = fs.mkdtempSync(os.tmpdir() + "/tudo-appdb-");
    const handler = createApp({ pool, distDir: dir, auth: headerAuth(), log: () => {} });
    const server = http.createServer(handler);
    try {
      await runMigrations({
        connectionString: db.url,
        dir: path.resolve(import.meta.dirname, "../db/migrations"),
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const H = (u: "a" | "b") => ({ "x-test-user": u, "content-type": "application/json" });
      const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const idOf = (u: "a" | "b") => (u === "a" ? ID : "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
      const put = (u: "a" | "b", name: string) =>
        fetch(`${base}/api/items/${idOf(u)}`, {
          method: "PUT",
          headers: H(u),
          body: JSON.stringify({ name }),
        });
      const name = async (u: string) =>
        (await admin.query("select name from items where user_id = $1", [u])).rows.map(
          (r) => r.name,
        );
      for (const u of ["a", "b"] as const) {
        expect((await fetch(`${base}/api/auth/me`, { headers: H(u) })).status).toBe(200);
        expect((await put(u, "before")).status).toBeLessThan(300);
      }
      const engine = handler.accountDeletion as NonNullable<typeof handler.accountDeletion> & {
        schedule: Function;
        cancel: Function;
      };
      expect(
        await engine.schedule(OWNER_A, { actorUserId: OWNER_B, origin: "admin", confirm: OWNER_A }),
      ).toMatchObject({ status: "scheduled" });
      for (const [method, url] of [
        ["PUT", `/api/items/${ID}`],
        ["DELETE", `/api/items/${ID}`],
        ["POST", "/api/restore"],
      ]) {
        const res = await fetch(base + url, {
          method,
          headers: H("a"),
          body: method === "DELETE" ? undefined : JSON.stringify({ name: "after" }),
        });
        expect(res.status, method + url).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "account_deletion_pending" } });
      }
      expect(await name(OWNER_A)).toEqual(["before"]);
      expect((await fetch(`${base}/api/items`, { headers: H("a") })).status).toBe(200);
      expect((await fetch(`${base}/api/backup`, { headers: H("a") })).status).toBe(200);
      expect((await put("b", "b-after")).status).toBeLessThan(300);
      expect(await name(OWNER_B)).toEqual(["b-after"]);
      expect(await engine.cancel(OWNER_A, { actorUserId: OWNER_B })).toEqual({
        status: "cancelled",
      });
      expect((await put("a", "a-after")).status).toBeLessThan(300);
      expect(await name(OWNER_A)).toEqual(["a-after"]);
    } finally {
      await new Promise((r) => server.close(r));
      await pool.end();
      await admin.end();
      await db.drop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe.skipIf(!dbAvailable)("admin deletion e2e (F-1204.2)", () => {
  it("preview without ids, typed confirm, schedule/replay/cancel with audit rows, write gate, protected targets", async () => {
    const db = await createTestDb({ owner: true });
    const pool = createPool(db.url);
    const admin = createPool(db.adminUrl);
    const dir = fs.mkdtempSync(os.tmpdir() + "/tudo-appdb-");
    // A = acting admin, B = member (email me@example.com), C = owner, D = another admin.
    const handler = createApp({
      pool,
      distDir: dir,
      auth: headerAuth(),
      ownerSub: OWNER_C,
      log: () => {},
    });
    const server = http.createServer(handler);
    try {
      await runMigrations({
        connectionString: db.url,
        dir: path.resolve(import.meta.dirname, "../db/migrations"),
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const seed = await seedUser(admin, OWNER_B, 1, "me@example.com");
      await seedUser(admin, OWNER_A, 2);
      await seedUser(admin, OWNER_C, 3);
      await seedUser(admin, OWNER_D, 4);
      await admin.query("update accounts set admin_role = true where user_id in ($1, $2)", [
        OWNER_A,
        OWNER_D,
      ]);
      const AH = { "x-test-user": "a", "x-test-admin": "1", "content-type": "application/json" };
      const url = (u: string) => `${base}/api/admin/accounts/${u}/deletion`;
      const send = (
        u: string,
        method: string,
        body?: unknown,
        headers: Record<string, string> = AH,
      ) =>
        fetch(url(u), {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      const jobs = async () => (await admin.query("select state from account_deletions")).rows;
      const audit = async (action: string) =>
        (await admin.query("select * from admin_audit where action = $1", [action])).rows;

      // GET: counts, identifier, no seeded ids or names
      const get = await send(OWNER_B, "GET");
      expect(get.status).toBe(200);
      const text = await get.text();
      expect(JSON.parse(text)).toEqual({
        counts: { items: 1, photos: 1, renders: 1, renderBytes: 1000 },
        protected: null,
        confirmIdentifier: "me@example.com",
        deletion: null,
      });
      for (const leak of [
        seed.itemId,
        seed.itemName,
        seed.photoDriveId,
        seed.renderDriveId,
        seed.renderId,
      ]) {
        expect(text).not.toContain(leak);
      }
      expect((await send("00000000-0000-4000-8000-000000000999", "GET")).status).toBe(404);

      // wrong confirm: no job
      const wrong = await send(OWNER_B, "PUT", { confirm: "other@example.com" });
      expect(wrong.status).toBe(400);
      expect(await wrong.json()).toMatchObject({ error: { code: "confirm_mismatch" } });
      expect(await jobs()).toEqual([]);

      // schedule, case and spaces ignored
      const first = await send(OWNER_B, "PUT", { confirm: " ME@Example.com " });
      expect(first.status).toBe(201);
      const { purgeAfter } = (await first.json()) as { purgeAfter: string };
      const rows = await audit("account.delete_scheduled");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ actor_user_id: OWNER_A, target_user_id: OWNER_B });
      expect(Object.keys(rows[0].new_value)).toEqual(["purgeAfter"]);
      // replay
      const again = await send(OWNER_B, "PUT", { confirm: "me@example.com" });
      expect(again.status).toBe(200);
      expect(await again.json()).toMatchObject({ replay: true, purgeAfter });
      expect(await jobs()).toHaveLength(1);
      expect(await audit("account.delete_scheduled")).toHaveLength(1);
      // the member's write is blocked
      const memberWrite = await fetch(`${base}/api/items/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, {
        method: "PUT",
        headers: { "x-test-user": "b", "content-type": "application/json" },
        body: JSON.stringify({ name: "x" }),
      });
      expect(memberWrite.status).toBe(403);
      expect(await memberWrite.json()).toMatchObject({
        error: { code: "account_deletion_pending" },
      });
      // GET shows the job
      const view = (await (await send(OWNER_B, "GET")).json()) as { deletion: unknown };
      expect(view.deletion).toMatchObject({ state: "scheduled", purgeAfter });

      // cancel, twice
      const c1 = await send(OWNER_B, "DELETE");
      expect(await c1.json()).toEqual({ status: "cancelled" });
      expect(await audit("account.delete_cancelled")).toHaveLength(1);
      const c2 = await send(OWNER_B, "DELETE");
      expect(c2.status).toBe(200);
      expect(await c2.json()).toEqual({ status: "not_scheduled" });
      expect(await audit("account.delete_cancelled")).toHaveLength(1);

      // protected targets: owner, the caller, another admin
      await admin.query("delete from account_deletions");
      const before = (await audit("account.delete_scheduled")).length;
      for (const [target, reason] of [
        [OWNER_C, "owner"],
        [OWNER_A, "self"],
        [OWNER_D, "admin"],
      ]) {
        const r = await send(target, "PUT", { confirm: target });
        expect(r.status, reason).toBe(403);
        expect(((await r.json()) as { error: unknown }).error).toMatchObject({
          code: "account_protected",
          reason,
        });
      }
      expect(await jobs()).toEqual([]);
      expect(await audit("account.delete_scheduled")).toHaveLength(before);

      // a member cannot reach any of it
      const member = { "x-test-user": "b", "content-type": "application/json" };
      expect((await send(OWNER_D, "GET", undefined, member)).status).toBe(403);
    } finally {
      await new Promise((r) => server.close(r));
      await pool.end();
      await admin.end();
      await db.drop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
