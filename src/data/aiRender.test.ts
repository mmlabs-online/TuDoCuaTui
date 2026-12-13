import { describe, expect, it, vi } from "vitest";

import { ApiError } from "./apiErrors";
import { AiSettingsError } from "./aiSettings";
import { createHttpAiRender } from "./aiRender";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const make = (res: () => Response | Promise<Response>) => {
  const fetchFn = vi.fn(async (..._a: unknown[]) => res());
  return { fetchFn, client: createHttpAiRender(fetchFn as unknown as typeof fetch) };
};
const failure = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x) => x,
  );
  expect(e).toBeInstanceOf(AiSettingsError);
  return e as AiSettingsError;
};
const call = (f: ReturnType<typeof make>["fetchFn"], i = 0) =>
  f.mock.calls[i] as unknown as [string, RequestInit & { headers: Record<string, string> }];

const LOOKUP = { renderId: null, stale: false, cost: 13, notShown: ["z"] };
const INPUT = { itemIds: ["a", "b"], characterId: "nu" };

describe("lookup", () => {
  it("sends GET with items and character", async () => {
    const { fetchFn, client } = make(() => json(LOOKUP));
    await client.lookup(INPUT);
    const [url, init] = call(fetchFn);
    expect(url).toBe("/api/ai/render?items=a,b&character=nu");
    expect(init.method).toBe("GET");
    expect(init.cache).toBe("no-store");
    expect(init.headers.Accept).toBe("application/json");
    expect(init.body).toBeUndefined();
  });
  it.each([13, 0])("returns the server cost unchanged (%i)", async (cost) => {
    const body = { renderId: cost ? null : "r1", stale: !cost, cost, notShown: ["z"] };
    const { client } = make(() => json(body));
    expect(await client.lookup(INPUT)).toEqual(body);
  });
  it.each([
    { ...LOOKUP, cost: -1 },
    { ...LOOKUP, cost: 1.5 },
    { ...LOOKUP, cost: "13" },
    { ...LOOKUP, notShown: "z" },
    { ...LOOKUP, notShown: [1] },
    { ...LOOKUP, stale: "no" },
    { ...LOOKUP, renderId: 5 },
    null,
  ])("rejects a bad shape %#", async (body) => {
    const e = await failure(make(() => json(body)).client.lookup(INPUT));
    expect(e.code).toBe("internal");
  });
});

