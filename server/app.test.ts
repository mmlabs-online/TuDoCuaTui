// @vitest-environment node
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from "jose";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { SPA_CSP } from "./http.js";
import { createIdentityAuth, createIdentityVerifier } from "./identity.js";
import { fixedAuth, OWNER_A } from "./test/auth.js";
import { fakePool } from "./test/fake-pool.js";
import { toUserId, type UserId } from "./user.js";

let dir: string;
const logs: Record<string, unknown>[] = [];
const servers: http.Server[] = [];

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "tudo-app-"));
  fs.writeFileSync(path.join(dir, "index.html"), "<html>INDEX</html>");
});
afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  fs.rmSync(dir, { recursive: true, force: true });
});

async function start(opts: {
  pool?: { query(sql: string): Promise<unknown>; connect?(): Promise<unknown> } | null;
  allow?: boolean | null;
  accountDeletion?: { isWriteBlocked(userId: string): Promise<boolean> } & Record<string, unknown>;
  ownerSub?: UserId | null;
  userId?: UserId;
  isAdmin?: boolean;
}) {
  const auth = {
    authenticate: async () =>
      opts.allow === false
        ? { ok: false as const, code: "ERR_X" }
        : {
            ok: true as const,
            userId: opts.userId ?? OWNER_A,
            email: null,
            isAdmin: opts.isAdmin === true,
          },
  };
  const server = http.createServer(
    createApp({
      pool: opts.pool ?? null,
      distDir: dir,
      auth,
      log: (e) => logs.push(e),
      accountDeletion: opts.accountDeletion ?? { isWriteBlocked: async () => false },
      ownerSub: opts.ownerSub ?? null,
    }),
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("app", () => {
  it('/healthz -> 200 {status:"ok",auth} without a DB, no-store', async () => {
    const base = await start({});
    const res = await fetch(base + "/healthz");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", auth: "identity" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it('/readyz -> 503 {status:"unavailable"} with no pool and with a rejecting pool; no detail in body', async () => {
    const a = await fetch((await start({})) + "/readyz");
    expect(a.status).toBe(503);
    expect(await a.json()).toEqual({ status: "unavailable" });
    const pool = {
      query: async () =>
        Promise.reject(Object.assign(new Error("password=hunter2"), { code: "ECONNREFUSED" })),
    };
    const b = await fetch((await start({ pool })) + "/readyz");
    expect(b.status).toBe(503);
    expect(await b.text()).not.toContain("hunter2");
  });

  it("/readyz -> 200 with a pool whose query succeeds", async () => {
    const res = await fetch((await start({ pool: { query: async () => ({}) } })) + "/readyz");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ready" });
  });

  it("/api without a valid JWT -> 401 JSON `unauthorized`; static and health stay open", async () => {
    const base = await start({ allow: false });
    const api = await fetch(base + "/api/items");
    expect(api.status).toBe(401);
    expect(await api.json()).toEqual({ error: { code: "unauthorized" } });
    expect((await fetch(base + "/")).status).toBe(200);
    expect((await fetch(base + "/healthz")).status).toBe(200);
  });

  it("/api/anything (valid JWT) -> 404 JSON `not_found`, never index.html", async () => {
    const res = await fetch((await start({ allow: true })) + "/api/anything");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found" } });
    expect((await fetch((await start({ allow: true })) + "/api")).status).toBe(404);
  });

  it("access off (dev) -> /api reaches the router (404 JSON)", async () => {
    const res = await fetch((await start({ allow: null })) + "/api/nope");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  it("POST / -> 405 with `Allow: GET, HEAD`; HEAD / -> 200 with no body", async () => {
    const base = await start({});
    const post = await fetch(base + "/", { method: "POST" });
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, HEAD");
    const head = await fetch(base + "/", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect((await fetch(base + "/healthz", { method: "POST" })).status).toBe(405);
  });

  it("non-origin-form request targets (absolute-form, *) -> 400 bad_request, not served", async () => {
    const base = await start({ allow: false });
    const port = Number(new URL(base).port);
    for (const target of ["http://evil.example/api/x", "*"]) {
      const raw = await new Promise<string>((resolve, reject) => {
        const sock = net.connect(port, "127.0.0.1", () =>
          sock.write(`GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`),
        );
        let out = "";
        sock.on("data", (d) => (out += d));
        sock.on("end", () => resolve(out));
        sock.on("error", reject);
      });
      expect(raw.split("\r\n")[0]).toBe("HTTP/1.1 400 Bad Request");
      expect(raw).toContain("bad_request");
    }
  });

  it("every response has nosniff, Referrer-Policy, X-Frame-Options DENY, HSTS and an X-Request-Id", async () => {
    const base = await start({ allow: false });
    for (const p of ["/", "/healthz", "/readyz", "/api/x", "/assets/nope.js"]) {
      const res = await fetch(base + p);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("strict-transport-security")).toBe(
        "max-age=31536000; includeSubDomains",
      );
      expect(res.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
      await res.text();
    }
  });

  it("SPA CSP only on static responses", async () => {
    const base = await start({ allow: false });
    const spa = await fetch(base + "/");
    expect(spa.headers.get("content-security-policy")).toBe(SPA_CSP);
    await spa.text();
    for (const p of ["/healthz", "/api/x"]) {
      const res = await fetch(base + p);
      expect(res.headers.get("content-security-policy")).toBeNull();
      await res.text();
    }
  });

  it("`/verify-email` through the app -> `no-referrer`; `/` -> `strict-origin-when-cross-origin`", async () => {
    const base = await start({ allow: false });
    const v = await fetch(base + "/verify-email");
    expect(v.headers.get("referrer-policy")).toBe("no-referrer");
    await v.text();
    const root = await fetch(base + "/");
    expect(root.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    await root.text();
  });

  it("log: route template; never the raw URL, id, query, headers or token", async () => {
    logs.length = 0;
    const base = await start({ allow: true });
    const uuid = "11111111-1111-4111-8111-111111111111";
    const res = await fetch(`${base}/api/items/${uuid}?secret=qq`, {
      headers: { "Cf-Access-Jwt-Assertion": "tok-abc" },
    });
    await res.text();
    await new Promise((r) => setTimeout(r, 20));
    const entry = logs.find((l) => l.route === "/api/items/:id");
    expect(entry).toMatchObject({ method: "GET", route: "/api/items/:id", status: 405 });
    expect(typeof entry?.ms).toBe("number");
    expect(typeof entry?.id).toBe("string");
    const all = JSON.stringify(logs);
    expect(all).not.toContain("secret=qq");
    expect(all).not.toContain("tok-abc");
    expect(all).not.toContain(uuid);
  });

  it("/api routes are unreachable without a valid JWT: 401 before any handler or body read", async () => {
    const calls: string[] = [];
    const pool = {
      query: async () => calls.push("query"),
      connect: async () => calls.push("connect"),
    };
    const base = await start({ pool, allow: false });
    const res = await fetch(`${base}/api/items/11111111-1111-4111-8111-111111111111`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "x" }),
    });
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("GET /api/photos/:id without a valid JWT -> 401, no DB query, no Drive call", async () => {
    const calls: string[] = [];
    const pool = { query: async () => calls.push("query") };
    const drive = { getMedia: async () => calls.push("drive") };
    const server = http.createServer(
      createApp({
        pool,
        drive: drive as never,
        distDir: dir,
        auth: { authenticate: async () => ({ ok: false as const, code: "ERR_X" }) },
        log: () => {},
      }),
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    servers.push(server);
    const res = await fetch(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/photos/11111111-1111-4111-8111-111111111111`,
    );
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("a successful authenticate passes userId to the API; the body and query cannot override it", async () => {
    const queries: unknown[][] = [];
    const pool = fakePool({
      query: async (_sql: string, values?: unknown[]) => {
        queries.push(values ?? []);
        return { rows: [] };
      },
    });
    const base = await start({ pool, allow: true });
    const res = await fetch(`${base}/api/items?user_id=22222222-2222-4222-8222-222222222222`, {
      headers: { "x-user-id": "22222222-2222-4222-8222-222222222222" },
    });
    expect(res.status).toBe(200);
    expect(queries).toEqual([[OWNER_A]]);
  });

  it("unexpected errors -> 500 `internal` with requestId only", async () => {
    const server = http.createServer(
      createApp({
        pool: null,
        distDir: dir,
        auth: {
          authenticate: async () => {
            throw new Error("boom password=hunter2");
          },
        },
        log: (e) => logs.push(e),
      }),
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    servers.push(server);
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/x`);
    expect(res.status).toBe(500);
    const body = await res.text();
    expect(body).toContain("internal");
    expect(body).not.toContain("hunter2");
  });
});

describe("identity auth", () => {
  afterEach(() => vi.restoreAllMocks());
  const ISS = "https://api.mmlabs.online";
  const SUB = "44444444-4444-4444-8444-444444444444";

  async function startIdentity(
    pool: Parameters<typeof createApp>[0]["pool"] = null,
    ownerSub: UserId | null = null,
    extra: Partial<Parameters<typeof createApp>[0]> = {},
  ) {
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "ES256" };
    const verifier = createIdentityVerifier({
      issuer: ISS,
      jwks: createLocalJWKSet({ keys: [jwk] }),
    });
    const server = http.createServer(
      createApp({
        pool,
        distDir: dir,
        auth: createIdentityAuth({ verifier }),
        authMode: "identity",
        ownerSub,
        log: (e) => logs.push(e),
        ...extra,
      }),
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    servers.push(server);
    const token = (claims: Record<string, unknown> = {}) =>
      new SignJWT({
        iss: ISS,
        aud: "tudocuatui",
        sub: SUB,
        jti: "jti-xyz-123",
        email: "me@example.com",
        email_verified: true,
        roles: ["tudocuatui:member"],
        ...claims,
      })
        .setProtectedHeader({ alg: "ES256", kid: "k1", typ: "at+jwt" })
        .setIssuedAt()
        .setExpirationTime("10m")
        .sign(privateKey);
    return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token };
  }

  it("GET /api/auth/me role: member -> user, admin -> admin, owner -> owner", async () => {
    const roleFor = async (ownerSub: UserId | null, roles: string[]) => {
      const { base, token } = await startIdentity(null, ownerSub);
      const r = await fetch(base + "/api/auth/me", {
        headers: { authorization: `Bearer ${await token({ roles })}` },
      });
      return ((await r.json()) as { role: string }).role;
    };
    const M = ["tudocuatui:member"];
    const A = ["tudocuatui:admin"];
    expect(await roleFor(null, M)).toBe("user");
    expect(await roleFor(null, A)).toBe("admin");
    expect(await roleFor(SUB as UserId, M)).toBe("owner");
    expect(await roleFor(SUB as UserId, A)).toBe("owner");
  });

  it("member, admin2 and other:admin tokens get 403 forbidden on admin routes", async () => {
    const { base, token } = await startIdentity();
    for (const roles of [
      ["tudocuatui:member"],
      ["tudocuatui:member", "tudocuatui:admin2"],
      ["tudocuatui:member", "other:admin"],
    ]) {
      const h = { authorization: `Bearer ${await token({ roles })}` };
      expect((await fetch(base + "/api/admin/spend", { headers: h })).status).toBe(403);
      const put = await fetch(base + "/api/admin/ai-keys/claude", { method: "PUT", headers: h });
      expect(put.status).toBe(403);
    }
  });

  it("admin token passes the admin gate; PUT and DELETE ai-keys 403", async () => {
    const { base, token } = await startIdentity();
    const h = { authorization: `Bearer ${await token({ roles: ["tudocuatui:admin"] })}` };
    expect((await fetch(base + "/api/admin/spend", { headers: h })).status).not.toBe(403);
    for (const method of ["PUT", "DELETE"]) {
      const r = await fetch(base + "/api/admin/ai-keys/claude", { method, headers: h });
      expect(r.status).toBe(403);
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe("forbidden");
    }
  });

  it("owner with only tudocuatui:member passes the gate, PUT ai-keys included", async () => {
    const { base, token } = await startIdentity(null, SUB as UserId);
    const h = { authorization: `Bearer ${await token()}` };
    expect((await fetch(base + "/api/admin/spend", { headers: h })).status).not.toBe(403);
    const put = await fetch(base + "/api/admin/ai-keys/claude", { method: "PUT", headers: h });
    expect(put.status).not.toBe(403);
  });

  it('/healthz -> {status:"ok",auth:"identity"}', async () => {
    const { base } = await startIdentity();
    expect(await (await fetch(base + "/healthz")).json()).toEqual({
      status: "ok",
      auth: "identity",
    });
  });

  it("JWKS unavailable -> 503 auth_unavailable with Retry-After 30, no pool call", async () => {
    logs.length = 0;
    const calls: string[] = [];
    const pool = {
      query: async () => calls.push("query"),
      connect: async () => calls.push("connect"),
    };
    const { privateKey } = await generateKeyPair("ES256");
    const verifier = createIdentityVerifier({
      issuer: ISS,
      jwks: async () => {
        throw new Error("down");
      },
    });
    const server = http.createServer(
      createApp({
        pool,
        distDir: dir,
        auth: createIdentityAuth({ verifier }),
        authMode: "identity",
        log: (e) => logs.push(e),
      }),
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    servers.push(server);
    const tok = await new SignJWT({
      iss: ISS,
      aud: "tudocuatui",
      sub: SUB,
      jti: "jti-xyz-123",
      email_verified: true,
      roles: ["tudocuatui:member"],
    })
      .setProtectedHeader({ alg: "ES256", kid: "k1", typ: "at+jwt" })
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const res = await fetch(base + "/api/items", { headers: { Authorization: `Bearer ${tok}` } });
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("30");
    expect(await res.json()).toMatchObject({ error: { code: "auth_unavailable" } });
    expect(calls).toEqual([]);
    expect(logs).toContainEqual({ event: "auth_unavailable", code: "jwks_unavailable" });
    expect(logs.some((e) => (e as { event?: string }).event === "auth_denied")).toBe(false);
  });

  it("a token with jku -> 401 unauthorized, logged auth_denied key_in_header", async () => {
    logs.length = 0;
    const { base } = await startIdentity();
    const { privateKey } = await generateKeyPair("ES256");
    const tok = await new SignJWT({ iss: ISS, aud: "tudocuatui", sub: SUB })
      .setProtectedHeader({
        alg: "ES256",
        kid: "k1",
        typ: "at+jwt",
        jku: "https://evil.example/jwks.json",
      })
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
    const res = await fetch(base + "/api/items", { headers: { Authorization: `Bearer ${tok}` } });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "unauthorized" } });
    expect(logs).toContainEqual({ event: "auth_denied", code: "key_in_header" });
  });

  it("every /api route without a bearer, or with a bogus one -> 401, no pool call", async () => {
    const calls: string[] = [];
    const pool = {
      query: async () => calls.push("query"),
      connect: async () => calls.push("connect"),
    };
    const { base } = await startIdentity(pool);
    const id = "11111111-1111-4111-8111-111111111111";
    const routes: Array<[string, string]> = [
      ["GET", "/api/items"],
      ["GET", "/api/locations"],
      ["PUT", `/api/items/${id}`],
      ["DELETE", `/api/items/${id}`],
      ["POST", `/api/items/${id}/wear`],
      ["PUT", `/api/items/${id}/photo`],
      ["DELETE", `/api/items/${id}/photo`],
      ["GET", `/api/photos/${id}`],
      ["GET", "/api/ai-settings"],
      ["PUT", "/api/ai-settings"],
      ["POST", "/api/ai/tag-photo"],
      ["GET", "/api/auth/me"],
    ];
    for (const [method, p] of routes) {
      for (const headers of [{} as Record<string, string>, { Authorization: "Bearer x.y.z" }]) {
        const res = await fetch(base + p, { method, headers });
        expect(res.status, `${method} ${p}`).toBe(401);
        expect(await res.json()).toEqual({ error: { code: "unauthorized" } });
      }
    }
    expect(calls).toEqual([]);
  });

  it("a valid token reaches the API as the canonical sub; logs hold no token, sub, email or jti", async () => {
    const users: unknown[] = [];
    const pool = fakePool({
      query: async (sql: string, params?: unknown[]) => {
        users.push(params);
        return { rows: [], rowCount: 0 };
      },
    });
    const { base, token } = await startIdentity(pool);
    logs.length = 0;
    const t = await token();
    const res = await fetch(base + "/api/locations", { headers: { Authorization: `Bearer ${t}` } });
    expect(res.status).toBe(200);
    expect(JSON.stringify(users)).toContain(SUB);
    await new Promise((r) => setTimeout(r, 20));
    for (const bad of [await token({ aud: "other" }), "a.b.c"]) {
      await fetch(base + "/api/items", { headers: { Authorization: `Bearer ${bad}` } });
    }
    await new Promise((r) => setTimeout(r, 20));
    const denied = logs.filter((l) => l.event === "auth_denied");
    expect(denied).toEqual([
      { event: "auth_denied", code: "claim_aud" },
      { event: "auth_denied", code: "malformed" },
    ]);
    const all = JSON.stringify(logs);
    for (const secret of [t, SUB, "me@example.com", "jti-xyz-123"])
      expect(all).not.toContain(secret);
  });

  function recordingPool() {
    const calls: string[] = [];
    const pool = {
      query: async () => calls.push("query"),
      connect: async () => calls.push("connect"),
    };
    return { pool, calls };
  }
  const OTHER_OWNER = "55555555-5555-4555-8555-555555555555";

  it('GET /api/auth/me -> 200 {id, email, role:"user"} from the token, no-store, touch once, no pool call', async () => {
    const { pool, calls } = recordingPool();
    const touch = vi.fn(async () => ({ status: "ok" as const }));
    const { base, token } = await startIdentity(pool, toUserId(OTHER_OWNER) as UserId, {
      accountStore: {
        touch,
        listForAdmin: async () => ({ accounts: [], nextCursor: null }),
      } as never,
    });
    const res = await fetch(base + "/api/auth/me", {
      headers: { Authorization: `Bearer ${await token()}` },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ id: SUB, email: "me@example.com", role: "user" });
    expect(touch).toHaveBeenCalledTimes(1);
    expect(touch).toHaveBeenCalledWith(SUB, "me@example.com", { isAdmin: false });
    expect(calls).toEqual([]);
  });

  it("GET /api/auth/me: touch rejects -> still 200; log has event account_touch with a code only", async () => {
    const touch = vi.fn(async () => {
      throw Object.assign(new Error("boom me@example.com"), { code: "57P01" });
    });
    const { base, token } = await startIdentity(null, null, {
      accountStore: {
        touch,
        listForAdmin: async () => ({ accounts: [], nextCursor: null }),
      } as never,
    });
    const res = await fetch(base + "/api/auth/me", {
      headers: { Authorization: `Bearer ${await token()}` },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: SUB, email: "me@example.com", role: "user" });
    const entry = logs.find((e) => e.event === "account_touch");
    expect(entry).toMatchObject({ code: "57P01" });
    const all = JSON.stringify(logs);
    expect(all).not.toContain(SUB);
    expect(all).not.toContain("me@example.com");
  });

  it("GET /api/admin/accounts: member token -> 403 forbidden; admin token and owner -> 200", async () => {
    const listForAdmin = vi.fn(async () => ({ accounts: [], nextCursor: null }));
    const extra = {
      accountStore: { touch: async () => ({ status: "ok" as const }), listForAdmin } as never,
    };
    const a = await startIdentity(null, null, extra);
    const r403 = await fetch(a.base + "/api/admin/accounts", {
      headers: { authorization: `Bearer ${await a.token({ roles: ["tudocuatui:member"] })}` },
    });
    expect(r403.status).toBe(403);
    expect(((await r403.json()) as { error: { code: string } }).error.code).toBe("forbidden");
    expect(listForAdmin).not.toHaveBeenCalled();
    const r200 = await fetch(a.base + "/api/admin/accounts", {
      headers: { authorization: `Bearer ${await a.token({ roles: ["tudocuatui:admin"] })}` },
    });
    expect(r200.status).toBe(200);
    expect(await r200.json()).toEqual({ accounts: [], nextCursor: null });
    const o = await startIdentity(null, SUB as UserId, extra);
    const ro = await fetch(o.base + "/api/admin/accounts", {
      headers: { authorization: `Bearer ${await o.token()}` },
    });
    expect(ro.status).toBe(200);
  });

  it("GET /api/admin/accounts/:id: member 403; admin and owner 200; bad id 400; unknown 404; zero Drive calls", async () => {
    const ID = "44444444-4444-4444-8444-444444444444";
    const driveCalls: string[] = [];
    const drive = new Proxy(
      {},
      {
        get: (_t, name) => () => {
          driveCalls.push(String(name));
          throw new Error("drive must not be called");
        },
      },
    );
    const getAccount = vi.fn(async ({ userId }: { userId: string }) =>
      userId === ID ? { account: { userId }, grants: [] } : null,
    );
    const extra = {
      drive: drive as never,
      accountStore: { touch: async () => ({ status: "ok" as const }), getAccount } as never,
    };
    const a = await startIdentity(null, null, extra);
    const get = (base: string, tok: string, id: string) =>
      fetch(`${base}/api/admin/accounts/${id}`, { headers: { authorization: `Bearer ${tok}` } });
    const member = await a.token({ roles: ["tudocuatui:member"] });
    expect((await get(a.base, member, ID)).status).toBe(403);
    expect(getAccount).not.toHaveBeenCalled();
    const adminTok = await a.token({ roles: ["tudocuatui:admin"] });
    const ok = await get(a.base, adminTok, ID);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ account: { userId: ID }, grants: [] });
    expect((await get(a.base, adminTok, "not-a-uuid")).status).toBe(400);
    expect((await get(a.base, adminTok, "55555555-5555-4555-8555-555555555555")).status).toBe(404);
    const o = await startIdentity(null, SUB as UserId, extra);
    expect((await get(o.base, await o.token(), ID)).status).toBe(200);
    expect(driveCalls).toEqual([]);
  });

  it("GET /api/admin/accounts with a Drive stub that records and throws -> 200, zero Drive calls", async () => {
    const driveCalls: string[] = [];
    const drive = new Proxy(
      {},
      {
        get: (_t, name) => () => {
          driveCalls.push(String(name));
          throw new Error("drive must not be called");
        },
      },
    );
    const { base, token } = await startIdentity(null, null, {
      drive: drive as never,
      accountStore: {
        touch: async () => ({ status: "ok" as const }),
        listForAdmin: async () => ({ accounts: [], nextCursor: null }),
      } as never,
    });
    const res = await fetch(base + "/api/admin/accounts", {
      headers: { authorization: `Bearer ${await token({ roles: ["tudocuatui:admin"] })}` },
    });
    expect(res.status).toBe(200);
    expect(driveCalls).toEqual([]);
  });

  it('GET /api/auth/me as TUDO_OWNER_SUB -> role "owner"', async () => {
    const { base, token } = await startIdentity(null, toUserId(SUB) as UserId);
    const res = await fetch(base + "/api/auth/me", {
      headers: { Authorization: `Bearer ${await token()}` },
    });
    expect(await res.json()).toEqual({ id: SUB, email: "me@example.com", role: "owner" });
  });

  it("GET /api/auth/me without an email claim -> email null", async () => {
    const { base, token } = await startIdentity();
    const res = await fetch(base + "/api/auth/me", {
      headers: { Authorization: `Bearer ${await token({ email: undefined })}` },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: SUB, email: null, role: "user" });
  });

  it("GET /api/auth/me while JWKS is unavailable -> 503 auth_unavailable, Retry-After 30", async () => {
    const { pool, calls } = recordingPool();
    const { privateKey } = await generateKeyPair("ES256");
    const verifier = createIdentityVerifier({
      issuer: ISS,
      jwks: async () => {
        throw new Error("down");
      },
    });
    const server = http.createServer(
      createApp({
        pool,
        distDir: dir,
        auth: createIdentityAuth({ verifier }),
        authMode: "identity",
        log: (e) => logs.push(e),
      }),
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    servers.push(server);
    const tok = await new SignJWT({
      iss: ISS,
      aud: "tudocuatui",
      sub: SUB,
      jti: "jti-xyz-123",
      email_verified: true,
      roles: ["tudocuatui:member"],
    })
      .setProtectedHeader({ alg: "ES256", kid: "k1", typ: "at+jwt" })
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const res = await fetch(base + "/api/auth/me", { headers: { Authorization: `Bearer ${tok}` } });
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("30");
    expect(await res.json()).toMatchObject({ error: { code: "auth_unavailable" } });
    expect(calls).toEqual([]);
  });

  it("/api/auth/me other methods -> 405 Allow: GET", async () => {
    const { pool, calls } = recordingPool();
    const { base, token } = await startIdentity(pool);
    const t = await token();
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD"]) {
      const res = await fetch(base + "/api/auth/me", {
        method,
        headers: { Authorization: `Bearer ${t}` },
      });
      expect(res.status, method).toBe(405);
      expect(res.headers.get("allow"), method).toBe("GET");
      if (method !== "HEAD") {
        expect(await res.json()).toMatchObject({ error: { code: "method_not_allowed" } });
      }
    }
    expect(calls).toEqual([]);
  });

  it("GET /api/auth/me logs only the route line; no token, sub, email or jti", async () => {
    const spies = (["log", "error", "warn", "info", "debug"] as const).map((m) =>
      vi.spyOn(console, m),
    );
    const { base, token } = await startIdentity();
    logs.length = 0;
    const t = await token();
    const ok = await fetch(base + "/api/auth/me", { headers: { Authorization: `Bearer ${t}` } });
    expect(ok.status).toBe(200);
    const bad = await fetch(base + "/api/auth/me", {
      headers: { Authorization: `Bearer ${await token({ aud: "other" })}` },
    });
    expect(bad.status).toBe(401);
    await new Promise((r) => setTimeout(r, 20));
    const lines = logs.filter((l) => l.route === "/api/auth/me");
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(Object.keys(l).sort()).toEqual(["id", "method", "ms", "route", "status", "ts"]);
    }
    const all = JSON.stringify(logs);
    for (const secret of [t, SUB, "me@example.com", "jti-xyz-123"])
      expect(all).not.toContain(secret);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });

  it("/api/auth/me path variants -> 404", async () => {
    const { base, token } = await startIdentity();
    const t = await token();
    for (const p of ["/api/auth", "/api/auth/me/", "/api/auth/ME", "/api/auth/me/x"]) {
      const res = await fetch(base + p, { headers: { Authorization: `Bearer ${t}` } });
      expect(res.status, p).toBe(404);
      expect(await res.json()).toMatchObject({ error: { code: "not_found" } });
    }
  });
});

