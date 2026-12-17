// @vitest-environment node
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { importKek } from "./crypto.js";
import { SUGGEST_MODELS } from "./shared.js";
import { CLAUDE_MESSAGES_URL } from "./claude.js";
import { GEMINI_BASE } from "./gemini.js";
import type { AiStore } from "./store.js";
import { fixedAuth, headerAuth, OWNER_A, OWNER_B, OWNER_C } from "../test/auth.js";
import { fakeAiConfig } from "../test/aiConfig.js";
import {
  fakeAppKeys,
  fakeCredits,
  fakeSpend,
  fakeSuggestCache,
  SHARED_KEY,
} from "../test/fake-ai.js";
import { fakePool } from "../test/fake-pool.js";
import type { UserId } from "../user.js";
import { SUGGEST_CATEGORIES } from "./outfitSuggest.js";

const URL_ = "/api/ai/suggest-outfits";
const JSON_H = { "Content-Type": "application/json" };
// Lets one test lower the suggest input ceiling to prove the runtime guard; null = the real value.
const ceilingOverride = vi.hoisted(() => ({ value: null as number | null }));
vi.mock("./spendPrices.js", async (orig) => {
  const real = await orig<typeof import("./spendPrices.js")>();
  return {
    ...real,
    KIND_CEILINGS: {
      ...real.KIND_CEILINGS,
      suggest: {
        ...real.KIND_CEILINGS.suggest,
        get inputTokens() {
          return ceilingOverride.value ?? real.KIND_CEILINGS.suggest!.inputTokens;
        },
      },
    },
  };
});

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NAME_SENTINEL = "Áo-TÊN-RIÊNG-123";
const REASON = "Áo mới chưa mặc, hợp trời lạnh";

const servers: http.Server[] = [];
afterAll(async () => {
  await Promise.all(
    servers.map((s) => {
      s.closeAllConnections();
      return new Promise((r) => s.close(r));
    }),
  );
});

type Row = {
  id: string;
  user: string;
  name: string | null;
  category: string;
  status: string;
  colors: string[];
  seasons: string[];
  material: string | null;
  wear_count: number;
  last_worn: string | null;
};
const row = (n: number, category: string, over: Partial<Row> = {}): Row => ({
  id: uid(n),
  user: OWNER_A,
  name: n === 1 ? NAME_SENTINEL : `Món ${n}`,
  category,
  status: "active",
  colors: ["trang"],
  seasons: ["winter"],
  material: "cotton",
  wear_count: 0,
  last_worn: null,
  ...over,
});
const WARDROBE = [row(1, "top"), row(2, "bottom"), row(3, "dress"), row(4, "shoes")];

const geminiAnswer = (input: unknown) =>
  new Response(
    JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(input) }] } }],
    }),
  );
const claudeAnswer = (input: unknown) =>
  new Response(
    JSON.stringify({
      stop_reason: "tool_use",
      content: [{ type: "tool_use", name: "suggest_outfits", input }],
    }),
  );
const GOOD = { outfits: [{ items: ["i1", "i2"], reason: REASON }] };

type Fetch = (url: string, init: RequestInit) => Response | Promise<Response>;

async function start(
  opts: {
    aiConfig?: ReturnType<typeof fakeAiConfig>;
    ai?: boolean;
    pool?: boolean;
    fetch?: Fetch;
    now?: () => number;
    queryError?: Error;
    headerAuth?: boolean;
    ownerSub?: UserId | null;
    wardrobe?: Row[];
    bodyTimeouts?: { totalMs: number; idleMs: number };
    balance?: number;
    welcomePending?: boolean;
    cap?: boolean;
    storedModel?: string;
    appKeys?: Parameters<typeof fakeAppKeys>[0];
    suggestCache?: Parameters<typeof fakeSuggestCache>[0];
    suggestProvider?: "claude" | "gemini";
    capOn?: number;
    omitProvider?: boolean;
    claudeReady?: boolean;
  } = {},
) {
  const kek = await importKek(randomBytes(32).toString("base64"));
  const state = {
    fetches: [] as { url: string; init: RequestInit }[],
    queries: [] as { sql: string; params: unknown[] }[],
  };
  const store = {
    async get() {
      return opts.storedModel
        ? {
            provider: "gemini",
            model: opts.storedModel,
            keyHint: null,
            hasKey: false,
            updatedAt: "",
          }
        : null;
    },
  } as unknown as AiStore;
  // Default harness (provider gemini) has no Claude key, so a Gemini failure does not fall back and the
  // Gemini-shaped fixtures below see one fetch (F-712.2, A10). Tests that pick a provider store both keys.
  const appKeys = fakeAppKeys(
    opts.suggestProvider || opts.omitProvider
      ? opts.appKeys
      : { keys: { claude: null }, ...opts.appKeys },
  );
  const credits = fakeCredits({
    balance: opts.balance ?? 1000,
    welcomePending: opts.welcomePending,
  });
  const spend = fakeSpend({ cap: opts.cap, capOn: opts.capOn });
  const suggestCache = fakeSuggestCache(opts.suggestCache);
  const fetchFn = (async (url: string, init: RequestInit) => {
    state.fetches.push({ url, init });
    return (opts.fetch ?? (() => geminiAnswer(GOOD)))(url, init);
  }) as unknown as typeof globalThis.fetch;
  const wardrobe = opts.wardrobe ?? WARDROBE;
  const logs: Record<string, unknown>[] = [];
  const server = http.createServer(
    createApp({
      accountDeletion: { isWriteBlocked: async () => false },
      pool: (opts.pool === false
        ? null
        : fakePool({
            query: async (sql: string, params: unknown[]) => {
              state.queries.push({ sql, params });
              if (opts.queryError) throw opts.queryError;
              const [user, ids, cats] = params as [string, string[], string[]];
              return {
                rows: wardrobe.filter(
                  (r) =>
                    r.user === user &&
                    ids.includes(r.id) &&
                    r.status === "active" &&
                    cats.includes(r.category),
                ),
              };
            },
          })) as never,
      ai:
        opts.ai === false
          ? null
          : {
              kek,
              // The default stays gemini so the Gemini-shaped fixtures below keep passing (F-712.2, A10).
              suggestProvider: opts.omitProvider ? undefined : (opts.suggestProvider ?? "gemini"),
              claudeSuggestReady: opts.claudeReady,
              store,
              appKeys: appKeys as never,
              credits: credits as never,
              spend: spend as never,
              aiConfig: (opts.aiConfig ?? fakeAiConfig()) as never,
              suggestCache: suggestCache as never,
              fetch: fetchFn,
            },
      distDir: "/nonexistent",
      auth: opts.headerAuth ? headerAuth() : fixedAuth(OWNER_A),
      log: (e) => logs.push(e),
      now: opts.now ?? (() => Date.parse("2026-11-18T03:00:00Z")),
      ownerSub: opts.ownerSub,
      bodyTimeouts: opts.bodyTimeouts,
    }),
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    port,
    logs,
    state,
    appKeys,
    credits,
    spend,
    suggestCache,
    wardrobe,
  };
}

