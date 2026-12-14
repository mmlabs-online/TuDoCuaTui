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
import { fixedAuth, headerAuth, OWNER_A, OWNER_B } from "./test/auth.js";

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