describe("account deletion write gate (F-1204.1)", () => {
  const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const put = (base: string, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/items/${ID}`, {
      method: "PUT",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ name: "x" }),
    });
  const spyPool = () => {
    const calls: string[] = [];
    const stub = {
      query: async (sql: string) => {
        calls.push(sql);
        return { rows: [], rowCount: 0 };
      },
    };
    return { calls, pool: fakePool(stub) };
  };

  it("isWriteBlocked true -> 403 account_deletion_pending for non-GET, the handler is not reached; GET never asks", async () => {
    const isWriteBlocked = vi.fn(async () => true);
    const { pool, calls } = spyPool();
    const base = await start({ pool, accountDeletion: { isWriteBlocked } });
    for (const [method, url] of [
      ["PUT", `/api/items/${ID}`],
      ["DELETE", `/api/items/${ID}`],
      ["POST", "/api/restore"],
    ]) {
      const res = await fetch(base + url, { method });
      expect(res.status, method + url).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "account_deletion_pending" } });
    }
    expect(isWriteBlocked).toHaveBeenCalledWith(OWNER_A);
    expect(calls).toEqual([]);
    isWriteBlocked.mockClear();
    const get = await fetch(`${base}/api/items`);
    expect(get.status).toBe(200);
    expect(isWriteBlocked).not.toHaveBeenCalled();
  });

  it("isWriteBlocked false -> the request goes on to its route", async () => {
    const { pool, calls } = spyPool();
    const base = await start({ pool, accountDeletion: { isWriteBlocked: async () => false } });
    const res = await put(base);
    expect(res.status).not.toBe(403);
    expect(calls.length).toBeGreaterThan(0);
  });

  it("isWriteBlocked throws -> 503 db_unavailable, the log has a code only", async () => {
    logs.length = 0;
    const base = await start({
      accountDeletion: {
        isWriteBlocked: async () => {
          throw Object.assign(new Error("secret detail"), { code: "57P01" });
        },
      },
    });
    const res = await put(base);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: { code: "db_unavailable" } });
    const entry = logs.find((e) => e.event === "account_deletion_gate");
    expect(entry).toMatchObject({ code: "57P01" });
    expect(JSON.stringify(logs)).not.toContain("secret detail");
  });

  it("the owner never asks; a cross-site POST is 403 forbidden_origin before the gate", async () => {
    const isWriteBlocked = vi.fn(async () => true);
    const owner = await start({ accountDeletion: { isWriteBlocked }, ownerSub: OWNER_A });
    const res = await put(owner);
    expect(res.status).not.toBe(403);
    expect(isWriteBlocked).not.toHaveBeenCalled();
    const other = await start({ accountDeletion: { isWriteBlocked } });
    const cross = await put(other, { "sec-fetch-site": "cross-site" });
    expect(cross.status).toBe(403);
    expect(await cross.json()).toMatchObject({ error: { code: "forbidden_origin" } });
    expect(isWriteBlocked).not.toHaveBeenCalled();
  });

  it("busy probe: an upload in flight for A makes the default engine defer A's purge as busy; the busy sum names every slot kind", async () => {
    const lines: Record<string, unknown>[] = [];
    let claimed = false;
    const calls: string[] = [];
    const stub = {
      query: async (sql: string) => {
        calls.push(sql);
        if (sql.includes("update account_deletions set state = 'purging'") && !claimed) {
          claimed = true;
          return {
            rows: [
              { id: "1", user_id: OWNER_A, requested_by: OWNER_A, attempts: 1, drive_failures: 0 },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("select exists")) return { rows: [{ blocked: false }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      },
    };
    const handler = createApp({
      pool: fakePool(stub) as never,
      drive: {} as never, // the upload route needs a Drive client before it takes a slot
      distDir: dir,
      auth: fixedAuth(OWNER_A),
      log: (e) => lines.push(e),
    });
    const server = http.createServer(handler);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    servers.push(server);
    const port = (server.address() as AddressInfo).port;
    const sock = net.connect(port, "127.0.0.1");
    sock.write(
      `PUT /api/items/${ID}/photo HTTP/1.1\r\nHost: x\r\nContent-Type: image/jpeg\r\nContent-Length: 1000\r\n\r\n0123456789`,
    );
    await new Promise((r) => setTimeout(r, 150)); // the slot is held while the body is read
    const engine = handler.accountDeletion as unknown as { runDue(): Promise<unknown> };
    expect(await engine.runDue()).toEqual({ done: 0, deferred: 1, failed: 0 });
    expect(lines.find((l) => l.event === "account_deletion" && l.action === "run")).toMatchObject({
      code: "busy",
    });
    sock.destroy();
    const src = fs.readFileSync(path.join(import.meta.dirname, "app.js"), "utf8");
    const busy = src.slice(src.indexOf("const busy"), src.indexOf("const deletion"));
    for (const k of [
      "photoSlots",
      "backup.slots",
      "characterSlots",
      "tagSlots",
      "suggestSlots",
      "renderSlots",
    ]) {
      expect(busy, k).toContain(k);
    }
  });
});

describe("admin deletion routes wiring (F-1204.2)", () => {
  const T = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const url = (base: string) => `${base}/api/admin/accounts/${T}/deletion`;
  const stub = () => ({
    isWriteBlocked: async () => false,
    preview: vi.fn(async () => ({
      account: { itemCount: 1, photoCount: 2, renderCount: 3, renderBytes: 4 },
      protected: null,
      confirmIdentifier: "a@b.c",
      job: null,
    })),
    schedule: vi.fn(async () => ({ status: "scheduled", purgeAfter: "2026-12-21T00:00:00.000Z" })),
    cancel: vi.fn(async () => ({ status: "cancelled" })),
  });

  it("a member gets 403 forbidden on GET/PUT/DELETE and the engine is not called", async () => {
    const engine = stub();
    const base = await start({ accountDeletion: engine, ownerSub: null });
    for (const method of ["GET", "PUT", "DELETE"]) {
      const res = await fetch(url(base), { method, body: method === "PUT" ? "{}" : undefined });
      expect(res.status, method).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
    }
    expect(engine.preview).not.toHaveBeenCalled();
    expect(engine.schedule).not.toHaveBeenCalled();
    expect(engine.cancel).not.toHaveBeenCalled();
  });

  it("POST -> 405 with Allow; a cross-site PUT -> 403 forbidden_origin", async () => {
    const engine = stub();
    const base = await start({ accountDeletion: engine, isAdmin: true });
    const post = await fetch(url(base), { method: "POST" });
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, PUT, DELETE");
    const cross = await fetch(url(base), {
      method: "PUT",
      headers: { "sec-fetch-site": "cross-site", "content-type": "application/json" },
      body: JSON.stringify({ confirm: "a@b.c" }),
    });
    expect(cross.status).toBe(403);
    expect(await cross.json()).toMatchObject({ error: { code: "forbidden_origin" } });
    expect(engine.schedule).not.toHaveBeenCalled();
  });

  it("an admin and the owner reach the engine on GET", async () => {
    const engine = stub();
    const admin = await start({ accountDeletion: engine, isAdmin: true });
    const a = await fetch(url(admin));
    expect(a.status).toBe(200);
    expect(await a.json()).toMatchObject({ counts: { items: 1, renderBytes: 4 } });
    expect(engine.preview).toHaveBeenCalledWith(T, { actorUserId: OWNER_A, origin: "admin" });
    const owner = await start({ accountDeletion: engine, ownerSub: OWNER_A });
    expect((await fetch(url(owner))).status).toBe(200);
  });
});
