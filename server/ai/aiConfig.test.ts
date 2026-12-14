// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AI_CONFIG_TTL_MS, createAiConfig, readCapMicroUsd } from "./aiConfig.js";

const ROW = {
  price_photo_fill: 1,
  price_suggest: 1,
  price_outfit_render: 13,
  monthly_cap_micro_usd: 20_000_000,
  tryon_enabled: true,
  updated_at: new Date(0),
};

/** A pool whose transaction answers `read()` for the select; counts reads. */
function fakeConfigPool(read: () => Promise<{ rows: unknown[] }>) {
  const state = { reads: 0 };
  const client = {
    query: vi.fn(async (sql: string) => {
      if (/^select price_photo_fill/.test(sql)) {
        state.reads++;
        return read();
      }
      return { rows: [] };
    }),
    release: vi.fn(),
  };
  return { state, pool: { connect: async () => client, query: client.query } };
}

describe("createAiConfig", () => {
  it("get reads once and serves the cache within AI_CONFIG_TTL_MS; reads again after ttl (fake now)", async () => {
    let t = 1000;
    const { state, pool } = fakeConfigPool(async () => ({ rows: [ROW] }));
    const cfg = createAiConfig(pool as never, { now: () => t });
    const a = await cfg.get();
    expect(a.prices).toEqual({ photo_fill: 1, suggest: 1, outfit_render: 13 });
    t += AI_CONFIG_TTL_MS - 1;
    expect(await cfg.get()).toBe(a);
    expect(state.reads).toBe(1);
    t += 1;
    await cfg.get();
    expect(state.reads).toBe(2);
  });

  it("concurrent misses share one DB read", async () => {
    const { state, pool } = fakeConfigPool(async () => ({ rows: [ROW] }));
    const cfg = createAiConfig(pool as never);
    const all = await Promise.all([cfg.get(), cfg.get(), cfg.get()]);
    expect(state.reads).toBe(1);
    expect(all[1]).toBe(all[0]);
  });

  it("a failed read rejects, is not cached, and the next get retries; an expired cache is never served after a failure", async () => {
    let t = 0;
    let fail = false;
    const { state, pool } = fakeConfigPool(async () => {
      if (fail) throw new Error("db down");
      return { rows: [ROW] };
    });
    const cfg = createAiConfig(pool as never, { now: () => t });
    await cfg.get();
    t += AI_CONFIG_TTL_MS;
    fail = true;
    await expect(cfg.get()).rejects.toThrow("db down");
    await expect(cfg.get()).rejects.toThrow("db down");
    expect(state.reads).toBe(3);
    fail = false;
    await expect(cfg.get()).resolves.toMatchObject({ capMicroUsd: 20_000_000 });
  });

  it("0 rows, 2 rows or an invalid row reject", async () => {
    for (const rows of [[], [ROW, ROW], [{ ...ROW, price_suggest: 101 }]]) {
      const { pool } = fakeConfigPool(async () => ({ rows }));
      await expect(createAiConfig(pool as never).get()).rejects.toThrow("ai config invalid");
    }
  });

  it("invalidate forces the next read; an invalidate during an in-flight read stops that result from being cached", async () => {
    const { state, pool } = fakeConfigPool(async () => ({ rows: [ROW] }));
    const cfg = createAiConfig(pool as never);
    await cfg.get();
    cfg.invalidate();
    await cfg.get();
    expect(state.reads).toBe(2);

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let first = true;
    const slow = fakeConfigPool(async () => {
      if (first) {
        first = false;
        await gate;
      }
      return { rows: [ROW] };
    });
    const c2 = createAiConfig(slow.pool as never);
    const inflight = c2.get();
    await vi.waitFor(() => expect(slow.state.reads).toBe(1));
    c2.invalidate();
    release();
    await inflight;
    await c2.get();
    expect(slow.state.reads).toBe(2);
  });
});

