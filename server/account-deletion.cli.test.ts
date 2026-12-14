// @vitest-environment node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { main } from "./account-deletion.js";
import { FAKE, fakeEnv } from "./test/fake-drive.js";

const entry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "account-deletion.js");

function run(env: Record<string, string>, args: string[] = []) {
  return spawnSync(process.execPath, [entry, ...args], { env, encoding: "utf8", timeout: 10_000 });
}

function harness(engine: Record<string, unknown>) {
  const out: string[] = [];
  const err: string[] = [];
  const ended = vi.fn(async () => {});
  const opts = {
    env: { ...fakeEnv, DATABASE_URL: "postgres://u:p@127.0.0.1:1/d" },
    log: (l: string) => out.push(l),
    error: (l: string) => err.push(l),
    makePool: (() => ({ end: ended })) as never,
    makeClient: (() => ({})) as never,
    makeEngine: ((deps: { busy: () => number }) => {
      engine.deps = deps;
      return engine;
    }) as never,
  };
  return { out, err, ended, opts };
}

describe("account-deletion CLI", () => {
  it("without Google env exits 2 'drive not configured'; partial env prints names only; no DATABASE_URL exits 2", () => {
    expect(run({}).stderr).toContain("drive not configured");
    expect(run({}).status).toBe(2);
    const p = run({ GOOGLE_CLIENT_ID: FAKE.clientId });
    expect(p.status).toBe(2);
    expect(p.stdout + p.stderr).not.toContain(FAKE.clientId);
    const d = run(fakeEnv);
    expect(d.status).toBe(2);
    expect(d.stderr).toContain("DATABASE_URL is not set");
  });

  it("bad --limit, unknown flag and positionals exit 2 with usage", () => {
    for (const args of [
      ["--limit", "0"],
      ["--limit", "21"],
      ["--limit", "x"],
      ["--bogus"],
      ["stray"],
    ]) {
      const r = run(fakeEnv, args);
      expect(r.status, args.join(" ")).toBe(2);
      expect(r.stderr).toContain("usage:");
    }
  });

  it("no args is a dry run: prints due and purging, claims nothing, exit 0", async () => {
    const runDue = vi.fn();
    const h = harness({ dueCounts: async () => ({ due: 2, purging: 1 }), runDue });
    expect(await main({ ...h.opts, argv: [] })).toBe(0);
    expect(h.out).toEqual(["due 2 purging 1"]);
    expect(runDue).not.toHaveBeenCalled();
    expect(h.ended).toHaveBeenCalled();
  });

  it("--apply runs runDue with the limit and busy = 0 and prints done/deferred/failed", async () => {
    const runDue = vi.fn(async () => ({ done: 1, deferred: 2, failed: 0 }));
    const engine: Record<string, unknown> = { runDue };
    const h = harness(engine);
    expect(await main({ ...h.opts, argv: ["--apply", "--limit", "3"] })).toBe(0);
    expect(runDue).toHaveBeenCalledWith({ limit: 3 });
    expect(h.out).toEqual(["done 1 deferred 2 failed 0"]);
    expect((engine.deps as { busy: () => number }).busy()).toBe(0);
  });

  it("a failed job exits 1; an engine error exits 1 with a fixed message", async () => {
    const h = harness({ runDue: async () => ({ done: 0, deferred: 0, failed: 1 }) });
    expect(await main({ ...h.opts, argv: ["--apply"] })).toBe(1);
    const h2 = harness({
      runDue: async () => {
        throw new Error("secret me@example.com");
      },
    });
    expect(await main({ ...h2.opts, argv: ["--apply"] })).toBe(1);
    expect(h2.err).toEqual(["deletion failed"]);
  });

  it("a set but invalid TUDO_OWNER_SUB exits 2 'config error: TUDO_OWNER_SUB' without the value", async () => {
    const h = harness({});
    h.opts.env = { ...h.opts.env, TUDO_OWNER_SUB: "not-a-uuid-secret" } as typeof h.opts.env;
    expect(await main({ ...h.opts, argv: [] })).toBe(2);
    expect(h.err).toEqual(["config error: TUDO_OWNER_SUB"]);
  });
});
