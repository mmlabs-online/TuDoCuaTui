// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { BODY_TIMEOUTS } from "../photos.js";
import { failingAiConfig, fakeAiConfig } from "../test/aiConfig.js";
import { fakeAppKeys, fakeCredits, fakeSpend, SHARED_KEY } from "../test/fake-ai.js";
import { AI_ERROR_STATUS } from "./catalog.js";
import { mapClaudeError } from "./providerErrors.js";
import { CREDIT_PRICES, RESERVATION_TTL_MS } from "./creditMath.js";
import { estimateMicroUsd } from "./spendPrices.js";
import { OPENAI_EDITS_TIMEOUT_MS } from "./openai.js";
import {
  FALLBACK_CODES,
  hashBytes,
  hashJson,
  mapReserve,
  parseOpKey,
  replayAnswer,
  runPaidCall,
  settleOutcome,
} from "./paidCall.js";
import { kindTargets, SHARED_IMAGE, SHARED_TEXT } from "./shared.js";

describe("mapReserve", () => {
  it("insufficient->402 credits_exhausted, welcome_pending->402 welcome_pending, op_key_mismatch->400 bad_request", () => {
    expect(mapReserve({ status: "insufficient" })).toEqual({
      status: 402,
      code: "credits_exhausted",
    });
    expect(mapReserve({ status: "welcome_pending" })).toEqual({
      status: 402,
      code: "welcome_pending",
    });
    expect(mapReserve({ status: "op_key_mismatch" })).toEqual({ status: 400, code: "bad_request" });
    expect(mapReserve({ status: "reserved" })).toBeNull();
    expect(mapReserve({ status: "replay" })).toBeNull();
  });

  it("the new codes carry the statuses the catalog declares", () => {
    expect(AI_ERROR_STATUS.credits_exhausted).toBe(402);
    expect(AI_ERROR_STATUS.welcome_pending).toBe(402);
  });
});

describe("replayAnswer", () => {
  const op = (o: object) => ({ state: "reserved", expired: false, errorCode: null, ...o });
  it("committed -> compare; live reserved -> 503 ai_busy Retry-After 5; expired reserved -> expire", () => {
    expect(replayAnswer(op({ state: "committed" }))).toEqual({ action: "compare" });
    expect(replayAnswer(op({}))).toEqual({
      action: "respond",
      status: 503,
      code: "ai_busy",
      headers: { "Retry-After": "5" },
    });
    expect(replayAnswer(op({ expired: true }))).toEqual({ action: "expire" });
  });

  it("refunded -> the stored error code with its status; without a code -> 502 provider_unavailable", () => {
    expect(replayAnswer(op({ state: "refunded", errorCode: "ai_cap_reached" }))).toEqual({
      action: "respond",
      status: 503,
      code: "ai_cap_reached",
    });
    expect(replayAnswer(op({ state: "refunded", errorCode: "not_sent" }))).toEqual({
      action: "respond",
      status: 502,
      code: "provider_unavailable",
    });
    expect(replayAnswer(op({ state: "refunded" }))).toMatchObject({ status: 502 });
  });
});

describe("settleOutcome", () => {
  it("ok -> commit; every failure -> refund and the spend outcome is the failure code", () => {
    expect(settleOutcome("ok")).toEqual({ spend: "ok", credits: "commit" });
    for (const code of [
      "provider_bad_response",
      "provider_unavailable",
      "invalid_key",
      "key_forbidden",
      "model_unavailable",
      "provider_rate_limited",
      "not_sent",
    ]) {
      expect(settleOutcome(code)).toEqual({ spend: code, credits: "refund" });
    }
  });
});

describe("parseOpKey", () => {
  it("missing, empty, 129 chars and bad characters are refused; a UUID passes", () => {
    for (const v of [undefined, "", "x".repeat(129), "has space", "a/b", ["a", "b"]]) {
      expect(parseOpKey({ "idempotency-key": v as never })).toEqual({ ok: false });
    }
    const id = "3f2b1c9e-8a4d-4b7e-9c11-0a1b2c3d4e5f";
    expect(parseOpKey({ "idempotency-key": id })).toEqual({ ok: true, opKey: id });
  });
});

