// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { headerAuth, OWNER_A, OWNER_B } from "../test/auth.js";
import { fakePool } from "../test/fake-pool.js";

const servers: http.Server[] = [];
afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
});

const ENTRY = {
  id: "7",
  createdAt: "2026-12-13T07:00:00.000Z",
  actorUserId: OWNER_A,
  action: "ai_key.replaced",
  targetUserId: null,
  oldValue: null,
  newValue: { provider: "claude" },
};

async function spinUp(opts: { audit?: "null" | "throws" | "ok" } = {}) {
  const queries: unknown[] = [];
  const adminAudit =
    opts.audit === "null"
      ? null
      : {
          async list(q: unknown) {
            queries.push(q);
            if (opts.audit === "throws") throw new Error("db down");
            return { entries: [ENTRY], nextBefore: "7" };
          },
        };
  const app = createApp({
    pool: fakePool({ query: async () => ({ rows: [] }) }) as any,
    distDir: "/tmp",
    auth: headerAuth(),
    ownerSub: OWNER_A,
    log: () => {},
    adminAudit: adminAudit as any,
    ai: null,
  });
  const s = http.createServer(app);
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const port = (s.address() as AddressInfo).port;
  const call = (method: string, p: string, headers: Record<string, string> = {}) =>
    fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { "x-test-user": "a", ...headers } });
  return { call, queries };
}

describe("GET /api/admin/audit", () => {
  it("owner and admin get 200 with the list shape; a member gets 403 before the store is called", async () => {
    const f = await spinUp();
    for (const h of [{} as Record<string, string>, { "x-test-user": "b", "x-test-admin": "1" }]) {
      const res = await f.call("GET", "/api/admin/audit", h);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ entries: [ENTRY], nextBefore: "7" });
    }
    expect(f.queries).toEqual([
      { before: null, limit: 20 },
      { before: null, limit: 20 },
    ]);
    const member = await f.call("GET", "/api/admin/audit", { "x-test-user": "b" });
    expect(member.status).toBe(403);
    expect(await member.json()).toEqual({ error: { code: "forbidden" } });
    expect(f.queries).toHaveLength(2);
    expect(OWNER_B).not.toBe(OWNER_A);
  });

  it("passes before and limit to the store", async () => {
    const f = await spinUp();
    await f.call("GET", "/api/admin/audit?before=42&limit=5");
    expect(f.queries).toEqual([{ before: "42", limit: 5 }]);
  });

  it("POST is 405 with Allow GET", async () => {
    const f = await spinUp();
    const res = await f.call("POST", "/api/admin/audit");
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET");
  });

  it("bad before, bad limit and an unknown key are 400 invalid_input", async () => {
    const f = await spinUp();
    for (const q of ["before=0", "limit=51", "x=1"]) {
      const res = await f.call("GET", `/api/admin/audit?${q}`);
      expect(res.status, q).toBe(400);
      expect(((await res.json()) as any).error.code).toBe("invalid_input");
    }
    expect(f.queries).toEqual([]);
  });

  it("a store that throws is 503 db_unavailable; no store is 503", async () => {
    for (const audit of ["throws", "null"] as const) {
      const f = await spinUp({ audit });
      const res = await f.call("GET", "/api/admin/audit");
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: { code: "db_unavailable" } });
    }
  });
});