const BODY = {
  candidateIds: [uid(1), uid(2), uid(3), uid(4)],
  season: "winter",
  weather: { cold: true, hot: false, rain: false },
};
// A shuffle skips the same-day cache (F-707.3), so repeated calls reach the limiter and the provider.
const SHUFFLE = { ...BODY, avoidIds: [uid(2)] };
const post = (
  base: string,
  body: unknown = BODY,
  headers: Record<string, string> = {},
  key: string | null = randomUUID(),
) =>
  fetch(base + URL_, {
    method: "POST",
    headers: { ...JSON_H, ...(key ? { "Idempotency-Key": key } : {}), ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const err = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tagPost = (base: string) =>
  fetch(base + "/api/ai/tag-photo", {
    method: "POST",
    headers: { "Content-Type": "image/jpeg", "Idempotency-Key": randomUUID() },
    body: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(16)]),
  });

describe("shared key and credits", () => {
  it("stored retired ai_settings.model does not change the shared call", async () => {
    const s = await start({ storedModel: "gemini-2.5-pro" });
    const res = await post(s.base);
    expect(res.status).toBe(200);
    expect(s.state.fetches[0].url).toContain("gemini-3.8-flash:generateContent");
    expect(s.spend.reserves).toEqual([
      { provider: "gemini", model: SUGGEST_MODELS.gemini, kind: "suggest" },
    ]);
  });

  it("shared key: reserves suggest (3 credits) and commits; outfits use the candidates' real ids", async () => {
    const s = await start();
    const res = await post(s.base);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      outfits: [{ itemIds: [uid(1), uid(2)], reason: REASON }],
    });
    expect(s.state.fetches).toHaveLength(1);
    expect(s.state.fetches[0].url).toContain("gemini-3.8-flash:generateContent");
    expect((s.state.fetches[0].init.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      SHARED_KEY,
    );
    const sent = String(s.state.fetches[0].init.body);
    expect(sent).toContain(NAME_SENTINEL);
    expect(sent).not.toContain(uid(1));
    expect(sent).not.toContain("inline_data");
    expect(s.credits.log).toEqual(["reserve:suggest", "commit"]);
    expect(s.credits.state.balance).toBe(997);
    expect(s.spend.reserves).toEqual([
      { provider: "gemini", model: SUGGEST_MODELS.gemini, kind: "suggest" },
    ]);
  });

  it("prompt larger than the suggest input ceiling -> 503 server_misconfigured, no reserve, no spend, no provider call", async () => {
    const s = await start();
    ceilingOverride.value = 1_500;
    try {
      const res = await post(s.base);
      expect(res.status).toBe(503);
      expect(await err(res)).toBe("server_misconfigured");
    } finally {
      ceilingOverride.value = null;
    }
    expect(s.state.fetches).toHaveLength(0);
    expect(s.credits.log).toEqual([]);
    expect(s.spend.reserves).toEqual([]);
  });

  it("an alias outside the sent set is dropped; an outfit that breaks the rules is dropped", async () => {
    const s = await start({
      fetch: () =>
        geminiAnswer({
          outfits: [
            { items: ["i1", "i9"], reason: "x" },
            { items: ["i1", "i3"], reason: "dress + top" },
            { items: ["i3", "i4"], reason: REASON },
          ],
        }),
    });
    const res = await post(s.base);
    expect(await res.json()).toEqual({ outfits: [{ itemIds: [uid(3), uid(4)], reason: REASON }] });
  });

  it("try-on off does not affect suggest-outfits (200, charged)", async () => {
    const s = await start({ aiConfig: fakeAiConfig({ tryOnEnabled: false }) });
    const res = await post(s.base);
    expect(res.status).toBe(200);
    expect(s.credits.log).toEqual(["reserve:suggest", "commit"]);
  });

  it("missing or invalid Idempotency-Key -> 400 bad_request before any reserve", async () => {
    const s = await start();
    for (const key of [null, "", "x".repeat(129), "bad key!"]) {
      const res = await post(s.base, BODY, {}, key);
      expect([res.status, await err(res)]).toEqual([400, "bad_request"]);
    }
    expect(s.credits.log).toEqual([]);
    expect(s.state.queries).toHaveLength(0);
  });

  it("no shared key -> 409 not_configured, no reserve", async () => {
    const s = await start({ appKeys: { key: null } });
    const res = await post(s.base);
    expect([res.status, await err(res)]).toEqual([409, "not_configured"]);
    expect(s.credits.log).toEqual([]);
    expect(s.state.fetches).toHaveLength(0);
  });

  it("out of credits -> 402 credits_exhausted; welcome pending -> 402 welcome_pending", async () => {
    const a = await start({ balance: 0 });
    const ra = await post(a.base);
    expect([ra.status, await err(ra)]).toEqual([402, "credits_exhausted"]);
    const b = await start({ balance: 0, welcomePending: true });
    const rb = await post(b.base);
    expect([rb.status, await err(rb)]).toEqual([402, "welcome_pending"]);
    expect(a.state.fetches.length + b.state.fetches.length).toBe(0);
  });

  it("replay same key + same body -> stored outfits, one call, 3 credits; other body -> 400", async () => {
    const s = await start();
    const a = await post(s.base, BODY, {}, "op-1");
    const first = await a.json();
    const b = await post(s.base, BODY, {}, "op-1");
    expect([b.status, await b.json()]).toEqual([200, first]);
    expect(s.state.fetches).toHaveLength(1);
    expect(s.credits.state.balance).toBe(997);
    const c = await post(s.base, { ...BODY, season: "summer" }, {}, "op-1");
    expect([c.status, await err(c)]).toEqual([400, "bad_request"]);
    expect(s.state.fetches).toHaveLength(1);
  });

  it("outgoing provider payload is text only, without and with occasion", async () => {
    for (const extra of [{}, { occasion: "hen_ho" }]) {
      const s = await start();
      expect((await post(s.base, { ...BODY, ...extra })).status).toBe(200);
      const raw = String(s.state.fetches[0].init.body);
      const sent = JSON.parse(raw) as { contents: { parts: Record<string, unknown>[] }[] };
      expect(sent.contents.length).toBeGreaterThan(0);
      for (const c of sent.contents) {
        for (const part of c.parts) expect(Object.keys(part)).toEqual(["text"]);
      }
      for (const w of ["inline_data", "inlineData", "file_data", "fileData", "image/", "/9j/"]) {
        expect(raw).not.toContain(w);
      }
    }
  });

  it("occasion is accepted, appears in the sent prompt, and costs 3 credits", async () => {
    const s = await start();
    const res = await post(s.base, { ...BODY, occasion: "du_tiec" });
    expect(res.status).toBe(200);
    expect(String(s.state.fetches[0].init.body)).toContain("Occasion: party (du_tiec)");
    expect(s.credits.log).toEqual(["reserve:suggest", "commit"]);
    expect(s.credits.state.balance).toBe(997);
  });

  it("replay same key with a different occasion -> 400; same occasion -> stored result, one call", async () => {
    const s = await start();
    const body = { ...BODY, occasion: "di_lam" };
    const a = await post(s.base, body, {}, "op-occ");
    const first = await a.json();
    const b = await post(s.base, body, {}, "op-occ");
    expect([b.status, await b.json()]).toEqual([200, first]);
    expect(s.state.fetches).toHaveLength(1);
    const c = await post(s.base, { ...BODY, occasion: "di_choi" }, {}, "op-occ");
    expect([c.status, await err(c)]).toEqual([400, "bad_request"]);
    expect(s.state.fetches).toHaveLength(1);
  });

  it("colors: invalid body -> 400 before any reserve", async () => {
    const s = await start();
    const cases: unknown[] = [
      [],
      ["hoatiet"],
      ["den", "trang", "xam", "kem"],
      "navy",
      ["Navy"],
      [5],
    ];
    for (const colors of cases) {
      const res = await post(s.base, { ...BODY, colors });
      expect([res.status, await err(res)]).toEqual([400, "bad_request"]);
    }
    expect(s.state.fetches).toHaveLength(0);
    expect(s.state.queries).toHaveLength(0);
    expect(s.credits.log).toEqual([]);
  });

  it("colors appear in the sent prompt; no colors -> no colour line", async () => {
    const s = await start();
    expect((await post(s.base, { ...BODY, colors: ["trang", "navy"] })).status).toBe(200);
    expect(String(s.state.fetches[0].init.body)).toContain("Preferred colors (soft): navy, trang.");
    const s2 = await start();
    expect((await post(s2.base)).status).toBe(200);
    expect(String(s2.state.fetches[0].init.body)).not.toContain("Preferred colors");
  });

  it("replay same key with different colours -> 400; same colours (other order) -> stored result, one call", async () => {
    const s = await start();
    const a = await post(s.base, { ...BODY, colors: ["navy", "trang"] }, {}, "op-col");
    const first = await a.json();
    const b = await post(s.base, { ...BODY, colors: ["trang", "navy"] }, {}, "op-col");
    expect([b.status, await b.json()]).toEqual([200, first]);
    expect(s.state.fetches).toHaveLength(1);
    const c = await post(s.base, { ...BODY, colors: ["navy"] }, {}, "op-col");
    expect([c.status, await err(c)]).toEqual([400, "bad_request"]);
    expect(s.state.fetches).toHaveLength(1);
  });

  it("refunded key replays the stored error code, no second call", async () => {
    const s = await start({ fetch: () => new Response("{}", { status: 500 }) });
    const a = await post(s.base, BODY, {}, "op-2");
    expect([a.status, await err(a)]).toEqual([502, "provider_unavailable"]);
    const b = await post(s.base, BODY, {}, "op-2");
    expect([b.status, await err(b)]).toEqual([502, "provider_unavailable"]);
    expect(s.state.fetches).toHaveLength(1);
    expect(s.credits.state.balance).toBe(1000);
  });

  it("cap reached -> 503 ai_cap_reached, credits refunded, no provider call; owner too", async () => {
    const s = await start({ cap: true, headerAuth: true, ownerSub: OWNER_A });
    const res = await post(s.base, BODY, { "x-test-user": "a" });
    expect([res.status, await err(res)]).toEqual([503, "ai_cap_reached"]);
    expect(s.state.fetches).toHaveLength(0);
    expect(s.credits.log).toEqual(["reserve:suggest", "refund"]);
    expect(s.credits.state.balance).toBe(1000);
    const me = await fetch(s.base + "/api/auth/me", { headers: { "x-test-user": "a" } });
    expect(me.status).toBe(200);
  });

  it("validation failure -> refund, spend charged (provider_bad_response)", async () => {
    const s = await start({
      fetch: () => geminiAnswer({ outfits: [{ items: ["i1"], reason: "x" }] }),
    });
    const res = await post(s.base);
    expect([res.status, await err(res)]).toEqual([502, "provider_bad_response"]);
    expect(s.credits.state.balance).toBe(1000);
    expect(s.spend.settles.map((x) => x.outcome)).toEqual(["provider_bad_response"]);
  });

  it("provider statuses map to codes and refund", async () => {
    const cases: [number, number, string][] = [
      [401, 422, "invalid_key"],
      [403, 422, "key_forbidden"],
      [404, 422, "model_unavailable"],
      [429, 429, "provider_rate_limited"],
      [500, 502, "provider_unavailable"],
    ];
    for (const [from, status, code] of cases) {
      const s = await start({
        fetch: () => new Response(`{"e":"${SHARED_KEY}"}`, { status: from }),
      });
      const res = await post(s.base);
      expect([res.status, await err(res)]).toEqual([status, code]);
      expect(s.credits.state.balance).toBe(1000);
      expect(s.spend.settles.map((x) => x.outcome)).toEqual([code]);
    }
  });
});

