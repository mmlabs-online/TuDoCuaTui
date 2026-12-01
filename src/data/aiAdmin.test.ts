import { describe, expect, it, vi } from "vitest";

import { AiAdminError, createHttpAiAdmin } from "./aiAdmin";
import type { AdminKeyProvider } from "@/features/admin/adminProviders";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const make = (res: () => Response | Promise<Response>, auth = {}) => {
  const fetchFn = vi.fn(async () => res());
  return { fetchFn, client: createHttpAiAdmin(fetchFn as unknown as typeof fetch, "/api", auth) };
};
const failure = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x) => x,
  );
  expect(e).toBeInstanceOf(AiAdminError);
  return e as AiAdminError;
};
const call = (fetchFn: ReturnType<typeof vi.fn>, i = 0) =>
  fetchFn.mock.calls[i] as unknown as [string, RequestInit];

describe("createHttpAiAdmin", () => {
  it("me GETs /api/auth/me with the bearer and returns {id,email,role}", async () => {
    const me = { id: "u1", email: null, role: "owner" };
    const { fetchFn, client } = make(() => json(me), { getToken: async () => "tok" });
    expect(await client.me()).toEqual(me);
    const [url, init] = call(fetchFn);
    expect(url).toBe("/api/auth/me");
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer tok");
    expect(init).toMatchObject({
      redirect: "manual",
      credentials: "same-origin",
      cache: "no-store",
    });
  });

  it("me rejects a body without a valid role", async () => {
    const e = await failure(make(() => json({ id: "u1", email: null, role: "admin" })).client.me());
    expect(e.code).toBe("internal");
    await failure(make(() => json({ settings: null })).client.me());
  });

  it("listKeys GETs /api/admin/ai-keys and rejects malformed entries", async () => {
    const keys = [{ provider: "gemini", keyHint: "••••abcd", updatedAt: "2026-12-01T00:00:00Z" }];
    const { fetchFn, client } = make(() => json({ keys }));
    expect(await client.listKeys()).toEqual(keys);
    expect(call(fetchFn)[0]).toBe("/api/admin/ai-keys");
    const badKeys = make(() =>
      json({ keys: [{ provider: "evil", keyHint: "x", updatedAt: "y" }] }),
    );
    expect((await failure(badKeys.client.listKeys())).code).toBe("internal");
  });

  it("putKey PUTs exactly {apiKey} and returns keyHint", async () => {
    const { fetchFn, client } = make(() => json({ ok: true, keyHint: "••••wxyz" }));
    expect(await client.putKey("gemini", "k".repeat(24))).toBe("••••wxyz");
    const [url, init] = call(fetchFn);
    expect(url).toBe("/api/admin/ai-keys/gemini");
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(JSON.stringify({ apiKey: "k".repeat(24) }));
  });

  it("putKey/testKey refuse a provider outside the list without calling fetch", async () => {
    const { fetchFn, client } = make(() => json({ ok: true }));
    const evil = "../x" as AdminKeyProvider;
    expect((await failure(client.putKey(evil, "k"))).code).toBe("invalid_provider");
    expect((await failure(client.testKey(evil))).code).toBe("invalid_provider");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("testKey POSTs exactly {} and resolves on {ok:true}", async () => {
    const { fetchFn, client } = make(() => json({ ok: true }));
    await client.testKey("gemini");
    const [url, init] = call(fetchFn);
    expect(url).toBe("/api/admin/ai-keys/gemini/test");
    expect(init.method).toBe("POST");
    expect(init.body).toBe("{}");
    await failure(make(() => json({ ok: false })).client.testKey("gemini"));
  });

  it("spend GETs /api/admin/spend and validates the integer fields", async () => {
    const s = {
      period: "2026-12",
      capMicroUsd: 20_000_000,
      spentMicroUsd: 3_500_000,
      remainingMicroUsd: 16_500_000,
      priceVersion: "v1",
    };
    const { fetchFn, client } = make(() => json(s));
    expect(await client.spend()).toEqual({
      period: "2026-12",
      capMicroUsd: 20_000_000,
      spentMicroUsd: 3_500_000,
      remainingMicroUsd: 16_500_000,
    });
    expect(call(fetchFn)[0]).toBe("/api/admin/spend");
    await failure(make(() => json({ ...s, spentMicroUsd: 1.5 })).client.spend());
  });

  it("maps error envelopes, network failures and auth loss", async () => {
    const err = (code: string, status: number, requestId?: string) =>
      make(() => json({ error: { code, requestId } }, status)).client.spend();
    expect(await failure(err("forbidden", 403))).toMatchObject({ status: 403, code: "forbidden" });
    expect((await failure(err("not_configured", 404))).code).toBe("not_configured");
    expect((await failure(err("invalid_key_format", 400))).code).toBe("invalid_key_format");
    expect(await failure(err("weird_code", 500, "req-1"))).toMatchObject({
      code: "internal",
      requestId: "req-1",
    });
    const down = createHttpAiAdmin((async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch);
    expect((await failure(down.spend())).code).toBe("network");
    expect(
      (await failure(make(() => new Response("<html>", { status: 502 })).client.spend())).code,
    ).toBe("internal");
  });
});