describe("readCapMicroUsd", () => {
  const client = (rows: unknown[]) => ({ query: async () => ({ rows }) });
  it("0 rows, 2 rows, out of range, non-integer -> throws; valid -> number", async () => {
    const r = (v: unknown) => ({ monthly_cap_micro_usd: v });
    await expect(readCapMicroUsd(client([]))).rejects.toThrow("ai config invalid");
    await expect(readCapMicroUsd(client([r(1), r(1)]))).rejects.toThrow("ai config invalid");
    await expect(readCapMicroUsd(client([r(-1)]))).rejects.toThrow("ai config invalid");
    await expect(readCapMicroUsd(client([r(20_000_001)]))).rejects.toThrow("ai config invalid");
    await expect(readCapMicroUsd(client([r(1.5)]))).rejects.toThrow("ai config invalid");
    await expect(readCapMicroUsd(client([r("5")]))).rejects.toThrow("ai config invalid");
    expect(await readCapMicroUsd(client([r(0)]))).toBe(0);
    expect(await readCapMicroUsd(client([r(20_000_000)]))).toBe(20_000_000);
  });
});

const A = "11111111-1111-4111-8111-111111111111";
const NEXT = {
  prices: { photo_fill: 2, suggest: 1, outfit_render: 13 },
  capMicroUsd: 20_000_000,
  tryOnEnabled: true,
};

/** A pool whose client logs every statement; `stored` is the locked row, the update returns the new one. */
function fakeAdminPool(stored: Record<string, unknown> = ROW, opts: { failAudit?: boolean } = {}) {
  const sqls: string[] = [];
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      sqls.push(sql.replace(/\s+/g, " ").trim());
      if (/^select price_photo_fill/.test(sql)) return { rows: [stored] };
      if (/^update ai_config/.test(sql)) {
        const p = params as any[];
        return {
          rowCount: 1,
          rows: [
            {
              price_photo_fill: p[0],
              price_suggest: p[1],
              price_outfit_render: p[2],
              monthly_cap_micro_usd: p[3],
              tryon_enabled: p[4],
              updated_at: new Date(p[5]),
            },
          ],
        };
      }
      if (/^insert into admin_audit/.test(sql) && opts.failAudit) throw new Error("audit down");
      return { rows: [] };
    }),
    release: vi.fn(),
  };
  return { sqls, client, pool: { connect: async () => client } };
}
const dml = (sqls: string[]) =>
  sqls
    .filter((q) => /^(update|insert) /.test(q))
    .map((q) => q.split(" ")[0] + " " + q.split(" ")[1]);

/** Cached-path reads: the plain config select, not the `for update` one inside update(). */
const cachedReads = (sqls: string[]) =>
  sqls.filter((q) => /^select price_photo_fill/.test(q) && !/for update$/.test(q)).length;