describe("candidates", () => {
  it("candidate query is scoped to user, ids, active, allowed categories", async () => {
    const s = await start();
    await (await post(s.base)).text();
    expect(s.state.queries).toHaveLength(1);
    const { sql, params } = s.state.queries[0];
    expect(sql).toContain("user_id = $1");
    expect(sql).toContain("status = 'active'");
    expect(sql).toContain("items_with_stats");
    expect(params).toEqual([OWNER_A, BODY.candidateIds, SUGGEST_CATEGORIES]);
  });

  it("31 candidate ids -> 400 before any DB query or reserve; 30 -> 200 with aliases i1..i30 and no i31", async () => {
    const wardrobe = Array.from({ length: 30 }, (_, i) =>
      row(i + 1, i % 2 === 0 ? "top" : "bottom"),
    );
    const s = await start({ wardrobe });
    const ids = (n: number) => Array.from({ length: n }, (_, i) => uid(i + 1));
    const over = await post(s.base, { ...BODY, candidateIds: ids(31) });
    expect([over.status, await err(over)]).toEqual([400, "bad_request"]);
    expect(s.state.queries).toHaveLength(0);
    expect(s.credits.log).toEqual([]);
    expect(s.state.fetches).toHaveLength(0);
    const ok = await post(s.base, { ...BODY, candidateIds: ids(30) });
    expect(ok.status).toBe(200);
    const sent = String(s.state.fetches[0].init.body);
    expect(sent).toContain('\\"alias\\":\\"i20\\"');
    expect(sent).not.toContain("i31");
  });

  it("ids the DB does not return never reach the prompt", async () => {
    const wardrobe = [
      ...WARDROBE,
      row(5, "top", { user: OWNER_B, name: "TÊN-CỦA-B" }),
      row(6, "top", { status: "stored", name: "TÊN-KHO" }),
      row(7, "bikini", { name: "TÊN-BIKINI" }),
    ];
    const s = await start({ wardrobe });
    const res = await post(s.base, {
      ...BODY,
      candidateIds: [...BODY.candidateIds, uid(5), uid(6), uid(7), uid(99)],
    });
    expect(res.status).toBe(200);
    const sent = String(s.state.fetches[0].init.body);
    for (const n of ["TÊN-CỦA-B", "TÊN-KHO", "TÊN-BIKINI"]) expect(sent).not.toContain(n);
    expect(sent).toContain("i4");
    expect(sent).not.toContain("i5");
  });

  it("prompt sent to the provider carries no wear data", async () => {
    const wardrobe = WARDROBE.map((r) => ({ ...r, wear_count: 7, last_worn: "2026-11-01" }));
    const s = await start({ wardrobe });
    expect((await post(s.base)).status).toBe(200);
    const sent = String(s.state.fetches[0].init.body);
    expect(sent).not.toMatch(/wearCount|daysSinceWorn|wear_count|last_worn/);
  });

  it("an outfit breaking the style rules is dropped; if none survive -> 502 provider_bad_response", async () => {
    const wardrobe = [
      row(1, "top", { colors: ["hoatiet"] }),
      row(2, "bottom", { colors: ["hoatiet"] }),
      row(3, "dress", { colors: ["do"] }),
      row(4, "shoes", { colors: ["trang"] }),
    ];
    const mixed = {
      outfits: [
        { items: ["i1", "i2"], reason: REASON },
        { items: ["i3", "i4"], reason: REASON },
      ],
    };
    const s = await start({ wardrobe, fetch: () => geminiAnswer(mixed) });
    const res = await post(s.base);
    expect(res.status).toBe(200);
    const out = (await res.json()) as { outfits: { itemIds: string[] }[] };
    expect(out.outfits.map((o) => o.itemIds)).toEqual([[uid(3), uid(4)]]);
    const bad = await start({
      wardrobe,
      fetch: () => geminiAnswer({ outfits: [{ items: ["i1", "i2"], reason: REASON }] }),
    });
    const r = await post(bad.base);
    expect([r.status, await err(r)]).toEqual([502, "provider_bad_response"]);
  });

  it("fewer than 2 candidates: 200 [] with no reserve and no key open", async () => {
    const s = await start();
    const one = { ...BODY, candidateIds: [uid(1), uid(98), uid(99)] };
    for (let i = 0; i < 31; i++) {
      const res = await post(s.base, one);
      expect([res.status, await res.json()]).toEqual([200, { outfits: [] }]);
    }
    expect(s.state.fetches).toHaveLength(0);
    expect(s.credits.log).toEqual([]);
    expect(s.appKeys.calls).toEqual([]);
    const real = await post(s.base);
    expect(real.status).toBe(200);
    expect(s.state.fetches).toHaveLength(1);
  });
});

