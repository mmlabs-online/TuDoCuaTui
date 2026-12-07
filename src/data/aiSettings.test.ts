import { describe, expect, it, vi } from "vitest";

import * as aiSettings from "./aiSettings";
import { AiSettingsError, createHttpAiSettings } from "./aiSettings";

const VIEW = {
  provider: "claude",
  model: "claude-haiku-5-5",
  keyHint: "••••wxyz",
  hasKey: true,
  modelSupported: true,
  updatedAt: "2026-11-13T00:00:00Z",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const make = (res: () => Response | Promise<Response>) => {
  const fetchFn = vi.fn(async () => res());
  return { fetchFn, client: createHttpAiSettings(fetchFn as unknown as typeof fetch) };
};
const codeOf = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x) => x,
  );
  expect(e).toBeInstanceOf(AiSettingsError);
  return e as AiSettingsError;
};

describe("createHttpAiSettings", () => {
  it("get returns the view and null", async () => {
    expect(await make(() => json({ settings: VIEW })).client.get()).toEqual(VIEW);
    expect(await make(() => json({ settings: null })).client.get()).toBeNull();
  });

  it("get and deleteKey use the right method, path and request options", async () => {
    const g = make(() => json({ settings: VIEW }));
    await g.client.get();
    expect(g.fetchFn.mock.calls[0]).toMatchObject([
      "/api/ai-settings",
      { method: "GET", redirect: "manual", credentials: "same-origin", cache: "no-store" },
    ]);
    const del = make(() => json({ settings: null }));
    await del.client.deleteKey();
    expect(del.fetchFn.mock.calls[0]).toMatchObject(["/api/ai-settings/key", { method: "DELETE" }]);
  });

  it("has no save or test any more", () => {
    const { client } = make(() => json({ settings: VIEW }));
    expect(Object.keys(client).sort()).toEqual(["deleteKey", "get"]);
  });

  it("maps a thrown fetch to network", async () => {
    const e = await codeOf(make(() => Promise.reject(new TypeError("x"))).client.get());
    expect([e.code, e.status]).toEqual(["network", 0]);
  });

  it("maps a redirect to internal (not unauthorized)", async () => {
    const res = { type: "opaqueredirect", status: 0, ok: false } as unknown as Response;
    const e = await codeOf(make(() => res).client.get());
    expect([e.code, e.status]).toEqual(["internal", 0]);
  });

  it("maps server error codes and keeps the requestId", async () => {
    const a = await codeOf(make(() => json({ error: { code: "invalid_key" } }, 422)).client.get());
    expect([a.code, a.status]).toEqual(["invalid_key", 422]);
    const b = await codeOf(
      make(() => json({ error: { code: "internal", requestId: "r1" } }, 500)).client.get(),
    );
    expect(b.requestId).toBe("r1");
  });

  it("maps unknown codes, non-JSON and malformed 200 to internal", async () => {
    for (const res of [
      () => json({ error: { code: "conflict" } }, 409),
      () => json({ error: { code: "not_found" } }, 404),
      () => new Response("<html>", { status: 502 }),
      () => json({}),
    ]) {
      expect((await codeOf(make(res).client.get())).code).toBe("internal");
    }
  });
});

describe("identity mode (getToken)", () => {
  const withAuth = (statuses: number[], auth: Parameters<typeof createHttpAiSettings>[2]) => {
    const q = [...statuses];
    const fetchFn = vi.fn(async (..._a: Parameters<typeof fetch>) =>
      (q.shift() ?? 200) === 401 ? new Response("", { status: 401 }) : json({ settings: VIEW }),
    );
    return {
      fetchFn,
      client: createHttpAiSettings(fetchFn as unknown as typeof fetch, "/api", auth),
    };
  };
  const bearer = (fn: ReturnType<typeof vi.fn>, n: number) =>
    ((fn.mock.calls[n] as unknown as [string, RequestInit])[1].headers as Record<string, string>)
      .Authorization;

  it("bearer + one retry after a 401", async () => {
    const tokens = ["old", "new"];
    const { fetchFn, client } = withAuth([401, 200], {
      getToken: async () => tokens.shift() ?? null,
    });
    expect(await client.get()).toEqual(VIEW);
    expect(bearer(fetchFn, 0)).toBe("Bearer old");
    expect(bearer(fetchFn, 1)).toBe("Bearer new");
  });

  it("second 401 -> onAuthLost once and an unauthorized AiSettingsError", async () => {
    const onAuthLost = vi.fn();
    const { client } = withAuth([401, 401], { getToken: async () => "t", onAuthLost });
    expect((await codeOf(client.get())).code).toBe("unauthorized");
    expect(onAuthLost).toHaveBeenCalledTimes(1);
  });

  it("no header without getToken; the httpAiSettings singleton is gone", async () => {
    const { fetchFn, client } = withAuth([200], {});
    await client.get();
    expect(bearer(fetchFn, 0)).toBeUndefined();
    expect("httpAiSettings" in aiSettings).toBe(false);
  });
});