describe("readFresh and update (F-1201.4)", () => {
  it("readFresh reads through the read-only ai-config tx, never serves or fills the cache", async () => {
    const { state, pool } = fakeConfigPool(async () => ({ rows: [ROW] }));
    const cfg = createAiConfig(pool as never);
    await cfg.get();
    await cfg.readFresh();
    await cfg.readFresh();
    expect(state.reads).toBe(3);
    await cfg.get();
    expect(state.reads).toBe(3);
    expect(pool.query.mock.calls.some(([q]: [string]) => /begin read only/.test(q))).toBe(true);
  });

  it("update: non-owner raise is forbidden_raise with no UPDATE, no audit insert and the cache kept; a lower by a non-owner updates, audits last, commits, then the cache is dropped", async () => {
    const { sqls, pool } = fakeAdminPool({ ...ROW, monthly_cap_micro_usd: 5_000_000 });
    const cfg = createAiConfig(pool as never);
    await cfg.get();
    expect(cachedReads(sqls)).toBe(1);
    expect(
      await cfg.update({ ...NEXT, capMicroUsd: 6_000_000 }, { actorUserId: A, canRaiseCap: false }),
    ).toEqual({
      status: "forbidden_raise",
    });
    expect(dml(sqls)).toEqual([]);
    expect(sqls.at(-1)).toBe("commit");
    expect(sqls.some((q) => /for update$/.test(q))).toBe(true);
    await cfg.get();
    expect(cachedReads(sqls)).toBe(1);

    const r = await cfg.update(
      { ...NEXT, capMicroUsd: 4_000_000 },
      { actorUserId: A, canRaiseCap: false },
    );
    expect(r.status).toBe("ok");
    const tail = sqls.slice(sqls.lastIndexOf("begin"));
    expect(dml(tail)).toEqual(["update ai_config", "insert into"]);
    expect(tail.at(-1)).toBe("commit");
    expect(tail.at(-2)).toMatch(/^insert into admin_audit/);
    const afterUpdate = sqls.length;
    await cfg.get();
    expect(cachedReads(sqls)).toBe(2);
    expect(sqls.slice(afterUpdate).some((q) => /^select price_photo_fill/.test(q))).toBe(true);
    await cfg.get();
    expect(cachedReads(sqls)).toBe(2);
  });

  it("update: equal values return the stored row with no UPDATE or audit; a failing audit insert rejects and keeps the cache; invalid actorUserId throws before any query", async () => {
    const same = fakeAdminPool();
    const cfg = createAiConfig(same.pool as never);
    const r = await cfg.update(
      {
        prices: { photo_fill: 1, suggest: 1, outfit_render: 13 },
        capMicroUsd: 20_000_000,
        tryOnEnabled: true,
      },
      { actorUserId: A, canRaiseCap: false },
    );
    expect(r).toMatchObject({ status: "ok", config: { capMicroUsd: 20_000_000 } });
    expect(dml(same.sqls)).toEqual([]);

    const failing = fakeAdminPool(ROW, { failAudit: true });
    const cfg2 = createAiConfig(failing.pool as never);
    await cfg2.get();
    expect(cachedReads(failing.sqls)).toBe(1);
    const reads = failing.sqls.length;
    await expect(cfg2.update(NEXT, { actorUserId: A, canRaiseCap: true })).rejects.toThrow(
      "audit down",
    );
    expect(failing.sqls).toContain("rollback");
    expect(failing.sqls.slice(reads).includes("commit")).toBe(false);
    await cfg2.get();
    expect(cachedReads(failing.sqls)).toBe(1);

    const none = fakeAdminPool();
    await expect(
      createAiConfig(none.pool as never).update(NEXT, { actorUserId: "nope", canRaiseCap: true }),
    ).rejects.toThrow("actorUserId required");
    expect(none.sqls).toEqual([]);
  });
});

describe("static source rules", () => {
  const server = path.resolve(import.meta.dirname, "..");
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const f = path.join(dir, n);
      return statSync(f).isDirectory() ? (n === "node_modules" ? [] : walk(f)) : [f];
    });
  const src = walk(server).filter((f) => /\.js$/.test(f));
  const base = (fs: string[]) => fs.map((f) => path.basename(f)).sort();
  const text = (f: string) => readFileSync(f, "utf8");

  it("only aiConfig.js and db.js hold ai_config SQL / withAiConfig; nothing mentions MONTHLY_CAP_MICRO_USD", () => {
    expect(
      base(
        src.filter((f) => /\b(?:from|update|into|table)\s+ai_config\b|withAiConfig/.test(text(f))),
      ),
    ).toEqual(["aiConfig.js", "db.js"]);
    expect(src.filter((f) => /MONTHLY_CAP_MICRO_USD/.test(text(f)))).toEqual([]);
  });

  it("spend.js, paidCall.js, creditsRoute.js, renderPlan.js and renderLookup.js never use CREDIT_PRICES", () => {
    for (const n of ["spend", "paidCall", "creditsRoute", "renderPlan", "renderLookup"]) {
      expect(text(path.join(server, "ai", `${n}.js`)), n).not.toMatch(/CREDIT_PRICES/);
    }
  });
});