describe("rate limit", () => {
  it("30 pass, the 31st is 429 before any key is opened; tag-photo is still allowed; passes 24 h later", async () => {
    let t = 1_000_000;
    const s = await start({ now: () => t });
    for (let i = 0; i < 30; i++) expect((await post(s.base, SHUFFLE)).status).toBe(200);
    const before = s.appKeys.calls.length;
    const res = await post(s.base, SHUFFLE);
    expect([res.status, await err(res)]).toEqual([429, "rate_limited"]);
    expect(s.appKeys.calls.length).toBe(before);
    expect(s.state.fetches).toHaveLength(30);
    expect((await tagPost(s.base)).status).not.toBe(429);
    t += 24 * 60 * 60 * 1000 + 1;
    expect((await post(s.base, SHUFFLE)).status).toBe(200);
  }, 30_000);
});

describe("in-flight cap", () => {
  it("second concurrent call -> 503 ai_busy + Retry-After, no quota used", async () => {
    let release: (() => void) | null = null;
    let calls = 0;
    const s = await start({
      fetch: () =>
        ++calls === 1
          ? new Promise<Response>((r) => (release = () => r(geminiAnswer(GOOD))))
          : geminiAnswer(GOOD),
    });
    const first = post(s.base, SHUFFLE);
    while (!release) await wait(5);
    for (let i = 0; i < 40; i++) {
      const res = await post(s.base, SHUFFLE);
      expect([res.status, res.headers.get("retry-after")]).toEqual([503, "5"]);
      expect(await err(res)).toBe("ai_busy");
    }
    (release as unknown as () => void)();
    expect((await first).status).toBe(200);
    // One call counted so far: 29 more pass, then 429.
    for (let i = 0; i < 29; i++) expect((await post(s.base, SHUFFLE)).status).toBe(200);
    expect((await post(s.base, SHUFFLE)).status).toBe(429);
  }, 30_000);

  it("a held tag-photo call does not block suggest", async () => {
    const release: (() => void)[] = [];
    const s = await start({
      fetch: (_url, init) =>
        String(init.body).includes("inline_data") && release.length === 0
          ? new Promise<Response>((r) => release.push(() => r(geminiAnswer({}))))
          : geminiAnswer(GOOD),
    });
    const tag = tagPost(s.base);
    while (release.length < 1) await wait(5);
    expect((await post(s.base, SHUFFLE)).status).toBe(200);
    release[0]();
    await tag;
  });

  it("owner passes when two other users hold the total", async () => {
    const release: (() => void)[] = [];
    const s = await start({
      headerAuth: true,
      ownerSub: OWNER_A,
      wardrobe: [OWNER_A, OWNER_B, OWNER_C].flatMap((user) =>
        WARDROBE.map((r) => ({ ...r, user })),
      ),
      fetch: () => new Promise<Response>((r) => release.push(() => r(geminiAnswer(GOOD)))),
    });
    const as = (u: string) => ({ "x-test-user": u });
    const b = post(s.base, BODY, as("b"));
    const c = post(s.base, BODY, as("c"));
    while (release.length < 2) await wait(5);
    const busy = await post(s.base, BODY, as("b"));
    expect([busy.status, await err(busy)]).toEqual([503, "ai_busy"]);
    const owner = post(s.base, BODY, as("a"));
    while (release.length < 3) await wait(5);
    release.forEach((f) => f());
    expect([(await b).status, (await c).status, (await owner).status]).toEqual([200, 200, 200]);
  });
});