describe("render", () => {
  it("posts exactly itemIds, characterId, redraw with the given Idempotency-Key", async () => {
    const { fetchFn, client } = make(() =>
      json({ renderId: "r1", cached: false, stale: false, notShown: [] }),
    );
    const ctl = new AbortController();
    await client.render({ ...INPUT, redraw: false }, "op-1", ctl.signal);
    const [url, init] = call(fetchFn);
    expect(url).toBe("/api/ai/render");
    expect(init.method).toBe("POST");
    expect(init.headers["Idempotency-Key"]).toBe("op-1");
    expect(init.signal).toBe(ctl.signal);
    const body = JSON.parse(init.body as string);
    expect(Object.keys(body).sort()).toEqual(["characterId", "itemIds", "redraw"]);
    expect(body).toEqual({ itemIds: ["a", "b"], characterId: "nu", redraw: false });
  });
  it("sends only the three fields even if the caller passes more", async () => {
    const { fetchFn, client } = make(() =>
      json({ renderId: "r1", cached: false, stale: false, notShown: [] }),
    );
    await client.render({ ...INPUT, redraw: true, extra: 1 } as never, "k");
    expect(Object.keys(JSON.parse(call(fetchFn)[1].body as string)).sort()).toEqual([
      "characterId",
      "itemIds",
      "redraw",
    ]);
  });
  it("parses the result, including renderId null", async () => {
    const body = { renderId: null, cached: false, stale: false, notShown: ["q"] };
    expect(await make(() => json(body)).client.render({ ...INPUT, redraw: false }, "k")).toEqual(
      body,
    );
    const hit = { renderId: "r", cached: true, stale: true, notShown: [] };
    expect(await make(() => json(hit)).client.render({ ...INPUT, redraw: false }, "k")).toEqual(
      hit,
    );
  });
  it("rejects a bad result shape", async () => {
    const e = await failure(
      make(() => json({ renderId: "r" })).client.render({ ...INPUT, redraw: false }, "k"),
    );
    expect(e.code).toBe("internal");
  });
  it.each([
    [402, "credits_exhausted"],
    [402, "welcome_pending"],
    [503, "ai_busy"],
    [503, "ai_cap_reached"],
    [409, "not_configured"],
    [502, "provider_unavailable"],
    [500, "internal"],
  ])("maps %i %s with requestId", async (status, code) => {
    const { client } = make(() => json({ error: { code, requestId: "rq" } }, status));
    const e = await failure(client.render({ ...INPUT, redraw: false }, "k"));
    expect([e.status, e.code, e.requestId]).toEqual([status, code, "rq"]);
  });
  it("unknown code maps to internal; non-JSON error keeps the status", async () => {
    const a = await failure(
      make(() => json({ error: { code: "weird" } }, 418)).client.render(
        { ...INPUT, redraw: false },
        "k",
      ),
    );
    expect([a.status, a.code]).toEqual([418, "internal"]);
    const b = await failure(
      make(() => new Response("<html>", { status: 502 })).client.render(
        { ...INPUT, redraw: false },
        "k",
      ),
    );
    expect([b.status, b.code]).toEqual([502, "internal"]);
  });
  it("network failure maps to network; abort rethrows", async () => {
    const down = make(() => Promise.reject(new TypeError("offline")));
    const e = await failure(down.client.render({ ...INPUT, redraw: false }, "k"));
    expect([e.status, e.code]).toEqual([0, "network"]);
    const ctl = new AbortController();
    const abort = new DOMException("aborted", "AbortError");
    const { client } = make(() => {
      ctl.abort();
      return Promise.reject(abort);
    });
    await expect(client.render({ ...INPUT, redraw: false }, "k", ctl.signal)).rejects.toBe(abort);
  });
  it("401 after refresh maps to unauthorized", async () => {
    const fetchFn = vi.fn(async () => json({}, 401));
    const client = createHttpAiRender(fetchFn as unknown as typeof fetch, "/api", {
      getToken: async () => null,
    } as never);
    const e = await failure(client.render({ ...INPUT, redraw: false }, "k"));
    expect([e.status, e.code]).toEqual([401, "unauthorized"]);
  });
  it("makes one fetch call per render() call, even on failure", async () => {
    const { fetchFn, client } = make(() => json({ error: { code: "ai_busy" } }, 503));
    await failure(client.render({ ...INPUT, redraw: false }, "k"));
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe("characters", () => {
  it("parses the list in server order", async () => {
    const list = [
      { id: "nu", version: 2, ready: true },
      { id: "nam", version: null, ready: false },
    ];
    const { fetchFn, client } = make(() => json({ characters: list }));
    expect(await client.characters()).toEqual(list);
    expect(call(fetchFn)[0]).toBe("/api/characters");
  });
  it.each([
    {},
    { characters: "x" },
    { characters: [{ id: "nu", version: 1 }] },
    { characters: [{ id: 1, version: 1, ready: true }] },
    { characters: [{ id: "nu", version: "1", ready: true }] },
  ])("rejects bad shape %#", async (body) => {
    expect((await failure(make(() => json(body)).client.characters())).code).toBe("internal");
  });
});

describe("image", () => {
  const img = (type: string, status = 200) =>
    new Response(new Uint8Array([1, 2, 3]), { status, headers: { "Content-Type": type } });
  it.each(["image/webp", "image/jpeg"])("keeps %s type", async (type) => {
    const { fetchFn, client } = make(() => img(type));
    const blob = await client.image("r 1");
    expect(blob.type).toBe(type);
    expect(blob.size).toBe(3);
    expect(call(fetchFn)[0]).toBe("/api/renders/r%201");
  });
  it("rejects a non-image content type with ApiError", async () => {
    const e = await make(() => img("text/html"))
      .client.image("r")
      .catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
  });
  it("rejects 503 with ApiError", async () => {
    const e = await make(() => img("image/webp", 503))
      .client.image("r")
      .catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).status).toBe(503);
  });
  it("image network failure rejects with ApiError(0, network)", async () => {
    const e = await make(() => {
      throw new TypeError("Failed to fetch");
    })
      .client.image("r")
      .catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).not.toBeInstanceOf(AiSettingsError);
    expect((e as ApiError).status).toBe(0);
  });
  it("image 401 after refresh rejects with ApiError(401)", async () => {
    const onAuthLost = vi.fn();
    const fetchFn = vi.fn(async () => new Response("", { status: 401 }));
    const client = createHttpAiRender(fetchFn as unknown as typeof fetch, "/api", {
      getToken: async () => "tok",
      onAuthLost,
    });
    const e = await client.image("r").catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).not.toBeInstanceOf(AiSettingsError);
    expect((e as ApiError).status).toBe(401);
    expect(onAuthLost).toHaveBeenCalledTimes(1);
  });
  it("image abort rethrows the abort error", async () => {
    const ctrl = new AbortController();
    const abort = new DOMException("aborted", "AbortError");
    const { client } = make(() => {
      ctrl.abort();
      throw abort;
    });
    await expect(client.image("r", ctrl.signal)).rejects.toBe(abort);
  });
  it("image content type is case-insensitive", async () => {
    const blob = await make(() => img("Image/WEBP")).client.image("r");
    expect(blob.size).toBe(3);
  });
});
