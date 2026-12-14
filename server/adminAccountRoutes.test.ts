// @vitest-environment node
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { encodeCursor } from "./accounts.js";
import { handleAdminAccounts, parseAccountsQuery } from "./adminAccountRoutes.js";

const U = "11111111-1111-4111-8111-111111111111";

function run(
  over: {
    method?: string;
    query?: string;
    isAdmin?: boolean;
    store?: unknown;
  } = {},
) {
  const res = {
    statusCode: 0,
    body: "",
    setHeader() {},
    writeHead(c: number) {
      this.statusCode = c;
      return this;
    },
    end(b: string) {
      this.body = b;
    },
  };
  const store =
    "store" in over
      ? over.store
      : { listForAdmin: vi.fn(async () => ({ accounts: [], nextCursor: null })) };
  const logs: Record<string, unknown>[] = [];
  const p = handleAdminAccounts(
    { method: over.method ?? "GET" } as IncomingMessage,
    res as unknown as ServerResponse,
    {
      query: over.query ?? "",
      userId: U,
      ownerSub: null,
      isAdmin: over.isAdmin ?? true,
      accounts: store as never,
      photoCap: () => 500,
      id: "r1",
      log: (e) => logs.push(e),
    },
  );
  return { p, res, store: store as { listForAdmin: ReturnType<typeof vi.fn> } | null, logs };
}

describe("handleAdminAccounts", () => {
  it("canAdmin false -> 403 and store not called", async () => {
    const r = run({ isAdmin: false });
    await r.p;
    expect(r.res.statusCode).toBe(403);
    expect(r.store?.listForAdmin).not.toHaveBeenCalled();
  });

  it("POST -> 405; store null -> 503; store throws -> 503 db_unavailable", async () => {
    const a = run({ method: "POST" });
    await a.p;
    expect(a.res.statusCode).toBe(405);
    const b = run({ store: null });
    await b.p;
    expect(b.res.statusCode).toBe(503);
    const c = run({
      store: {
        listForAdmin: async () => {
          throw new Error("x");
        },
      },
    });
    await c.p;
    expect(c.res.statusCode).toBe(503);
    expect(c.res.body).toContain("db_unavailable");
  });

  it("200 passes limit and cursor to the store; logs have no ids", async () => {
    const r = run({ query: `limit=5&cursor=${encodeCursor(null, U)}` });
    await r.p;
    expect(r.res.statusCode).toBe(200);
    expect(r.store?.listForAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 5, cursor: { lastActiveOn: null, userId: U } }),
    );
    expect(JSON.stringify(r.logs)).not.toContain(U);
  });
});

describe("parseAccountsQuery", () => {
  it("default limit 20 and no cursor", () => {
    expect(parseAccountsQuery("")).toEqual({ ok: true, value: { limit: 20, cursor: null } });
  });

  it("limit 0, 51, 1.5, abc -> 400 limit invalid; duplicate; unknown; bad cursor", () => {
    for (const l of ["0", "51", "1.5", "abc"]) {
      expect(parseAccountsQuery(`limit=${l}`)).toEqual({
        ok: false,
        field: "limit",
        reason: "invalid",
      });
    }
    expect(parseAccountsQuery("limit=1&limit=2")).toEqual({
      ok: false,
      field: "limit",
      reason: "duplicate",
    });
    expect(parseAccountsQuery("x=1")).toEqual({ ok: false, field: "x", reason: "unknown" });
    expect(parseAccountsQuery("cursor=zzz")).toEqual({
      ok: false,
      field: "cursor",
      reason: "invalid",
    });
  });
});
