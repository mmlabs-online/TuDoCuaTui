// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { headerAuth, OWNER_A } from "../test/auth.js";
import { fakePool } from "../test/fake-pool.js";
import { importKek } from "./crypto.js";

const JSON_H = { "Content-Type": "application/json" };
const servers: http.Server[] = [];
afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
});

const BODY = {
  prices: { photo_fill: 2, suggest: 1, outfit_render: 13 },
  capMicroUsd: 10_000_000,
  tryOnEnabled: false,
};

function fakes() {
  const calls: string[] = [];
  const updates: { next: unknown; opts: unknown }[] = [];
  const state = { fail: false, raise: false };
  const stored = {
    prices: { photo_fill: 1, suggest: 1, outfit_render: 13 },
    capMicroUsd: 20_000_000,
    tryOnEnabled: true,
    updatedAt: new Date("2026-12-13T00:00:00Z"),
  };
  const aiConfig = {
    async readFresh() {
      calls.push("readFresh");
      if (state.fail) throw new Error("db down");
      return stored;
    },
    async update(next: any, opts: any) {
      calls.push("update");
      updates.push({ next, opts });
      if (state.fail) throw new Error("db down");
      if (state.raise) return { status: "forbidden_raise" as const };
      return { status: "ok" as const, config: { ...next, updatedAt: stored.updatedAt } };
    },
    invalidate() {},
  };
  return { aiConfig, calls, updates, state };
}

async function spinUp(opts: { aiConfig?: boolean } = {}) {
  const f = fakes();
  const log: Record<string, unknown>[] = [];
  const kek = await importKek(Buffer.alloc(32, 7).toString("base64"));
  const app = createApp({
    accountDeletion: { isWriteBlocked: async () => false },
    pool: fakePool({ query: async () => ({ rows: [] }) }) as any,
    distDir: "/tmp",
    auth: headerAuth(),
    ownerSub: OWNER_A,
    log: (e) => log.push(e),
    ai: { kek, ...(opts.aiConfig === false ? {} : { aiConfig: f.aiConfig as any }) } as any,
  });
  const s = http.createServer(app);
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  const port = (s.address() as AddressInfo).port;
  const call = (
    method: string,
    o: { user?: string; admin?: boolean; body?: unknown; headers?: Record<string, string> } = {},
  ) =>
    fetch(`http://127.0.0.1:${port}/api/admin/ai-config`, {
      method,
      headers: {
        "x-test-user": o.user ?? "a",
        ...(o.admin ? { "x-test-admin": "1" } : {}),
        ...(o.body !== undefined ? JSON_H : {}),
        ...o.headers,
      },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
    });
  return { ...f, call, log };
}

describe("admin ai-config routes", () => {
  it("403 forbidden for a non-admin on GET and PUT; aiConfig never called", async () => {
    const { call, calls } = await spinUp();
    for (const m of ["GET", "PUT"]) {
      const res = await call(m, { user: "b", body: m === "PUT" ? BODY : undefined });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: { code: "forbidden" } });
    }
    expect(calls).toEqual([]);
  });

  it("GET as owner gives canRaiseCap true; as admin false; body equals AiConfigView", async () => {
    const { call } = await spinUp();
    const owner = await call("GET");
    expect(owner.status).toBe(200);
    expect(await owner.json()).toEqual({
      prices: { photo_fill: 1, suggest: 1, outfit_render: 13 },
      capMicroUsd: 20_000_000,
      capCeilingMicroUsd: 20_000_000,
      priceMax: 100,
      tryOnEnabled: true,
      updatedAt: "2026-12-13T00:00:00.000Z",
      canRaiseCap: true,
    });
    const admin = await call("GET", { user: "b", admin: true });
    expect(((await admin.json()) as any).canRaiseCap).toBe(false);
  });

  it("cap raise or lower: non-owner admin forbidden_raise is 403 forbidden with log owner_only and no amounts; admin lower and price/switch change give 200 view", async () => {
    const { call, state, log, updates } = await spinUp();
    state.raise = true;
    const denied = await call("PUT", { user: "b", admin: true, body: BODY });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: { code: "forbidden" } });
    expect(updates[0].opts).toEqual({ actorUserId: expect.any(String), canRaiseCap: false });
    const entry = log.find((e) => e.event === "admin_ai_config");
    expect(entry).toMatchObject({ action: "put", code: "owner_only" });
    expect(JSON.stringify(log)).not.toContain("10000000");
    state.raise = false;
    const ok = await call("PUT", { user: "b", admin: true, body: BODY });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({
      prices: BODY.prices,
      capMicroUsd: 10_000_000,
      tryOnEnabled: false,
      canRaiseCap: false,
    });
    const owner = await call("PUT", { body: BODY });
    expect(((await owner.json()) as any).canRaiseCap).toBe(true);
  });

  it("400 invalid_input with field and reason per case; update never called", async () => {
    const { call, calls } = await spinUp();
    const cases: [unknown, string, string][] = [
      [{ ...BODY, extra: 1 }, "body", "shape"],
      [{ ...BODY, prices: { ...BODY.prices, suggest: 101 } }, "prices.suggest", "priceInvalid"],
      [{ ...BODY, capMicroUsd: 20_000_001 }, "capMicroUsd", "capInvalid"],
      [{ ...BODY, tryOnEnabled: "yes" }, "tryOnEnabled", "flagInvalid"],
    ];
    for (const [body, field, reason] of cases) {
      const res = await call("PUT", { body });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: "invalid_input", field, reason } });
    }
    expect(calls).toEqual([]);
  });

  it("405 with Allow GET, PUT on POST and DELETE; 403 forbidden_origin on cross-site PUT; 503 when aiConfig is null or throws", async () => {
    const s = await spinUp();
    for (const m of ["POST", "DELETE"]) {
      const res = await s.call(m);
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("GET, PUT");
    }
    const cross = await s.call("PUT", { body: BODY, headers: { "Sec-Fetch-Site": "cross-site" } });
    expect(cross.status).toBe(403);
    expect(((await cross.json()) as any).error.code).toBe("forbidden_origin");
    s.state.fail = true;
    for (const m of ["GET", "PUT"]) {
      const res = await s.call(m, { body: m === "PUT" ? BODY : undefined });
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: { code: "db_unavailable" } });
    }
    const none = await spinUp({ aiConfig: false });
    const res = await none.call("GET");
    expect(res.status).toBe(503);
  });
});