describe("request guards", () => {
  it("bad body, wrong content type and over 8 KB -> 400/415/413, no quota, no fetch, nothing reserved", async () => {
    const s = await start();
    const cases: [unknown, Record<string, string>, number, string][] = [
      [{ ...BODY, extra: 1 }, {}, 400, "bad_request"],
      [{ ...BODY, candidateIds: [] }, {}, 400, "bad_request"],
      [{ ...BODY, season: "Đông" }, {}, 400, "bad_request"],
      [{ ...BODY, occasion: "Đi làm" }, {}, 400, "bad_request"],
      [{ ...BODY, occasion: null }, {}, 400, "bad_request"],
      [{ ...BODY, occasion: "party" }, {}, 400, "bad_request"],
      ["{not json", {}, 400, "invalid_json"],
      [BODY, { "Content-Type": "text/plain" }, 415, "unsupported_media_type"],
      [{ ...BODY, pad: "x".repeat(9000) }, {}, 413, "payload_too_large"],
    ];
    for (const [body, headers, status, code] of cases) {
      const res = await post(s.base, body, headers);
      expect([res.status, await err(res)]).toEqual([status, code]);
    }
    expect(s.state.fetches).toHaveLength(0);
    expect(s.state.queries).toHaveLength(0);
    expect(s.credits.log).toEqual([]);
    // None of that used quota: 30 real calls still pass.
    for (let i = 0; i < 30; i++) expect((await post(s.base)).status).toBe(200);
  }, 30_000);

  it("GET -> 405 Allow POST; cross-site -> 403; extra path -> 404", async () => {
    const s = await start();
    const get = await fetch(s.base + URL_);
    expect([get.status, get.headers.get("allow")]).toEqual([405, "POST"]);
    const x = await post(s.base, BODY, { "Sec-Fetch-Site": "cross-site" });
    expect([x.status, await err(x)]).toEqual([403, "forbidden_origin"]);
    expect((await fetch(s.base + URL_ + "/x", { method: "POST" })).status).toBe(404);
  });
});

describe("error codes", () => {
  it("ai null -> 503 server_misconfigured", async () => {
    const s = await start({ ai: false });
    const res = await post(s.base);
    expect([res.status, await err(res)]).toEqual([503, "server_misconfigured"]);
  });

  it("no pool -> 503 db_unavailable", async () => {
    const s = await start({ pool: false });
    const res = await post(s.base);
    expect([res.status, await err(res)]).toEqual([503, "db_unavailable"]);
  });

  it("DB errors: 57P01 -> 503; others -> 500 internal with requestId", async () => {
    const down = Object.assign(new Error("x"), { code: "57P01" });
    const a = await start({ queryError: down });
    expect((await post(a.base)).status).toBe(503);
    const b = await start({ queryError: new Error("boom") });
    const res = await post(b.base);
    const body = (await res.json()) as { error: { code: string; requestId: string } };
    expect([res.status, body.error.code, typeof body.error.requestId]).toEqual([
      500,
      "internal",
      "string",
    ]);
  });
});

describe("secrets and logs", () => {
  it("the key never leaves the server, and goes only in the provider header", async () => {
    const cases: Fetch[] = [
      () => geminiAnswer(GOOD),
      () => new Response(`{"echo":"${SHARED_KEY}"}`, { status: 401 }),
      () => {
        throw new TypeError("fetch failed " + SHARED_KEY);
      },
    ];
    for (const f of cases) {
      const s = await start({ fetch: f });
      const res = await post(s.base);
      const text = await res.text();
      expect(text + JSON.stringify([...res.headers]) + JSON.stringify(s.logs)).not.toContain(
        SHARED_KEY,
      );
      const { url, init } = s.state.fetches[0];
      expect(url).not.toContain(SHARED_KEY);
      expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(SHARED_KEY);
      expect(String(init.body)).not.toContain(SHARED_KEY);
    }
  });

  it("one ai_suggest entry with fixed fields; names and the reason never appear in logs", async () => {
    const s = await start();
    await (await post(s.base)).text();
    await (await post(s.base, { ...BODY, season: "x" })).text();
    const entries = s.logs.filter((l) => l.event === "ai_suggest");
    expect(entries).toHaveLength(2);
    for (const l of entries) {
      expect(Object.keys(l).sort()).toEqual([
        "code",
        "event",
        "fallback",
        "id",
        "ms",
        "primaryCode",
        "provider",
      ]);
      expect(typeof l.ms).toBe("number");
    }
    expect(entries.map((l) => l.code)).toEqual(["ok", "bad_request"]);
    const all = JSON.stringify(s.logs);
    for (const secret of [SHARED_KEY, NAME_SENTINEL, REASON]) expect(all).not.toContain(secret);
  });
});