describe("hashes", () => {
  it("hashBytes is sha256 hex; hashJson is stable for the canonical suggest body", () => {
    expect(hashBytes(Buffer.from("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    const body = {
      candidateIds: ["a", "b"],
      season: "winter",
      weather: { cold: true },
      avoidIds: [],
    };
    expect(hashJson(body)).toBe(hashJson({ ...body }));
    expect(hashJson(body)).not.toBe(hashJson({ ...body, season: "summer" }));
    expect(hashJson(body)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("price and timeout invariants", () => {
  it("kinds map to CREDIT_PRICES (D53: photo fill 1; D62(5): suggest 3)", () => {
    expect(CREDIT_PRICES.photo_fill).toBe(1);
    expect(CREDIT_PRICES.suggest).toBe(3);
    expect(SHARED_TEXT).toEqual({ provider: "gemini", model: "gemini-3.5-flash-lite" });
  });

  it("outfit_render costs 13 credits (D59(5))", () => {
    expect(CREDIT_PRICES.outfit_render).toBe(13);
    expect(SHARED_IMAGE).toEqual({ provider: "openai", model: "gpt-image-2.6-flare" });
  });

  it("the render call timeout plus the body read is below RESERVATION_TTL_MS", () => {
    expect(OPENAI_EDITS_TIMEOUT_MS + BODY_TIMEOUTS.totalMs).toBeLessThan(RESERVATION_TTL_MS);
  });

  it("body and provider timeouts are below RESERVATION_TTL_MS", () => {
    // gemini.js defaults: 45 s photo fill, 30 s suggest; the body read comes first for a photo fill.
    expect(BODY_TIMEOUTS.totalMs + 45_000 + 30_000).toBeLessThan(RESERVATION_TTL_MS);
  });
});

function fakeRes() {
  const out = { status: 0, body: null as unknown, headers: {} as Record<string, string> };
  const res = {
    destroyed: false,
    listeners: [] as (() => void)[],
    once(_event: string, fn: () => void) {
      this.listeners.push(fn);
    },
    emitClose() {
      this.listeners.forEach((fn) => fn());
    },
    writeHead(status: number, headers: Record<string, string>) {
      out.status = status;
      out.headers = headers;
    },
    end(payload: string) {
      out.body = JSON.parse(payload);
    },
  };
  return { res, out };
}

function setup(
  o: {
    credits?: ReturnType<typeof fakeCredits>;
    spend?: ReturnType<typeof fakeSpend>;
    suggestProvider?: "claude" | "gemini";
    claudeReady?: boolean;
    onAttempt?: (a: { provider: string; fallback: boolean; primaryCode: string | null }) => void;
    call?: (p: {
      provider: string;
      key: string;
      model: string;
      signal: AbortSignal;
    }) => Promise<{ ok: true; result: unknown } | { ok: false; code: string }>;
    input?: (o: { replay: boolean }) => Promise<any>;
    commitStatus?: string;
    kind?: "photo_fill" | "suggest" | "outfit_render";
    appKeys?: ReturnType<typeof fakeAppKeys>;
    aiConfig?: { get(): Promise<any>; invalidate(): void } | null;
    onCommitted?: (result: unknown) => Promise<void>;
    present?: (result: any) => unknown;
  } = {},
) {
  const credits = o.credits ?? fakeCredits({ balance: 5 });
  const spend = o.spend ?? fakeSpend();
  const appKeys = o.appKeys ?? fakeAppKeys();
  const aiConfig = o.aiConfig === undefined ? fakeAiConfig() : o.aiConfig;
  const { res, out } = fakeRes();
  const logs: Record<string, unknown>[] = [];
  const answers: [string, number, string][] = [];
  if (o.commitStatus) {
    credits.commit = async () => ({ status: o.commitStatus as never, op: undefined as never });
  }
  const run = (opKey = "k1") =>
    runPaidCall({
      ai: {
        credits,
        spend,
        appKeys,
        aiConfig,
        targets: kindTargets({
          provider: o.suggestProvider ?? "claude",
          claudeReady: o.claudeReady ?? true,
        }),
      } as never,
      userId: "u1",
      opKey,
      kind: o.kind ?? "photo_fill",
      res: res as never,
      log: (e) => logs.push(e),
      id: "req",
      unread: () => false,
      reject: (status, code) => answers.push(["reject", status, code]),
      fail: (status, code) => answers.push(["fail", status, code]),
      done: (code) => logs.push({ done: code }),
      onCommitted: o.onCommitted,
      onAttempt: o.onAttempt,
      present: o.present,
      getInput: o.input ?? (async () => ({ ok: true, hash: "h".repeat(64), input: "in" })),
      call:
        o.call ??
        (async ({ key, model }) => ({ ok: true, result: { key: key === SHARED_KEY, model } })),
    });
  return { credits, spend, appKeys, aiConfig, res, out, logs, answers, run };
}

describe("runPaidCall with fakes", () => {
  it("success: reserves, calls with the shared key and model, settles spend ok, commits, answers 200", async () => {
    const t = setup();
    await t.run();
    expect(t.out).toMatchObject({
      status: 200,
      body: { key: true, model: SHARED_TEXT.model },
    });
    expect(t.credits.log).toEqual(["reserve:photo_fill", "commit"]);
    expect(t.spend.settles.map((s) => s.outcome)).toEqual(["ok"]);
    expect(t.credits.ops.get("u1:k1")).toMatchObject({
      state: "committed",
      requestHash: "h".repeat(64),
    });
  });

  it("provider failure: spend settled with the code, credits refunded with the code, error answered", async () => {
    const t = setup({ call: async () => ({ ok: false, code: "provider_unavailable" }) });
    await t.run();
    expect(t.answers).toEqual([["fail", 502, "provider_unavailable"]]);
    expect(t.spend.settles.map((s) => s.outcome)).toEqual(["provider_unavailable"]);
    expect(t.credits.ops.get("u1:k1")).toMatchObject({
      state: "refunded",
      errorCode: "provider_unavailable",
    });
    expect(t.credits.state.balance).toBe(5);
  });

  it("input failure after the reserve: refund, spend settled not_sent, no provider call", async () => {
    let called = 0;
    const t = setup({
      input: async () => ({ ok: false, status: 400, code: "invalid_photo" }),
      call: async () => {
        called++;
        return { ok: true, result: {} };
      },
    });
    await t.run();
    expect(called).toBe(0);
    expect(t.answers).toEqual([["fail", 400, "invalid_photo"]]);
    expect(t.spend.settles.map((s) => s.outcome)).toEqual(["not_sent"]);
    expect(t.credits.state.balance).toBe(5);
  });

  it("client gone before the provider call: not_sent, refund, no call", async () => {
    let called = 0;
    const t: ReturnType<typeof setup> = setup({
      input: async () => {
        t.res.destroyed = true;
        return { ok: true, hash: "h".repeat(64), input: "x" };
      },
      call: async () => {
        called++;
        return { ok: true, result: {} };
      },
    });
    await t.run();
    expect(called).toBe(0);
    expect(t.spend.settles.map((s) => s.outcome)).toEqual(["not_sent"]);
    expect(t.credits.state.balance).toBe(5);
  });

  it("commit returning expired still answers the result and logs credit_commit_expired", async () => {
    const t = setup({ commitStatus: "expired" });
    await t.run();
    expect(t.out.status).toBe(200);
    expect(t.logs).toContainEqual({ event: "credit_commit_expired", id: "req" });
  });

  it("an expired reservation on replay is refunded and answers 502 provider_unavailable", async () => {
    const credits = fakeCredits({ balance: 5 });
    credits.ops.set("u1:k1", {
      opKey: "k1",
      kind: "photo_fill",
      state: "reserved",
      expired: true,
      requestHash: null,
      result: null,
      errorCode: null,
    });
    const t = setup({ credits });
    await t.run();
    expect(t.answers).toEqual([["fail", 502, "provider_unavailable"]]);
    expect(credits.ops.get("u1:k1")).toMatchObject({ state: "refunded" });
  });

  it("a thrown DB error after the reserve refunds the credits and rethrows", async () => {
    const spend = fakeSpend();
    spend.reserve = async () => {
      throw new Error("db down");
    };
    const t = setup({ spend });
    await expect(t.run()).rejects.toThrow("db down");
    expect(t.credits.ops.get("u1:k1")).toMatchObject({ state: "refunded" });
  });
});

describe("onCommitted hook (F-707.3)", () => {
  it("runs once with the result after commit and before the 200", async () => {
    const seen: unknown[] = [];
    let statusAtHook: number | undefined;
    const t = setup({
      onCommitted: async (r) => {
        seen.push(r);
        statusAtHook = t.out.status;
        expect(t.credits.log).toEqual(["reserve:photo_fill", "commit"]);
      },
    });
    await t.run();
    expect(seen).toEqual([{ key: true, model: SHARED_TEXT.model }]);
    expect(statusAtHook).toBe(0);
    expect(t.out.status).toBe(200);
  });

  it("is not called on a provider failure, on commit status expired / noop, or on a replay", async () => {
    const hook = vi.fn(async () => {});
    await setup({
      onCommitted: hook,
      call: async () => ({ ok: false, code: "provider_unavailable" }),
    }).run();
    await setup({ onCommitted: hook, commitStatus: "expired" }).run();
    await setup({ onCommitted: hook, commitStatus: "noop" }).run();
    const t = setup({ onCommitted: hook });
    await t.run();
    expect(hook).toHaveBeenCalledTimes(1);
    await t.run();
    expect(hook).toHaveBeenCalledTimes(1);
  });

  it("throwing: still 200, op committed, fixed-field log with no result text", async () => {
    const t = setup({
      onCommitted: async () => {
        throw Object.assign(new Error("secret-result-text"), { code: "08006" });
      },
    });
    await t.run();
    expect(t.out.status).toBe(200);
    expect(t.credits.ops.get("u1:k1")).toMatchObject({ state: "committed" });
    expect(t.logs).toContainEqual({
      event: "suggest_cache_write_failed",
      id: "req",
      code: "08006",
    });
    expect(JSON.stringify(t.logs)).not.toContain("secret-result-text");
  });
});

describe("per-kind provider target (F-711.2)", () => {
  it("photo_fill: open gemini, reserve spend on SHARED_TEXT, call with SHARED_TEXT.model and provider", async () => {
    let seen = { provider: "", model: "" };
    const t = setup({
      kind: "photo_fill",
      call: async (p) => {
        seen = { provider: p.provider, model: p.model };
        return { ok: true, result: {} };
      },
    });
    await t.run();
    expect(t.appKeys.calls).toEqual(["gemini"]);
    expect(t.spend.reserves).toEqual([
      { provider: "gemini", model: SHARED_TEXT.model, kind: "photo_fill" },
    ]);
    expect(seen).toEqual({ provider: "gemini", model: SHARED_TEXT.model });
    expect(t.credits.log).toEqual(["reserve:photo_fill", "commit"]);
  });

  it("suggest: opens both keys, reserves 3 credits and the primary's spend, calls the primary only", async () => {
    for (const [p, model] of [
      ["claude", "claude-sonnet-5-5"],
      ["gemini", "gemini-3.8-flash"],
    ] as const) {
      const seen: string[] = [];
      const t = setup({
        kind: "suggest",
        suggestProvider: p,
        call: async (c) => {
          seen.push(`${c.provider}:${c.model}`);
          return { ok: true, result: {} };
        },
      });
      await t.run();
      expect(t.appKeys.calls).toEqual(p === "claude" ? ["claude", "gemini"] : ["gemini", "claude"]);
      expect(t.spend.reserves).toEqual([{ provider: p, model, kind: "suggest" }]);
      expect(seen).toEqual([`${p}:${model}`]);
      expect(t.credits.log).toEqual(["reserve:suggest", "commit"]);
      expect(t.credits.state.balance).toBe(5 - 3 + 0);
    }
  });

  it("outfit_render: open openai, reserve spend on SHARED_IMAGE, call with SHARED_IMAGE.model, 13 credits", async () => {
    let model = "";
    const t = setup({
      kind: "outfit_render",
      credits: fakeCredits({ balance: 20 }),
      call: async (p) => {
        model = p.model;
        return { ok: true, result: { renderId: "r" } };
      },
    });
    await t.run();
    expect(t.appKeys.calls).toEqual(["openai"]);
    expect(t.spend.reserves).toEqual([
      { provider: "openai", model: SHARED_IMAGE.model, kind: "outfit_render" },
    ]);
    expect(model).toBe(SHARED_IMAGE.model);
    expect(t.credits.log).toEqual(["reserve:outfit_render", "commit"]);
    expect(t.credits.state.balance).toBe(7);
  });

  it("photo_fill: client close during the call aborts the signal; outfit_render: it does not, and the result is committed", async () => {
    for (const [kind, aborted] of [
      ["photo_fill", true],
      ["outfit_render", false],
    ] as const) {
      let signal: AbortSignal | undefined;
      const t = setup({
        kind,
        credits: fakeCredits({ balance: 20 }),
        call: async (p) => {
          signal = p.signal;
          (t.res as any).emitClose();
          return { ok: true, result: { done: true } };
        },
      });
      await t.run();
      expect(signal?.aborted, kind).toBe(aborted);
      expect(t.credits.ops.get("u1:k1"), kind).toMatchObject({ state: "committed" });
    }
  });

  it("outfit_render with spend reserve 'unpriced' -> 503 server_misconfigured, call never invoked, credits refunded", async () => {
    let called = 0;
    const t = setup({
      kind: "outfit_render",
      credits: fakeCredits({ balance: 20 }),
      spend: fakeSpend({ unpriced: true }),
      call: async () => {
        called++;
        return { ok: true, result: {} };
      },
    });
    await t.run();
    expect(called).toBe(0);
    expect(t.answers).toEqual([["fail", 503, "server_misconfigured"]]);
    expect(t.credits.state.balance).toBe(20);
  });

  it("outfit_render with the openai key not configured -> 409, no credit reserve, no call", async () => {
    let called = 0;
    const t = setup({
      kind: "outfit_render",
      appKeys: fakeAppKeys({ key: null }),
      call: async () => {
        called++;
        return { ok: true, result: {} };
      },
    });
    await t.run();
    expect(t.answers).toEqual([["fail", 409, "not_configured"]]);
    expect(t.credits.log).toEqual([]);
    expect(called).toBe(0);
  });

  it("an unknown kind throws before the shared key is opened", async () => {
    const t = setup({ kind: "toString" as never });
    await expect(t.run()).rejects.toThrow("unknown kind");
    expect(t.appKeys.calls).toEqual([]);
    expect(t.credits.log).toEqual([]);
  });
});

describe("config-driven price and try-on switch (F-1201.1)", () => {
  it("outfit_render with tryOnEnabled false -> 409 tryon_off; appKeys.open, credits.reserve, spend.reserve and call never invoked", async () => {
    let called = 0;
    const appKeys = fakeAppKeys();
    const open = vi.spyOn(appKeys, "open");
    const t = setup({
      kind: "outfit_render",
      appKeys,
      aiConfig: fakeAiConfig({ tryOnEnabled: false }),
      call: async () => {
        called++;
        return { ok: true, result: {} };
      },
    });
    await t.run();
    expect(t.answers).toEqual([["fail", 409, "tryon_off"]]);
    expect(open).not.toHaveBeenCalled();
    expect(t.credits.log).toEqual([]);
    expect(t.spend.settles).toEqual([]);
    expect(called).toBe(0);
  });

  it("photo_fill and suggest proceed with tryOnEnabled false", async () => {
    for (const kind of ["photo_fill", "suggest"] as const) {
      const t = setup({ kind, aiConfig: fakeAiConfig({ tryOnEnabled: false }) });
      await t.run();
      expect(t.out.status).toBe(200);
    }
  });

  it("credits.reserve receives the configured price (photo_fill 4, outfit_render 0)", async () => {
    const a = setup({ aiConfig: fakeAiConfig({ prices: { photo_fill: 4 } }) });
    await a.run();
    expect(a.credits.state.lastPrice).toBe(4);
    const b = setup({
      kind: "outfit_render",
      aiConfig: fakeAiConfig({ prices: { outfit_render: 0 } }),
    });
    await b.run();
    expect(b.credits.state.lastPrice).toBe(0);
    expect(b.out.status).toBe(200);
  });

  it("aiConfig.get rejects -> runPaidCall rejects before any reserve; aiConfig null -> 503 db_unavailable", async () => {
    const t = setup({ aiConfig: failingAiConfig(new Error("boom")) });
    await expect(t.run()).rejects.toThrow("boom");
    expect(t.credits.log).toEqual([]);
    expect(t.spend.settles).toEqual([]);
    const n = setup({ aiConfig: null });
    await n.run();
    expect(n.answers).toEqual([["fail", 503, "db_unavailable"]]);
  });
});

describe("present hook and getInput({replay}) (F-711.4)", () => {
  it("present transforms the fresh answer; credits.commit still gets the raw result", async () => {
    const t = setup({
      kind: "outfit_render",
      credits: fakeCredits({ balance: 30 }),
      call: async () => ({ ok: true, result: { renderId: "r1" } }),
      present: (r) => ({ ...r, cached: false }),
    });
    await t.run();
    expect(t.out).toMatchObject({ status: 200, body: { renderId: "r1", cached: false } });
    expect(t.credits.ops.get("u1:k1")).toMatchObject({
      state: "committed",
      result: { renderId: "r1" },
    });
  });

  it("replay: getInput({replay:true}) and present(op.result) is sent; fresh: getInput({replay:false}); no second call", async () => {
    const seen: boolean[] = [];
    let calls = 0;
    const t = setup({
      kind: "outfit_render",
      credits: fakeCredits({ balance: 30 }),
      input: async ({ replay }) => {
        seen.push(replay);
        return { ok: true, hash: "h".repeat(64), input: null };
      },
      call: async () => {
        calls++;
        return { ok: true, result: { renderId: "r1" } };
      },
      present: (r) => ({ shown: r.renderId }),
    });
    await t.run();
    expect(t.out.body).toEqual({ shown: "r1" });
    await t.run();
    expect(seen).toEqual([false, true]);
    expect(t.out.body).toEqual({ shown: "r1" });
    expect(calls).toBe(1);
  });

  it("the default present is the identity (tag and suggest bodies are unchanged)", async () => {
    const t = setup({ call: async () => ({ ok: true, result: { a: 1 } }) });
    await t.run();
    expect(t.out.body).toEqual({ a: 1 });
    await t.run();
    expect(t.out.body).toEqual({ a: 1 });
  });
});

describe("suggest fallback chain (F-712.2, D62(4))", () => {
  const ok = { ok: true as const, result: { outfits: [] } };
  const fail = (code: string) => ({ ok: false as const, code });
  /** Primary (claude) answers `first`, then gemini answers `second`. */
  const scripted = (first: { ok: boolean; code?: string }, second = ok as any) => {
    const providers: string[] = [];
    return {
      providers,
      call: async (p: { provider: string }) => {
        providers.push(p.provider);
        return providers.length === 1 ? (first as any) : second;
      },
    };
  };

  it("FALLBACK_CODES is the frozen D62(4) set", () => {
    expect([...FALLBACK_CODES].sort()).toEqual([
      "provider_bad_response",
      "provider_rate_limited",
      "provider_unavailable",
    ]);
    expect(Object.isFrozen(FALLBACK_CODES)).toBe(true);
  });

  it("fallback matrix: three codes -> exactly one fallback call; the others -> none", async () => {
    const rows: [string, number][] = [
      ["provider_unavailable", 2],
      ["provider_rate_limited", 2],
      ["provider_bad_response", 2],
      ["invalid_key", 1],
      ["key_forbidden", 1],
      ["model_unavailable", 1],
      ["bad_request", 1],
      ["internal", 1],
    ];
    for (const [code, calls] of rows) {
      const s = scripted(fail(code));
      const t = setup({ kind: "suggest", call: s.call });
      await t.run();
      expect(s.providers.length, code).toBe(calls);
      expect(s.providers, code).toEqual(calls === 2 ? ["claude", "gemini"] : ["claude"]);
      if (calls === 1) {
        expect(t.credits.ops.get("u1:k1"), code).toMatchObject({
          state: "refunded",
          errorCode: code,
        });
      }
    }
  });

  it("fallback: two spend reserves with their own provider/model; first settled with its code, second ok; one commit", async () => {
    const s = scripted(fail("provider_rate_limited"));
    const attempts: unknown[] = [];
    const t = setup({
      kind: "suggest",
      call: s.call,
      onAttempt: (a) => attempts.push(a),
    });
    await t.run();
    expect(t.spend.reserves).toEqual([
      { provider: "claude", model: "claude-sonnet-5-5", kind: "suggest" },
      { provider: "gemini", model: "gemini-3.8-flash", kind: "suggest" },
    ]);
    expect(t.spend.settles.map((x) => x.outcome)).toEqual(["provider_rate_limited", "ok"]);
    expect(t.credits.log).toEqual(["reserve:suggest", "commit"]);
    expect(t.credits.state.balance).toBe(2);
    expect(t.out.status).toBe(200);
    expect(attempts).toEqual([
      { provider: "claude", fallback: false, primaryCode: null },
      { provider: "gemini", fallback: true, primaryCode: "provider_rate_limited" },
    ]);
  });

  it("a Claude 400 (mapClaudeError) never falls back: one call, refunded with internal, answered 500, spend settled internal", async () => {
    const s = scripted(fail(mapClaudeError(400)));
    const t = setup({ kind: "suggest", call: s.call });
    await t.run();
    expect(s.providers).toEqual(["claude"]);
    expect(t.spend.settles.map((x) => x.outcome)).toEqual(["internal"]);
    expect(t.credits.log).toEqual(["reserve:suggest", "refund"]);
    expect(t.credits.ops.get("u1:k1")).toMatchObject({ state: "refunded", errorCode: "internal" });
    expect(t.answers).toEqual([["fail", 500, "internal"]]);
  });

  it("a Claude 529 (mapClaudeError) falls back exactly once: claude then gemini, settles [provider_rate_limited, ok], one commit", async () => {
    const s = scripted(fail(mapClaudeError(529)));
    const t = setup({ kind: "suggest", call: s.call });
    await t.run();
    expect(s.providers).toEqual(["claude", "gemini"]);
    expect(t.spend.settles.map((x) => x.outcome)).toEqual(["provider_rate_limited", "ok"]);
    expect(t.credits.log).toEqual(["reserve:suggest", "commit"]);
  });

  it("both fail: two settles, one refund with the last code, answered with the last code", async () => {
    const s = scripted(fail("provider_unavailable"), fail("provider_bad_response"));
    const t = setup({ kind: "suggest", call: s.call });
    await t.run();
    expect(t.spend.settles.map((x) => x.outcome)).toEqual([
      "provider_unavailable",
      "provider_bad_response",
    ]);
    expect(t.credits.log).toEqual(["reserve:suggest", "refund"]);
    expect(t.credits.ops.get("u1:k1")).toMatchObject({
      state: "refunded",
      errorCode: "provider_bad_response",
    });
    expect(t.credits.state.balance).toBe(5);
    expect(t.answers).toEqual([["fail", 502, "provider_bad_response"]]);
  });

  it("primary key not_configured or key_unreadable -> no primary reserve or call; the fallback runs once", async () => {
    for (const k of [null, "unreadable"] as const) {
      const s = scripted(ok);
      const attempts: unknown[] = [];
      const t = setup({
        kind: "suggest",
        appKeys: fakeAppKeys({ keys: { claude: k } }),
        call: s.call,
        onAttempt: (a) => attempts.push(a),
      });
      await t.run();
      expect(s.providers).toEqual(["gemini"]);
      expect(t.spend.reserves.map((r) => r.provider)).toEqual(["gemini"]);
      expect(attempts).toEqual([
        {
          provider: "gemini",
          fallback: true,
          primaryCode: k === null ? "not_configured" : "key_unreadable",
        },
      ]);
      expect(t.out.status).toBe(200);
    }
  });

  it("a failing last live target has no fallback after it (primary key missing, gemini fails)", async () => {
    const s = scripted(fail("provider_unavailable"));
    const t = setup({
      kind: "suggest",
      appKeys: fakeAppKeys({ keys: { claude: null } }),
      call: s.call,
    });
    await t.run();
    expect(s.providers).toEqual(["gemini"]);
    expect(t.answers).toEqual([["fail", 502, "provider_unavailable"]]);
    expect(t.credits.state.balance).toBe(5);
  });

  it("both keys missing -> stop with the primary's code, nothing reserved", async () => {
    const t = setup({
      kind: "suggest",
      appKeys: fakeAppKeys({ key: null }),
    });
    await t.run();
    expect(t.answers).toEqual([["fail", 409, "not_configured"]]);
    expect(t.credits.log).toEqual([]);
    expect(t.spend.reserves).toEqual([]);
  });

  it("credits_exhausted / welcome_pending on the credit reserve -> no spend reserve and no provider call", async () => {
    for (const [credits, code] of [
      [fakeCredits({ balance: 0 }), "credits_exhausted"],
      [fakeCredits({ balance: 0, welcomePending: true }), "welcome_pending"],
    ] as const) {
      const s = scripted(ok);
      const t = setup({ kind: "suggest", credits, call: s.call });
      await t.run();
      expect(t.answers).toEqual([["fail", 402, code]]);
      expect(s.providers).toEqual([]);
      expect(t.spend.reserves).toEqual([]);
    }
  });

  it("cap_reached on the primary reserve -> ai_cap_reached, refunded, no provider call", async () => {
    const s = scripted(ok);
    const t = setup({ kind: "suggest", spend: fakeSpend({ cap: true }), call: s.call });
    await t.run();
    expect(t.answers).toEqual([["fail", 503, "ai_cap_reached"]]);
    expect(s.providers).toEqual([]);
    expect(t.credits.state.balance).toBe(5);
  });

  it("fallback reserve cap_reached -> ai_cap_reached, refunded, no second call; unpriced -> server_misconfigured", async () => {
    const s = scripted(fail("provider_unavailable"));
    const t = setup({ kind: "suggest", spend: fakeSpend({ capOn: 2 }), call: s.call });
    await t.run();
    expect(s.providers).toEqual(["claude"]);
    expect(t.answers).toEqual([["fail", 503, "ai_cap_reached"]]);
    expect(t.spend.settles.map((x) => x.outcome)).toEqual(["provider_unavailable"]);
    expect(t.credits.state.balance).toBe(5);

    const spend = fakeSpend();
    const real = spend.reserve;
    let n = 0;
    spend.reserve = async (p) => (++n === 2 ? ({ status: "unpriced" } as never) : real(p));
    const s2 = scripted(fail("provider_unavailable"));
    const u = setup({ kind: "suggest", spend, call: s2.call });
    await u.run();
    expect(s2.providers).toEqual(["claude"]);
    expect(u.answers).toEqual([["fail", 503, "server_misconfigured"]]);
    expect(u.credits.state.balance).toBe(5);
  });

  it("res destroyed after the primary failed -> no fallback call, refund with the primary's code", async () => {
    const providers: string[] = [];
    const t: ReturnType<typeof setup> = setup({
      kind: "suggest",
      call: async (p) => {
        providers.push(p.provider);
        t.res.destroyed = true;
        return { ok: false, code: "provider_unavailable" };
      },
    });
    await t.run();
    expect(providers).toEqual(["claude"]);
    expect(t.spend.reserves.length).toBe(1);
    expect(t.credits.ops.get("u1:k1")).toMatchObject({
      state: "refunded",
      errorCode: "provider_unavailable",
    });
    expect(t.answers).toEqual([["fail", 502, "provider_unavailable"]]);
  });

  it("DB error between attempts -> refund internal once, rethrow", async () => {
    const spend = fakeSpend();
    const real = spend.reserve;
    let n = 0;
    spend.reserve = async (p) => {
      if (++n === 2) throw new Error("db down");
      return real(p);
    };
    const s = scripted(fail("provider_unavailable"));
    const t = setup({ kind: "suggest", spend, call: s.call });
    await expect(t.run()).rejects.toThrow("db down");
    expect(t.credits.log.filter((l) => l === "refund")).toHaveLength(1);
    expect(t.credits.ops.get("u1:k1")).toMatchObject({ state: "refunded", errorCode: "internal" });
    expect(t.spend.settles.map((x) => x.outcome)).toEqual(["provider_unavailable"]);
  });

  it("single-target kinds (photo_fill, outfit_render): one key open, one reserve, call gets the provider; a provider failure never falls back", async () => {
    for (const [kind, provider] of [
      ["photo_fill", "gemini"],
      ["outfit_render", "openai"],
    ] as const) {
      const seen: string[] = [];
      const t = setup({
        kind,
        credits: fakeCredits({ balance: 20 }),
        call: async (p) => {
          seen.push(p.provider);
          return { ok: false, code: "provider_unavailable" };
        },
      });
      await t.run();
      expect(seen, kind).toEqual([provider]);
      expect(t.appKeys.calls, kind).toEqual([provider]);
      expect(t.spend.reserves.length, kind).toBe(1);
    }
  });

  it("suggest, claude not ready: opens only the gemini key, no claude call on gemini failure", async () => {
    const seen: string[] = [];
    const t = setup({
      kind: "suggest",
      suggestProvider: "claude",
      claudeReady: false,
      call: async (c) => {
        seen.push(c.provider);
        return { ok: false, code: "provider_unavailable" };
      },
    });
    await t.run();
    expect(t.appKeys.calls).toEqual(["gemini"]);
    expect(seen).toEqual(["gemini"]);
    expect(t.spend.reserves.length).toBe(1);
  });

  it("the suggest estimates for both targets exist (D53: unpriced models are refused)", () => {
    for (const p of ["claude", "gemini"] as const) {
      for (const tg of kindTargets({ provider: p, claudeReady: true }).suggest) {
        expect(estimateMicroUsd(tg.provider, tg.model, "suggest")).not.toBeNull();
      }
    }
  });
});
