// @vitest-environment node
import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { fixedAuth, OWNER_A, OWNER_B } from "../test/auth.js";
import { failingAiConfig, fakeAiConfig } from "../test/aiConfig.js";
import { fakeAppKeys, fakeCredits, fakeSpend } from "../test/fake-ai.js";
import { fakePool } from "../test/fake-pool.js";
import { importKek } from "./crypto.js";
import { SHARED_IMAGE, SHARED_TEXT } from "./shared.js";

const URL_ = "/api/ai/credits";
const servers: http.Server[] = [];
afterAll(async () => {
  await Promise.all(
    servers.map((s) => {
      s.closeAllConnections();
      return new Promise((r) => s.close(r));
    }),
  );
});

async function start(
  opts: {
    ai?: boolean;
    auth?: boolean;
    creditsNull?: boolean;
    spendNull?: boolean;
    appKeysNull?: boolean;
    aiConfig?: { get(): Promise<any>; invalidate(): void } | null;
    credits?: Parameters<typeof fakeCredits>[0];
    spend?: Parameters<typeof fakeSpend>[0];
    appKeys?: Parameters<typeof fakeAppKeys>[0];
  } = {},
) {
  const kek = await importKek(Buffer.alloc(32, 3).toString("base64"));
  const appKeys = fakeAppKeys(opts.appKeys);
  const credits = fakeCredits(opts.credits);
  const spend = fakeSpend(opts.spend);
  const logs: Record<string, unknown>[] = [];
  const server = http.createServer(
    createApp({
      // createApp falls back to a pool-backed store for a null fake, so a null case runs without a pool.
      pool: (opts.creditsNull || opts.spendNull || opts.appKeysNull || opts.aiConfig === null
        ? null
        : fakePool({ query: async () => ({ rows: [] }) })) as never,
      ai:
        opts.ai === false
          ? null
          : {
              kek,
              appKeys: (opts.appKeysNull ? null : appKeys) as never,
              credits: (opts.creditsNull ? null : credits) as never,
              spend: (opts.spendNull ? null : spend) as never,
              aiConfig: (opts.aiConfig === undefined ? fakeAiConfig() : opts.aiConfig) as never,
            },
      distDir: "/nonexistent",
      auth:
        opts.auth === false
          ? {
              authenticate: async () => ({ ok: false as const, status: 401, code: "unauthorized" }),
            }
          : fixedAuth(OWNER_A),
      log: (e: Record<string, unknown>) => logs.push(e),
    } as never),
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, logs, appKeys, credits, spend };
}

const code = async (res: Response) => ((await res.json()) as { error: { code: string } }).error;