describe("same-day cache", () => {
  const SECOND = { outfits: [{ items: ["i3", "i4"], reason: "Bản đổi" }] };

  it("second identical request with a new Idempotency-Key is a hit: same body, 1 fetch, one reserve, balance 999", async () => {
    const s = await start();
    const a = await post(s.base);
    const first = await a.json();
    const b = await post(s.base);
    expect([b.status, await b.json()]).toEqual([200, first]);
    expect(s.state.fetches).toHaveLength(1);
    expect(s.credits.log).toEqual(["reserve:suggest", "commit"]);
    expect(s.credits.state.balance).toBe(997);
    expect(s.spend.reserves).toHaveLength(1);
    expect(s.logs.some((l) => l.event === "ai_suggest" && l.cache === "hit")).toBe(true);
  });

  it("a hit works with no shared key configured, with balance 0 and with the spend cap reached", async () => {
    const s = await start();
    const first = await (await post(s.base)).json();
    s.appKeys.open = async () => ({ ok: false as const, status: 409, code: "not_configured" });
    s.credits.state.balance = 0;
    s.spend.state.cap = true;
    const b = await post(s.base);
    expect([b.status, await b.json()]).toEqual([200, first]);
    expect(s.state.fetches).toHaveLength(1);
    expect(s.credits.log).toEqual(["reserve:suggest", "commit"]);
  });

  it("a different day (UTC+7 midnight), occasion, weather flag, season or wardrobe metadata is a miss and pays", async () => {
    let t = Date.parse("2026-11-18T16:59:59Z");
    const s = await start({ now: () => t });
    await post(s.base);
    await post(s.base);
    expect(s.state.fetches).toHaveLength(1);
    t = Date.parse("2026-11-18T17:00:00Z");
    await post(s.base);
    expect(s.state.fetches).toHaveLength(2);
    await post(s.base, { ...BODY, occasion: "di_lam" });
    expect(s.state.fetches).toHaveLength(3);
    await post(s.base, { ...BODY, weather: { cold: false, hot: true, rain: false } });
    expect(s.state.fetches).toHaveLength(4);
    await post(s.base, { ...BODY, season: "summer" });
    expect(s.state.fetches).toHaveLength(5);
    s.wardrobe[0].name = "Tên mới";
    await post(s.base);
    expect(s.state.fetches).toHaveLength(6);
    expect(s.credits.state.balance).toBe(982);
  });

  it("cache: different colours miss and pay; same colours in another order hit; no colours vs colours miss", async () => {
    const s = await start();
    await post(s.base);
    expect(s.state.fetches).toHaveLength(1);
    await post(s.base, { ...BODY, colors: ["navy", "trang"] });
    expect(s.state.fetches).toHaveLength(2);
    await post(s.base, { ...BODY, colors: ["trang", "navy"] });
    expect(s.state.fetches).toHaveLength(2);
    await post(s.base, { ...BODY, colors: ["navy"] });
    expect(s.state.fetches).toHaveLength(3);
    await post(s.base);
    expect(s.state.fetches).toHaveLength(3);
    expect(s.credits.state.balance).toBe(991);
  });

  it("logging a wear (wear_count / last_worn change) between two requests is still a hit", async () => {
    const s = await start({ wardrobe: WARDROBE.map((r) => ({ ...r })) });
    await post(s.base);
    s.wardrobe[0].wear_count = 5;
    s.wardrobe[0].last_worn = "2026-11-18";
    await post(s.base);
    expect(s.state.fetches).toHaveLength(1);
    expect(s.credits.state.balance).toBe(997);
  });

  it("shuffle (non-empty avoidIds) bypasses a cached row, pays 3 credits, and the next normal request returns the shuffle result", async () => {
    let n = 0;
    const s = await start({ fetch: () => geminiAnswer(n++ === 0 ? GOOD : SECOND) });
    await post(s.base);
    const shuffled = await post(s.base, { ...BODY, avoidIds: [uid(1)] });
    const body = { outfits: [{ itemIds: [uid(3), uid(4)], reason: "Bản đổi" }] };
    expect(await shuffled.json()).toEqual(body);
    expect(s.state.fetches).toHaveLength(2);
    expect(s.credits.state.balance).toBe(994);
    const next = await post(s.base);
    expect(await next.json()).toEqual(body);
    expect(s.state.fetches).toHaveLength(2);
  });

  it("the first request with non-empty avoidIds also writes the row; a following normal request hits it", async () => {
    const s = await start();
    await post(s.base, { ...BODY, avoidIds: [uid(2)] });
    expect(s.suggestCache.puts).toHaveLength(1);
    await post(s.base);
    expect(s.state.fetches).toHaveLength(1);
  });

  it("same key parts for user B are a miss", async () => {
    const wardrobe = [
      ...WARDROBE,
      ...WARDROBE.map((r, i) => ({ ...r, id: uid(11 + i), user: OWNER_B })),
    ];
    const s = await start({ headerAuth: true, wardrobe });
    const bodyB = { ...BODY, candidateIds: [uid(11), uid(12), uid(13), uid(14)] };
    await post(s.base, BODY, { "x-test-user": "a" });
    await post(s.base, bodyB, { "x-test-user": "b" });
    expect(s.state.fetches).toHaveLength(2);
    expect(new Set(s.suggestCache.puts.map((p) => p.userId))).toEqual(new Set([OWNER_A, OWNER_B]));
  });

  it("a cached body naming an id no longer in the loaded rows is treated as a miss", async () => {
    const s = await start();
    await post(s.base);
    const [k] = [...s.suggestCache.rows.keys()];
    s.suggestCache.rows.set(k, { outfits: [{ itemIds: [uid(99), uid(1)], reason: "x" }] });
    const b = await post(s.base);
    expect(await b.json()).toEqual({ outfits: [{ itemIds: [uid(1), uid(2)], reason: REASON }] });
    expect(s.state.fetches).toHaveLength(2);
  });

  it("fewer than 2 candidates -> [] with no cache get", async () => {
    const s = await start();
    const res = await post(s.base, { ...BODY, candidateIds: [uid(1)] });
    expect(await res.json()).toEqual({ outfits: [] });
    expect(s.suggestCache.gets).toHaveLength(0);
  });

  it("client disconnect after dispatch: provider not aborted, op committed, cache row written; same-key retry gets it with 1 fetch", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let signalAborted: boolean | undefined;
    const s = await start({
      fetch: async (_u, init) => {
        await gate;
        signalAborted = init.signal?.aborted;
        return geminiAnswer(GOOD);
      },
    });
    const ctl = new AbortController();
    const p = fetch(s.base + URL_, {
      method: "POST",
      headers: { ...JSON_H, "Idempotency-Key": "op-dc" },
      body: JSON.stringify(BODY),
      signal: ctl.signal,
    }).catch(() => null);
    while (s.state.fetches.length === 0) await wait(5);
    ctl.abort();
    await p;
    await wait(20);
    release();
    for (let i = 0; i < 200 && !s.credits.log.includes("commit"); i++) await wait(10);
    expect(signalAborted).toBe(false);
    expect(s.credits.log).toEqual(["reserve:suggest", "commit"]);
    for (let i = 0; i < 100 && s.suggestCache.puts.length === 0; i++) await wait(10);
    expect(s.suggestCache.puts).toHaveLength(1);
    const retry = await post(s.base, BODY, {}, "op-dc");
    expect([retry.status, await retry.json()]).toEqual([
      200,
      { outfits: [{ itemIds: [uid(1), uid(2)], reason: REASON }] },
    ]);
    expect(s.state.fetches).toHaveLength(1);
    expect(s.credits.state.balance).toBe(997);
  });

  it("cache write fails: 200, same-key retry served by the credit replay; logs carry no reason text or key", async () => {
    const s = await start({ suggestCache: { failPut: true } });
    const a = await post(s.base, BODY, {}, "op-fp");
    expect(a.status).toBe(200);
    const b = await post(s.base, BODY, {}, "op-fp");
    expect([b.status, await b.json()]).toEqual([
      200,
      { outfits: [{ itemIds: [uid(1), uid(2)], reason: REASON }] },
    ]);
    expect(s.state.fetches).toHaveLength(1);
    const logs = JSON.stringify(s.logs);
    expect(logs).toContain("suggest_cache_write_failed");
    expect(logs).not.toContain(REASON);
    expect(logs).not.toContain("op-fp");
  });

  it("cache read fails: falls through to the paid call and answers 200", async () => {
    const s = await start({ suggestCache: { failGet: true } });
    const res = await post(s.base);
    expect(res.status).toBe(200);
    expect(s.state.fetches).toHaveLength(1);
    expect(JSON.stringify(s.logs)).toContain("suggest_cache_read_failed");
  });
});

