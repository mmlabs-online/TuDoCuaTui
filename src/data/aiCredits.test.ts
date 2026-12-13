import { describe, expect, it, vi } from "vitest";

import { AiSettingsError } from "./aiSettings";
import { createHttpAiCredits, parseCreditView } from "./aiCredits";

const BODY = {
  credits: {
    balance: { period: "2026-12", monthly: 3, lasting: 2, total: 5 },
    welcome: "approved",
    capReached: false,
    costs: { photo_fill: 1, suggest: 1, outfit_render: 13 },
    provider: "gemini",
    render: { provider: "openai", capReached: false, enabled: true },
  },
};
const clone = () => structuredClone(BODY) as Record<string, any>;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const make = (res: () => Response | Promise<Response>, auth = {}) => {
  const fetchFn = vi.fn(async (..._a: Parameters<typeof fetch>) => res());
  return {
    fetchFn,
    client: createHttpAiCredits(fetchFn as unknown as typeof fetch, "/api", auth),
  };
};
const errOf = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x) => x,
  );
  expect(e).toBeInstanceOf(AiSettingsError);
  return e as AiSettingsError;
};

describe("parseCreditView", () => {
  it("parses the F-706.9 body and ignores extra fields", () => {
    const b = clone();
    b.credits.extra = 1;
    b.credits.costs.sticker = 9;
    expect(parseCreditView(b)).toEqual(BODY.credits);
  });
  it("accepts provider null", () => {
    const b = clone();
    b.credits.provider = null;
    expect(parseCreditView(b).provider).toBeNull();
  });
  it("parses outfit_render and render flags", () => {
    expect(parseCreditView(BODY).costs.outfit_render).toBe(13);
    for (const provider of ["openai", null]) {
      const b = clone();
      b.credits.render = { provider, capReached: true, enabled: true };
      expect(parseCreditView(b).render).toEqual({ provider, capReached: true, enabled: true });
    }
  });
  it("parses render.enabled true and false", () => {
    for (const enabled of [true, false]) {
      const b = clone();
      b.credits.render.enabled = enabled;
      expect(parseCreditView(b).render.enabled).toBe(enabled);
    }
  });
  it("rejects a missing or non-boolean render.enabled", () => {
    const missing = clone();
    delete missing.credits.render.enabled;
    const wrong = clone();
    wrong.credits.render.enabled = "yes";
    for (const b of [missing, wrong]) {
      expect(() => parseCreditView(b)).toThrow(AiSettingsError);
    }
  });
  it("rejects missing or invalid render fields", () => {
    const cases: ((b: Record<string, any>) => unknown)[] = [
      (b) => (delete b.credits.render, b),
      (b) => ((b.credits.render.provider = "claude"), b),
      (b) => ((b.credits.render.capReached = "no"), b),
      (b) => (delete b.credits.costs.outfit_render, b),
    ];
    for (const c of cases) {
      expect(() => parseCreditView(c(clone()))).toThrow(AiSettingsError);
    }
  });
  it("rejects bad shapes", () => {
    const cases: ((b: Record<string, any>) => unknown)[] = [
      () => null,
      () => ({}),
      () => ({ credits: null }),
      (b) => (delete b.credits.balance.total, b),
      (b) => ((b.credits.balance.total = 1.5), b),
      (b) => ((b.credits.balance.total = -1), b),
      (b) => ((b.credits.balance.total = "5"), b),
      (b) => ((b.credits.welcome = "waiting"), b),
      (b) => ((b.credits.capReached = "no"), b),
      (b) => ((b.credits.provider = "openai"), b),
      (b) => (delete b.credits.costs.photo_fill, b),
      (b) => (delete b.credits.costs.suggest, b),
    ];
    for (const c of cases) {
      expect(() => parseCreditView(c(clone()))).toThrow(AiSettingsError);
    }
  });
});

describe("createHttpAiCredits", () => {
  it("GETs /api/ai/credits with no-store and Accept JSON", async () => {
    const { fetchFn, client } = make(() => json(BODY));
    expect(await client.get()).toEqual(BODY.credits);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/ai/credits");
    expect(init).toMatchObject({ method: "GET", cache: "no-store" });
    expect(init.headers).toMatchObject({ Accept: "application/json" });
  });
  it("maps the error envelope to code and requestId", async () => {
    const e = await errOf(
      make(() => json({ error: { code: "internal", requestId: "r1" } }, 500)).client.get(),
    );
    expect([e.code, e.status, e.requestId]).toEqual(["internal", 500, "r1"]);
    const d = await errOf(
      make(() => json({ error: { code: "server_misconfigured" } }, 503)).client.get(),
    );
    expect(d.code).toBe("server_misconfigured");
  });
  it("maps unknown codes, non-JSON and a malformed 200 to internal", async () => {
    for (const res of [
      () => json({ error: { code: "conflict" } }, 409),
      () => new Response("<html>", { status: 502 }),
      () => json({}),
    ]) {
      expect((await errOf(make(res).client.get())).code).toBe("internal");
    }
  });
  it("maps a thrown fetch to network", async () => {
    const e = await errOf(make(() => Promise.reject(new TypeError("x"))).client.get());
    expect([e.code, e.status]).toEqual(["network", 0]);
  });
  it("401 after the retry is unauthorized and calls onAuthLost", async () => {
    const onAuthLost = vi.fn();
    const { client } = make(() => new Response("", { status: 401 }), {
      getToken: async () => "t",
      onAuthLost,
    });
    expect((await errOf(client.get())).code).toBe("unauthorized");
    expect(onAuthLost).toHaveBeenCalledTimes(1);
  });
});