describe("GET /api/ai/credits", () => {
  it("200 shape: exact keys; balance has only period/monthly/lasting/total even with an extra ledger field; costs exactly photo_fill, suggest and outfit_render (13); render {provider, capReached, enabled}; no spend numbers", async () => {
    const s = await start({ credits: { extra: { leak: 1, capMicroUsd: 5 } } });
    const res = await fetch(s.base + URL_);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { credits: Record<string, unknown> };
    expect(Object.keys(body)).toEqual(["credits"]);
    expect(body).toEqual({
      credits: {
        balance: { period: "2026-11", monthly: 60, lasting: 300, total: 360 },
        welcome: "approved",
        capReached: false,
        costs: { photo_fill: 1, suggest: 3, outfit_render: 13 },
        provider: "gemini",
        render: { provider: "openai", capReached: false, enabled: true },
      },
    });
    expect(JSON.stringify(body)).not.toMatch(/capMicroUsd|spentMicroUsd|remainingMicroUsd|sticker/);
  });

  it("costs and render.enabled come from the config (2/3/0, try-on off)", async () => {
    const aiConfig = fakeAiConfig({
      prices: { photo_fill: 2, suggest: 3, outfit_render: 0 },
      tryOnEnabled: false,
    });
    const s = await start({ aiConfig });
    const body = (await (await fetch(s.base + URL_)).json()) as any;
    expect(body.credits.costs).toEqual({ photo_fill: 2, suggest: 3, outfit_render: 0 });
    expect(body.credits.render.enabled).toBe(false);
  });

  it("aiConfig.get throws -> mapped error, log has only event, id and code", async () => {
    const s = await start({ aiConfig: failingAiConfig(new Error("boom secret")) });
    const res = await fetch(s.base + URL_);
    expect(res.status).toBe(500);
    const e = (await res.json()) as { error: { code: string; requestId: string } };
    expect(s.logs.find((l) => l.event === "ai_credits")).toEqual({
      event: "ai_credits",
      id: e.error.requestId,
      code: "internal",
    });
    expect(JSON.stringify(s.logs)).not.toContain("boom secret");
  });

  it("uses the session userId; a ?userId= query is ignored", async () => {
    const s = await start();
    await fetch(`${s.base}${URL_}?userId=${OWNER_B}`);
    expect(s.credits.log).toEqual([`balance:${OWNER_A}`]);
  });

  it('welcome "pending" from the ledger is passed through', async () => {
    const s = await start({ credits: { welcome: "pending", lasting: 0 } });
    const body = (await (await fetch(s.base + URL_)).json()) as {
      credits: { welcome: string; balance: { total: number } };
    };
    expect(body.credits.welcome).toBe("pending");
    expect(body.credits.balance.total).toBe(60);
  });

  it("capReached comes from spend.capReached for the text provider (no kind); the image check names SHARED_IMAGE and outfit_render; no reserve", async () => {
    for (const capReached of [true, false]) {
      const s = await start({ spend: { capReached } });
      const body = (await (await fetch(s.base + URL_)).json()) as {
        credits: { capReached: boolean; render: { capReached: boolean } };
      };
      expect(body.credits.capReached).toBe(capReached);
      expect(body.credits.render.capReached).toBe(capReached);
      expect(s.spend.capChecks).toHaveLength(2);
      expect(s.spend.capChecks).toContainEqual({ provider: "gemini", model: SHARED_TEXT.model });
      expect(s.spend.capChecks).toContainEqual({
        provider: SHARED_IMAGE.provider,
        model: SHARED_IMAGE.model,
        kind: "outfit_render",
      });
      expect(s.spend.reserves).toEqual([]);
    }
  });

  it("render.capReached and capReached are independent (per provider)", async () => {
    const image = await start({ spend: { capReached: { openai: true } } });
    const text = await start({ spend: { capReached: { gemini: true } } });
    const get = async (s: Awaited<ReturnType<typeof start>>) =>
      ((await (await fetch(s.base + URL_)).json()) as any).credits;
    expect(await get(image)).toMatchObject({ capReached: false, render: { capReached: true } });
    expect(await get(text)).toMatchObject({ capReached: true, render: { capReached: false } });
  });

  it("render.provider is openai when has('openai') is true, null when false; independent of the text provider; appKeys.open is never called", async () => {
    const both = await start();
    const noImage = await start({ appKeys: { has: { gemini: true, openai: false } } });
    const noText = await start({ appKeys: { has: { gemini: false, openai: true } } });
    const get = async (s: Awaited<ReturnType<typeof start>>) =>
      ((await (await fetch(s.base + URL_)).json()) as any).credits;
    expect(await get(both)).toMatchObject({ provider: "gemini", render: { provider: "openai" } });
    expect(await get(noImage)).toMatchObject({ provider: "gemini", render: { provider: null } });
    expect(await get(noText)).toMatchObject({ provider: null, render: { provider: "openai" } });
    expect([...both.appKeys.hasCalls].sort()).toEqual(["gemini", "openai"]);
    expect(both.appKeys.calls).toEqual([]);
    expect(noImage.appKeys.calls).toEqual([]);
  });

  it("provider is gemini when has() is true, null when false; appKeys.open is never called", async () => {
    const on = await start();
    const off = await start({ appKeys: { has: false } });
    const get = async (s: Awaited<ReturnType<typeof start>>) =>
      ((await (await fetch(s.base + URL_)).json()) as { credits: { provider: unknown } }).credits
        .provider;
    expect(await get(on)).toBe("gemini");
    expect(await get(off)).toBeNull();
    expect([...on.appKeys.hasCalls].sort()).toEqual(["gemini", "openai"]);
    expect(on.appKeys.calls).toEqual([]);
    expect(off.appKeys.calls).toEqual([]);
  });

  it("ai context null -> 503 server_misconfigured", async () => {
    const s = await start({ ai: false });
    const res = await fetch(s.base + URL_);
    expect(res.status).toBe(503);
    expect((await code(res)).code).toBe("server_misconfigured");
  });

  it("credits, spend or appKeys null -> 503 db_unavailable", async () => {
    for (const o of [
      { creditsNull: true },
      { spendNull: true },
      { appKeysNull: true },
      { aiConfig: null },
    ]) {
      const s = await start(o);
      const res = await fetch(s.base + URL_);
      expect(res.status).toBe(503);
      expect((await code(res)).code).toBe("db_unavailable");
    }
  });

  it("ledger throws -> mapped error, internal carries requestId, log has only event, id and code", async () => {
    const s = await start({ credits: { fail: new Error("boom secret") } });
    const res = await fetch(s.base + URL_);
    expect(res.status).toBe(500);
    const e = (await res.json()) as { error: { code: string; requestId: string } };
    expect(e.error.code).toBe("internal");
    expect(typeof e.error.requestId).toBe("string");
    const entry = s.logs.find((l) => l.event === "ai_credits");
    expect(entry).toEqual({ event: "ai_credits", id: e.error.requestId, code: "internal" });
    expect(JSON.stringify(s.logs)).not.toContain("boom secret");
  });

  it("unauthenticated -> 401; POST -> 405 with Allow: GET", async () => {
    const anon = await start({ auth: false });
    expect((await fetch(anon.base + URL_)).status).toBe(401);
    const s = await start();
    const res = await fetch(s.base + URL_, { method: "POST" });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET");
  });

  it("static: creditsRoute.js never opens a key, reserves, settles or imports spend modules", () => {
    const src = readFileSync(path.join(import.meta.dirname, "creditsRoute.js"), "utf8");
    expect(src).not.toMatch(
      /appKeys\.open\(|openAppKey|\.reserve\(|\.commit\(|\.refund\(|\.settle\(/,
    );
    expect(src).not.toMatch(/spendPrices\.js|\/spend\.js/);
  });
});