describe("provider switch and fallback (F-712.2)", () => {
  const byUrl =
    (claude: () => Response, gemini: () => Response): Fetch =>
    (url) =>
      url === CLAUDE_MESSAGES_URL ? claude() : gemini();
  const status = (n: number) => () => new Response("{}", { status: n });
  const okClaude = () => claudeAnswer(GOOD);
  const okGemini = () => geminiAnswer(GOOD);
  const FIELDS = ["code", "event", "fallback", "id", "ms", "primaryCode", "provider"];
  const lastLog = (s: Awaited<ReturnType<typeof start>>) =>
    s.logs.filter((l) => l.event === "ai_suggest").at(-1)!;

  it("provider claude: one fetch to CLAUDE_MESSAGES_URL, model claude-sonnet-5-5, max_tokens 2048, x-api-key only", async () => {
    const s = await start({
      suggestProvider: "claude",
      claudeReady: true,
      fetch: byUrl(okClaude, okGemini),
    });
    const res = await post(s.base);
    expect(res.status).toBe(200);
    expect(s.state.fetches).toHaveLength(1);
    const { url, init } = s.state.fetches[0];
    expect(url).toBe(CLAUDE_MESSAGES_URL);
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(body.max_tokens).toBe(2048);
    expect(init.headers).toMatchObject({ "x-api-key": SHARED_KEY });
    expect(String(init.body)).not.toContain(SHARED_KEY);
    expect(s.spend.reserves).toEqual([
      { provider: "claude", model: "claude-sonnet-5-5", kind: "suggest" },
    ]);
    expect(s.credits.state.balance).toBe(997);
    expect(lastLog(s)).toMatchObject({ provider: "claude", fallback: false, primaryCode: null });
  });

  it("provider gemini: one fetch to the gemini-3.8-flash endpoint, thinkingLevel low", async () => {
    const s = await start({ suggestProvider: "gemini", fetch: byUrl(okClaude, okGemini) });
    expect((await post(s.base)).status).toBe(200);
    expect(s.state.fetches).toHaveLength(1);
    expect(s.state.fetches[0].url).toBe(GEMINI_BASE + "gemini-3.8-flash:generateContent");
    expect(String(s.state.fetches[0].init.body)).toContain('"thinkingLevel":"low"');
    expect(lastLog(s)).toMatchObject({ provider: "gemini", fallback: false, primaryCode: null });
  });

  it("ai without suggestProvider and without claudeSuggestReady -> gemini only", async () => {
    const s = await start({
      omitProvider: true,
      appKeys: { keys: {} },
      fetch: byUrl(okClaude, okGemini),
    });
    expect((await post(s.base)).status).toBe(200);
    expect(s.state.fetches.map((f) => f.url)).toEqual([
      GEMINI_BASE + "gemini-3.8-flash:generateContent",
    ]);
  });

  it("not ready, provider claude, both keys stored: one gemini fetch, appKeys never opens claude", async () => {
    const s = await start({
      suggestProvider: "claude",
      appKeys: { keys: {} },
      fetch: byUrl(okClaude, okGemini),
    });
    expect((await post(s.base)).status).toBe(200);
    expect(s.state.fetches.map((f) => f.url)).toEqual([
      GEMINI_BASE + "gemini-3.8-flash:generateContent",
    ]);
    expect(s.appKeys.calls).not.toContain("claude");
    expect(lastLog(s)).toMatchObject({ provider: "gemini", fallback: false });
  });

  it("not ready, provider claude or gemini, gemini 503: error answer, one fetch, no Claude URL, balance unchanged", async () => {
    for (const p of ["claude", "gemini"] as const) {
      const s = await start({
        suggestProvider: p,
        appKeys: { keys: {} },
        fetch: byUrl(okClaude, status(503)),
      });
      const res = await post(s.base);
      expect(res.status).toBe(502);
      expect(s.state.fetches.map((f) => f.url)).toEqual([
        GEMINI_BASE + "gemini-3.8-flash:generateContent",
      ]);
      expect(s.appKeys.calls).not.toContain("claude");
      expect(s.credits.state.balance).toBe(1000);
      expect(lastLog(s)).toMatchObject({ provider: "gemini", fallback: false });
    }
  });

  it("claude 503 -> gemini answers: 200, two fetches, one commit, balance 997, fallback logged", async () => {
    const s = await start({
      suggestProvider: "claude",
      claudeReady: true,
      fetch: byUrl(status(503), okGemini),
    });
    const res = await post(s.base);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ outfits: [{ itemIds: [uid(1), uid(2)], reason: REASON }] });
    expect(s.state.fetches.map((f) => f.url)).toEqual([
      CLAUDE_MESSAGES_URL,
      GEMINI_BASE + "gemini-3.8-flash:generateContent",
    ]);
    expect(s.credits.log).toEqual(["reserve:suggest", "commit"]);
    expect(s.credits.state.balance).toBe(997);
    expect(s.spend.reserves.map((r) => r.provider)).toEqual(["claude", "gemini"]);
    expect(s.spend.settles.map((x) => x.outcome)).toEqual(["provider_unavailable", "ok"]);
    expect(lastLog(s)).toMatchObject({
      code: "ok",
      provider: "gemini",
      fallback: true,
      primaryCode: "provider_unavailable",
    });
  });

  it("claude 400 -> no gemini call: 500 internal, refunded, spend charged, logged", async () => {
    const s = await start({
      suggestProvider: "claude",
      claudeReady: true,
      fetch: byUrl(status(400), okGemini),
    });
    const res = await post(s.base);
    expect([res.status, await err(res)]).toEqual([500, "internal"]);
    expect(s.state.fetches.map((f) => f.url)).toEqual([CLAUDE_MESSAGES_URL]);
    expect(s.credits.log).toEqual(["reserve:suggest", "refund"]);
    expect(s.credits.state.balance).toBe(1000);
    expect(s.spend.settles.map((x) => x.outcome)).toEqual(["internal"]);
    expect(lastLog(s)).toMatchObject({
      code: "internal",
      provider: "claude",
      fallback: false,
      primaryCode: null,
    });
  });

  it("claude 529 -> gemini answers once: 200, two fetches, primaryCode provider_rate_limited", async () => {
    const s = await start({
      suggestProvider: "claude",
      claudeReady: true,
      fetch: byUrl(status(529), okGemini),
    });
    expect((await post(s.base)).status).toBe(200);
    expect(s.state.fetches.map((f) => f.url)).toEqual([
      CLAUDE_MESSAGES_URL,
      GEMINI_BASE + "gemini-3.8-flash:generateContent",
    ]);
    expect(s.spend.settles.map((x) => x.outcome)).toEqual(["provider_rate_limited", "ok"]);
    expect(lastLog(s)).toMatchObject({
      provider: "gemini",
      fallback: true,
      primaryCode: "provider_rate_limited",
    });
  });

  it("claude answer fails validateSuggestions -> gemini called once", async () => {
    const s = await start({
      suggestProvider: "claude",
      claudeReady: true,
      fetch: byUrl(
        () => claudeAnswer({ outfits: [{ items: ["i1", "i9"], reason: "x" }] }),
        okGemini,
      ),
    });
    expect((await post(s.base)).status).toBe(200);
    expect(s.state.fetches).toHaveLength(2);
    expect(lastLog(s)).toMatchObject({ provider: "gemini", primaryCode: "provider_bad_response" });
  });

  it("both fail: 502, balance unchanged, same-key replay answers the last code with no fetch", async () => {
    const s = await start({
      suggestProvider: "claude",
      claudeReady: true,
      fetch: byUrl(status(503), status(429)),
    });
    const key = randomUUID();
    const res = await post(s.base, BODY, {}, key);
    expect([res.status, await err(res)]).toEqual([429, "provider_rate_limited"]);
    expect(s.state.fetches).toHaveLength(2);
    expect(s.credits.state.balance).toBe(1000);
    expect(s.credits.log).toEqual(["reserve:suggest", "refund"]);
    expect(lastLog(s)).toMatchObject({ provider: "gemini", fallback: true });
    const again = await post(s.base, BODY, {}, key);
    expect(await err(again)).toBe("provider_rate_limited");
    expect(s.state.fetches).toHaveLength(2);
  });

  it("claude 401 (invalid_key) -> no gemini call, refund", async () => {
    const s = await start({
      suggestProvider: "claude",
      claudeReady: true,
      fetch: byUrl(status(401), okGemini),
    });
    const res = await post(s.base);
    expect(await err(res)).toBe("invalid_key");
    expect(s.state.fetches).toHaveLength(1);
    expect(s.credits.state.balance).toBe(1000);
  });

  it("no claude key, gemini key -> one gemini fetch, fallback:true, primaryCode not_configured", async () => {
    const s = await start({
      suggestProvider: "claude",
      claudeReady: true,
      appKeys: { keys: { claude: null } },
      fetch: byUrl(okClaude, okGemini),
    });
    expect((await post(s.base)).status).toBe(200);
    expect(s.state.fetches).toHaveLength(1);
    expect(s.state.fetches[0].url).toContain("gemini-3.8-flash");
    expect(s.spend.reserves.map((r) => r.provider)).toEqual(["gemini"]);
    expect(lastLog(s)).toMatchObject({
      provider: "gemini",
      fallback: true,
      primaryCode: "not_configured",
    });
  });

  it("replay of a committed fallback op returns the stored outfits, no fetch", async () => {
    const s = await start({
      suggestProvider: "claude",
      claudeReady: true,
      fetch: byUrl(status(503), okGemini),
    });
    const key = randomUUID();
    const first = await post(s.base, BODY, {}, key);
    const body = await first.json();
    const again = await post(s.base, BODY, {}, key);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(body);
    expect(s.state.fetches).toHaveLength(2);
    expect(s.credits.state.balance).toBe(997);
  });

  it("30 candidates + 40 avoid ids fit in 8192 bytes", async () => {
    const ids = Array.from({ length: 30 }, (_, i) => uid(i + 1));
    const avoid = Array.from({ length: 40 }, (_, i) => uid(i + 101));
    const body = { ...BODY, candidateIds: ids, avoidIds: avoid, occasion: "di_lam" };
    expect(Buffer.byteLength(JSON.stringify(body))).toBeLessThan(8192);
    const s = await start();
    expect((await post(s.base, body)).status).toBe(200);
  });

  it("ai_suggest log keys per path: exactly the fixed set; no key, names, reasons or result", async () => {
    // primary ok
    const a = await start({
      suggestProvider: "claude",
      claudeReady: true,
      fetch: byUrl(okClaude, okGemini),
    });
    await (await post(a.base)).text();
    // fallback ok, then a replay of the same key, then a cache hit
    const b = await start({
      suggestProvider: "claude",
      claudeReady: true,
      fetch: byUrl(status(503), okGemini),
    });
    const key = randomUUID();
    await (await post(b.base, BODY, {}, key)).text();
    await (await post(b.base, BODY, {}, key)).text();
    await (await post(b.base)).text();
    // both fail
    const c = await start({
      suggestProvider: "claude",
      claudeReady: true,
      fetch: byUrl(status(503), status(503)),
    });
    await (await post(c.base)).text();
    // missing primary key
    const d = await start({
      suggestProvider: "claude",
      claudeReady: true,
      appKeys: { keys: { claude: null } },
      fetch: byUrl(okClaude, okGemini),
    });
    await (await post(d.base)).text();
    const all = [a, b, c, d].flatMap((s) => s.logs.filter((l) => l.event === "ai_suggest"));
    expect(all.length).toBeGreaterThanOrEqual(6);
    for (const l of all) {
      const expected = l.cache ? [...FIELDS, "cache"].sort() : FIELDS;
      expect(Object.keys(l).sort()).toEqual(expected);
    }
    expect(all.filter((l) => l.cache === "hit")).toHaveLength(2);
    expect(all.some((l) => l.fallback === true)).toBe(true);
    expect(all.some((l) => l.provider === "claude")).toBe(true);
    const text = JSON.stringify([a, b, c, d].flatMap((s) => s.logs));
    for (const secret of [SHARED_KEY, NAME_SENTINEL, REASON]) expect(text).not.toContain(secret);
  });
});
