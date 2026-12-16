// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { MAX_BYTES } from "../photos.js";
import {
  buildGenerateBody,
  buildRenderForm,
  checkRenderInputs,
  parseRenderResponse,
  buildRenderPrompt,
  checkOpenAiKey,
  GARMENT_MAX_BYTES,
  GARMENT_CATEGORIES,
  GARMENT_LABELS,
  MAX_GARMENTS,
  MAX_IMAGE_RESPONSE_BYTES,
  OPENAI_EDITS_URL,
  OPENAI_MODELS_URL,
  OPENAI_GENERATIONS_URL,
  openAiGenerateCall,
  openAiRenderCall,
  RENDER_PROMPT_BASE,
} from "./openai.js";
import { RENDER_MAX_BYTES } from "./renderFiles.js";
import { SUGGEST_CATEGORIES } from "./outfitSuggest.js";
import { KIND_CEILINGS } from "./spendPrices.js";

describe("checkOpenAiKey", () => {
  it("200 -> ok: true, sends Authorization Bearer header to pinned host", async () => {
    let calledUrl = "";
    let calledHeaders: Record<string, string> = {};
    const mockFetch = vi.fn(async (url: string, init?: RequestInit) => {
      calledUrl = url;
      calledHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response("{}", { status: 200 });
    });

    const res = await checkOpenAiKey({
      fetch: mockFetch as unknown as typeof globalThis.fetch,
      key: "sk-test-openai-key-0123456789",
    });

    expect(res).toEqual({ ok: true });
    expect(calledUrl).toBe(OPENAI_MODELS_URL);
    expect(calledHeaders["Authorization"]).toBe("Bearer sk-test-openai-key-0123456789");
  });

  it("401 -> invalid_key", async () => {
    const mockFetch = vi.fn(async () => new Response("{}", { status: 401 }));
    const res = await checkOpenAiKey({
      fetch: mockFetch as unknown as typeof globalThis.fetch,
      key: "sk-test-bad",
    });
    expect(res).toEqual({ ok: false, code: "invalid_key" });
  });

  it("429 -> provider_rate_limited", async () => {
    const mockFetch = vi.fn(async () => new Response("{}", { status: 429 }));
    const res = await checkOpenAiKey({
      fetch: mockFetch as unknown as typeof globalThis.fetch,
      key: "sk-test-ratelimited",
    });
    expect(res).toEqual({ ok: false, code: "provider_rate_limited" });
  });

  it("500 / 503 -> provider_unavailable", async () => {
    const mockFetch = vi.fn(async () => new Response("{}", { status: 500 }));
    const res = await checkOpenAiKey({
      fetch: mockFetch as unknown as typeof globalThis.fetch,
      key: "sk-test-error",
    });
    expect(res).toEqual({ ok: false, code: "provider_unavailable" });
  });

  it("network throw / timeout -> provider_unavailable", async () => {
    const mockFetch = vi.fn(async () => {
      throw new Error("network down");
    });
    const res = await checkOpenAiKey({
      fetch: mockFetch as unknown as typeof globalThis.fetch,
      key: "sk-test-throw",
    });
    expect(res).toEqual({ ok: false, code: "provider_unavailable" });
  });
});

// --- openAiRenderCall (F-711.2) ---

const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const u24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
/** A WebP header (VP8X) of the given size; only the header is read. */
function webp(w: number, h: number, total = 64): Uint8Array {
  const head = [
    ..."RIFF".split("").map((c) => c.charCodeAt(0)),
    ...le32(total - 8),
    ..."WEBPVP8X".split("").map((c) => c.charCodeAt(0)),
    ...le32(10),
    0,
    0,
    0,
    0,
    ...u24(w - 1),
    ...u24(h - 1),
  ];
  const out = new Uint8Array(Math.max(total, head.length));
  out.set(head);
  return out;
}
const jpeg = (size = 100) => {
  const b = new Uint8Array(size);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return b;
};
const B64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
const GOOD = webp(1024, 1536);
const okBody = (b64: unknown = B64(GOOD)) => JSON.stringify({ data: [{ b64_json: b64 }] });
const input = (n = 2) => ({
  reference: { bytes: webp(1024, 1536), mimeType: "image/webp" },
  garments: Array.from({ length: n }, (_, i) => ({
    bytes: jpeg(),
    category: (["top", "bottom", "shoes", "outer", "dress"] as const)[i % 5] as string,
  })),
});
const KEY = "sk-test-render-key-0123456789";
function run(
  respond: (url: string, init: RequestInit) => Promise<Response> | Response,
  over: Record<string, unknown> = {},
) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => respond(url, init!));
  const p = openAiRenderCall({
    fetch: fetchMock as unknown as typeof globalThis.fetch,
    key: KEY,
    model: "gpt-image-2.6-flare",
    ...input(),
    ...over,
  } as never);
  return { fetchMock, p };
}

describe("render prompt (BUG-019)", () => {
  it("names each garment by its category", () => {
    const lines = buildRenderPrompt(["top", "bottom", "shoes"]).split("\n");
    expect(lines[2]).toBe(
      "Image 2 shows a top (shirt, blouse, T-shirt or similar): draw only the top from it.",
    );
    expect(lines[3]).toBe(
      "Image 3 shows a bottom (skirt, trousers or shorts): draw only the bottom from it.",
    );
    expect(lines[4]).toBe("Image 4 shows a pair of shoes: draw only the shoes from it.");
    expect(lines[2]).not.toBe(lines[3]);
    expect(lines.join("\n")).not.toContain("main clothing piece");
  });
});

describe("openAiRenderCall request", () => {
  it("POSTs to the pinned URL with redirect 'error' and only the Bearer header", async () => {
    const { fetchMock, p } = run(() => new Response(okBody()));
    expect(await p).toMatchObject({ ok: true, mimeType: "image/webp" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(OPENAI_EDITS_URL);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("error");
    expect(init.headers).toEqual({ Authorization: `Bearer ${KEY}` });
    const form = init.body as FormData;
    for (const banned of ["user", "stream", "input_fidelity", "response_format"]) {
      expect(form.has(banned), banned).toBe(false);
    }
  });

  it("multipart: fields in order model, prompt, image[] (reference first, then garments), size, quality, n, output_format, output_compression", async () => {
    const { fetchMock, p } = run(() => new Response(okBody()), input(3) as never);
    await p;
    const form = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect([...form.keys()]).toEqual([
      "model",
      "prompt",
      "image[]",
      "image[]",
      "image[]",
      "image[]",
      "size",
      "quality",
      "n",
      "output_format",
      "output_compression",
    ]);
    expect(form.get("model")).toBe("gpt-image-2.6-flare");
    expect(form.get("size")).toBe("1024x1536");
    expect(form.get("quality")).toBe("medium");
    expect(form.get("n")).toBe("1");
    expect(form.get("output_format")).toBe("webp");
    expect(form.get("output_compression")).toBe("75");
    const images = form.getAll("image[]") as File[];
    expect(images.map((f) => [f.name, f.type])).toEqual([
      ["reference.webp", "image/webp"],
      ["garment-1.jpg", "image/jpeg"],
      ["garment-2.jpg", "image/jpeg"],
      ["garment-3.jpg", "image/jpeg"],
    ]);
    expect(form.get("prompt")).toBe(buildRenderPrompt(["top", "bottom", "shoes"]));
  });

  it("multipart with 5 garments: 6 image[] named reference, garment-1..5", async () => {
    const { fetchMock, p } = run(() => new Response(okBody()), input(5) as never);
    await p;
    const form = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect((form.getAll("image[]") as File[]).map((f) => f.name)).toEqual([
      "reference.webp",
      "garment-1.jpg",
      "garment-2.jpg",
      "garment-3.jpg",
      "garment-4.jpg",
      "garment-5.jpg",
    ]);
  });

  it("every possible prompt is built only from module constants and tells the model to ignore the person", () => {
    expect(Object.keys(GARMENT_LABELS).sort()).toEqual([...GARMENT_CATEGORIES].sort());
    expect(RENDER_PROMPT_BASE).toMatch(/ignore any person/);
    let count = 0;
    const walk = (cats: (typeof GARMENT_CATEGORIES)[number][]) => {
      if (cats.length >= 1) {
        count++;
        const lines = buildRenderPrompt(cats).split("\n");
        expect(lines[0]).toBe(RENDER_PROMPT_BASE);
        expect(lines[1]).toBe("Image 1 is the character reference.");
        cats.forEach((c, i) => {
          const L = GARMENT_LABELS[c];
          expect(lines[2 + i]).toBe(
            `Image ${i + 2} shows ${L.shows}: draw only the ${L.piece} from it.`,
          );
        });
        expect(lines).toHaveLength(2 + cats.length);
      }
      if (cats.length < MAX_GARMENTS) for (const c of GARMENT_CATEGORIES) walk([...cats, c]);
    };
    walk([]);
    expect(count).toBe(8 + 64 + 512 + 4096 + 32768);
  });

  it("base prompt: take only the named piece, ignore everything else, add nothing", () => {
    expect(RENDER_PROMPT_BASE).toBe(
      "Draw the character in image 1 wearing the pieces shown in the other images, as one full-body picture " +
        "on a plain light background, in the same illustrated style as image 1. Keep the character's face, hair, " +
        "body shape and pose from image 1. Each of the other images names one piece: take only that piece from it, and " +
        "ignore any person, face, other clothing, other bag or accessory, background and text in that photo. Do not add any " +
        "garment, bag or accessory that is not in the images. Show every named piece.",
    );
    for (const re of [/ignore any person/, /other clothing/, /bag/, /accessory/]) {
      expect(RENDER_PROMPT_BASE).toMatch(re);
    }
    expect(RENDER_PROMPT_BASE).toContain(
      "Do not add any garment, bag or accessory that is not in the images",
    );
  });

  it("GARMENT_CATEGORIES are exactly the outfit categories", () => {
    expect([...GARMENT_CATEGORIES].sort()).toEqual([...SUGGEST_CATEGORIES].sort());
  });

  it("T-040: the accessory image is labelled by category", () => {
    const lines = buildRenderPrompt(["top", "bottom", "outer", "shoes", "accessory"]).split("\n");
    expect(lines[6]).toBe(
      "Image 6 shows an accessory such as a bag, scarf, hat or jewellery: draw only the accessory from it.",
    );
  });

  it("the longest possible prompt fits the outfit_render text ceiling", () => {
    let max = 0;
    const walk = (cats: (typeof GARMENT_CATEGORIES)[number][]) => {
      if (cats.length >= 1) max = Math.max(max, Buffer.byteLength(buildRenderPrompt(cats), "utf8"));
      if (cats.length < MAX_GARMENTS) for (const c of GARMENT_CATEGORIES) walk([...cats, c]);
    };
    walk([]);
    console.info(`longest render prompt: ${max} bytes`);
    expect(max).toBeLessThanOrEqual(KIND_CEILINGS.outfit_render.textInputTokens);
  });

  it("extra garment fields never reach the prompt; unknown categories are refused", async () => {
    const { fetchMock, p } = run(() => new Response(okBody()), {
      garments: [{ bytes: jpeg(), category: "bottom", name: "váy chữ A nâu" }],
    });
    await p;
    const form = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    const prompt = form.get("prompt") as string;
    expect(prompt).toBe(buildRenderPrompt(["bottom"]));
    expect(prompt).not.toMatch(/váy|nâu/);
    const acc = run(() => new Response(okBody()), {
      garments: [{ bytes: jpeg(), category: "accessory", name: "Túi tote sọc xám" }],
    });
    await acc.p;
    const accForm = (acc.fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
      .body as FormData;
    expect(accForm.get("prompt")).toBe(buildRenderPrompt(["accessory"]));
    expect(accForm.get("prompt")).not.toMatch(/Túi|tote|sọc/);
    for (const g of [{ category: "hat" }, { category: undefined }, { slot: "main" }]) {
      const r = run(() => new Response(okBody()), { garments: [{ bytes: jpeg(), ...g }] });
      expect(await r.p).toEqual({ ok: false, code: "bad_request" });
      expect(r.fetchMock).not.toHaveBeenCalled();
    }
  });

  it("the outgoing image size is capped: RENDER_MAX_BYTES + MAX_GARMENTS x GARMENT_MAX_BYTES; GARMENT_MAX_BYTES equals photos.js MAX_BYTES", () => {
    expect(GARMENT_MAX_BYTES).toBe(MAX_BYTES);
    expect(RENDER_MAX_BYTES + MAX_GARMENTS * GARMENT_MAX_BYTES).toBe(400 * 1024 + 10 * 1024 * 1024);
  });

  it("input checks -> bad_request with zero fetches", async () => {
    const big = jpeg(GARMENT_MAX_BYTES + 1);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new Array(30).fill(0)]);
    const cases: Record<string, Record<string, unknown>> = {
      "0 garments": { garments: [] },
      "6 garments": input(6),
      "non-JPEG garment": { garments: [{ bytes: png, category: "top" }] },
      "oversize garment": { garments: [{ bytes: big, category: "top" }] },
      "empty garment": { garments: [{ bytes: new Uint8Array(), category: "top" }] },
      "unknown category": { garments: [{ bytes: jpeg(), category: "hat" }] },
      "reference PNG": { reference: { bytes: png, mimeType: "image/webp" } },
      "reference wrong mime": { reference: { bytes: GOOD, mimeType: "image/png" } },
      "reference too large": {
        reference: { bytes: webp(1024, 1536, RENDER_MAX_BYTES + 1), mimeType: "image/webp" },
      },
      "reference missing": { reference: undefined },
      "empty model": { model: "" },
    };
    for (const [name, over] of Object.entries(cases)) {
      const { fetchMock, p } = run(() => new Response(okBody()), over);
      expect(await p, name).toEqual({ ok: false, code: "bad_request" });
      expect(fetchMock, name).not.toHaveBeenCalled();
    }
  });

  it("accepts a JPEG reference", async () => {
    const { fetchMock, p } = run(() => new Response(okBody()), {
      reference: { bytes: jpeg(), mimeType: "image/jpeg" },
    });
    await p;
    const form = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect((form.getAll("image[]")[0] as File).name).toBe("reference.jpg");
  });
});

describe("openAiRenderCall response", () => {
  it("200 with a valid 1024x1536 WebP -> ok, bytes equal the decoded fixture", async () => {
    const out = await run(() => new Response(okBody())).p;
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(Buffer.compare(out.bytes, Buffer.from(GOOD))).toBe(0);
      expect(out.mimeType).toBe("image/webp");
    }
  });

  it("MAX_IMAGE_RESPONSE_BYTES holds the base64 of RENDER_MAX_BYTES plus an envelope and is at most 1 MiB", () => {
    expect(MAX_IMAGE_RESPONSE_BYTES).toBeGreaterThanOrEqual(
      Math.ceil(RENDER_MAX_BYTES / 3) * 4 + 1024,
    );
    expect(MAX_IMAGE_RESPONSE_BYTES).toBeLessThanOrEqual(1024 * 1024);
  });

  it("invalid 200 bodies -> provider_bad_response", async () => {
    const png = new Uint8Array([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      ...new Array(40).fill(0),
    ]);
    const tooBig = webp(1024, 1536, RENDER_MAX_BYTES + 3);
    const bodies: Record<string, string> = {
      "over the response cap": "x".repeat(MAX_IMAGE_RESPONSE_BYTES + 1),
      "non-JSON": "not json",
      "data empty": JSON.stringify({ data: [] }),
      "data two": JSON.stringify({ data: [{ b64_json: B64(GOOD) }, { b64_json: B64(GOOD) }] }),
      "data not an array": JSON.stringify({ data: { b64_json: B64(GOOD) } }),
      "missing b64_json": JSON.stringify({ data: [{ url: "https://x" }] }),
      "b64_json not a string": okBody(123),
      "base64 junk": okBody("!!!!" + B64(GOOD).slice(4)),
      "base64 length % 4": okBody(B64(GOOD).replace(/=+$/, "") + "A"),
      "decoded over RENDER_MAX_BYTES": okBody(B64(tooBig)),
      PNG: okBody(B64(png)),
      "JPEG when WebP was asked": okBody(B64(jpeg())),
      "1024x1024": okBody(B64(webp(1024, 1024))),
      "unreadable header": okBody(B64(new Uint8Array([...GOOD.slice(0, 20), 1, 2]))),
    };
    for (const [name, body] of Object.entries(bodies)) {
      const out = await run(() => new Response(body)).p;
      expect(out, name).toEqual({ ok: false, code: "provider_bad_response" });
    }
  });

  it("error status -> mapOpenAiError (429 insufficient_quota is key_forbidden), message never read", async () => {
    const table: [number, unknown, string][] = [
      [401, {}, "invalid_key"],
      [403, {}, "key_forbidden"],
      [404, {}, "model_unavailable"],
      [429, {}, "provider_rate_limited"],
      [429, { error: { code: "insufficient_quota", message: "SECRET" } }, "key_forbidden"],
      [400, { error: { code: "moderation_blocked" } }, "provider_unavailable"],
      [500, {}, "provider_unavailable"],
    ];
    for (const [status, body, code] of table) {
      const out = await run(() => new Response(JSON.stringify(body), { status })).p;
      expect(out, `${status}`).toEqual({ ok: false, code });
    }
  });
});

describe("openAiRenderCall makes exactly one fetch", () => {
  it("on 200, 400, 401, 429, 500, a network throw, a timeout and an oversize body", async () => {
    const cases: [string, () => Response | Promise<Response>, Record<string, unknown>?][] = [
      ["200", () => new Response(okBody())],
      ["400", () => new Response("{}", { status: 400 })],
      ["401", () => new Response("{}", { status: 401 })],
      ["429", () => new Response("{}", { status: 429 })],
      ["500", () => new Response("{}", { status: 500 })],
      [
        "throw",
        () => {
          throw new Error("network down");
        },
      ],
      ["oversize", () => new Response("x".repeat(MAX_IMAGE_RESPONSE_BYTES + 1))],
    ];
    for (const [name, respond, over] of cases) {
      const { fetchMock, p } = run(respond, over);
      await p;
      expect(fetchMock, name).toHaveBeenCalledTimes(1);
    }
    const t = run(
      (_u, init) =>
        new Promise<Response>((_res, rej) =>
          init.signal!.addEventListener("abort", () => rej(init.signal!.reason)),
        ),
      { timeoutMs: 10 },
    );
    expect(await t.p).toEqual({ ok: false, code: "provider_unavailable" });
    expect(t.fetchMock).toHaveBeenCalledTimes(1);
  });

  it("an aborted caller signal -> provider_unavailable", async () => {
    const ctl = new AbortController();
    const t = run(
      (_u, init) =>
        new Promise<Response>((_res, rej) =>
          init.signal!.addEventListener("abort", () => rej(init.signal!.reason)),
        ),
      { signal: ctl.signal },
    );
    ctl.abort();
    expect(await t.p).toEqual({ ok: false, code: "provider_unavailable" });
  });

  it("static: openai.js imports no drive, renders, store or db module and has no loop", () => {
    const src = readFileSync(path.join(import.meta.dirname, "openai.js"), "utf8");
    const imports = [...src.matchAll(/^import .* from "(.*)";$/gm)].map((m) => m[1]);
    expect(imports.sort()).toEqual(
      ["./imageHeader.js", "./providerErrors.js", "./readCapped.js", "./renderFiles.js"].sort(),
    );
    // The only loop is the garment input check; the one fetch of the edits URL is not inside a loop.
    expect(src).not.toMatch(/\bwhile\s*\(/);
    expect(src.match(/\bfor\s*\(/g)).toHaveLength(1);
    expect(src.match(/await fetch\(OPENAI_EDITS_URL/g)).toHaveLength(1);
    expect(src.match(/await fetch\(OPENAI_GENERATIONS_URL/g)).toHaveLength(1);
    expect(src).not.toMatch(/console\./);
  });
});

describe("openAiGenerateCall (F-711.3)", () => {
  const PROMPT = "A fixed character description.";
  const gen = (
    respond: (url: string, init: RequestInit) => Promise<Response> | Response,
    over: Record<string, unknown> = {},
  ) => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => respond(url, init!));
    const p = openAiGenerateCall({
      fetch: fetchMock as unknown as typeof globalThis.fetch,
      key: KEY,
      model: "gpt-image-2.6-flare",
      prompt: PROMPT,
      ...over,
    } as never);
    return { fetchMock, p };
  };

  it("buildGenerateBody: exact key set, no image or mask field; empty or non-string model/prompt or prompt > 4000 chars -> null", () => {
    expect(buildGenerateBody({ model: "m", prompt: "p" })).toEqual({
      model: "m",
      prompt: "p",
      size: "1024x1536",
      quality: "medium",
      n: 1,
      output_format: "webp",
      output_compression: 75,
    });
    const keys = Object.keys(buildGenerateBody({ model: "m", prompt: "p" })!);
    expect(keys.filter((k) => /image|mask/.test(k))).toEqual([]);
    for (const bad of [
      { model: "", prompt: "p" },
      { model: "m", prompt: "" },
      { model: 1, prompt: "p" },
      { model: "m", prompt: 2 },
      { model: "m", prompt: "x".repeat(4001) },
    ]) {
      expect(buildGenerateBody(bad as never)).toBeNull();
    }
    expect(buildGenerateBody({ model: "m", prompt: "x".repeat(4000) })).not.toBeNull();
  });

  it("one JSON POST to the generations URL, Bearer only in Authorization, redirect 'error'; valid WebP -> ok", async () => {
    const { fetchMock, p } = gen(() => new Response(okBody()));
    expect(await p).toMatchObject({ ok: true, mimeType: "image/webp" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(OPENAI_GENERATIONS_URL);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("error");
    expect(init.headers).toEqual({
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json",
    });
    expect(typeof init.body).toBe("string");
    expect(String(init.body)).not.toContain(KEY);
    expect(JSON.parse(String(init.body)).prompt).toBe(PROMPT);
  });

  it("PNG, wrong size or oversize -> provider_bad_response", async () => {
    const png = new Uint8Array([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      ...new Array(40).fill(0),
    ]);
    for (const b of [png, webp(1024, 1024), webp(1024, 1536, RENDER_MAX_BYTES + 3)]) {
      expect(await gen(() => new Response(okBody(B64(b)))).p).toEqual({
        ok: false,
        code: "provider_bad_response",
      });
    }
  });

  it("error statuses map like edits; fetch throws -> provider_unavailable; bad input -> bad_request with zero fetch", async () => {
    const table: [number, string][] = [
      [401, "invalid_key"],
      [403, "key_forbidden"],
      [404, "model_unavailable"],
      [429, "provider_rate_limited"],
      [500, "provider_unavailable"],
    ];
    for (const [status, code] of table) {
      expect(await gen(() => new Response("{}", { status })).p, String(status)).toEqual({
        ok: false,
        code,
      });
    }
    expect(
      await gen(() => {
        throw new Error("boom");
      }).p,
    ).toEqual({ ok: false, code: "provider_unavailable" });
    const bad = gen(() => new Response(okBody()), { prompt: "" });
    expect(await bad.p).toEqual({ ok: false, code: "bad_request" });
    expect(bad.fetchMock).not.toHaveBeenCalled();
  });
});

describe("checkRenderInputs and usage (F-711.4)", () => {
  it("checkRenderInputs: same accept/reject table as buildRenderForm; buildRenderForm is null exactly when it fails", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new Array(30).fill(0)]);
    const cases: Record<string, [Record<string, unknown>, boolean]> = {
      "2 garments": [input(2), true],
      "5 garments": [input(5), true],
      "JPEG reference": [{ reference: { bytes: jpeg(), mimeType: "image/jpeg" } }, true],
      "0 garments": [{ garments: [] }, false],
      "6 garments": [input(6), false],
      "non-JPEG garment": [{ garments: [{ bytes: png, category: "top" }] }, false],
      "oversize garment": [
        { garments: [{ bytes: jpeg(GARMENT_MAX_BYTES + 1), category: "top" }] },
        false,
      ],
      "empty garment": [{ garments: [{ bytes: new Uint8Array(), category: "top" }] }, false],
      "unknown category": [{ garments: [{ bytes: jpeg(), category: "hat" }] }, false],
      "reference wrong mime": [{ reference: { bytes: GOOD, mimeType: "image/png" } }, false],
      "reference missing": [{ reference: undefined }, false],
    };
    for (const [name, [over, accepted]] of Object.entries(cases)) {
      const p = { ...input(), ...over } as never;
      expect(checkRenderInputs(p) !== null, name).toBe(accepted);
      expect(buildRenderForm(p) !== null, name).toBe(accepted);
    }
    expect(checkRenderInputs(input() as never)).toEqual({ refExt: "webp" });
  });

  it("buildRenderForm with 5 x 2 MiB garments + 400 KiB reference: serialised size stays within the cap", async () => {
    const form = buildRenderForm({
      reference: { bytes: webp(1024, 1536, RENDER_MAX_BYTES), mimeType: "image/webp" },
      garments: Array.from({ length: MAX_GARMENTS }, () => ({
        bytes: jpeg(GARMENT_MAX_BYTES),
        category: "top",
      })),
    })!;
    const size = (await new Response(form).arrayBuffer()).byteLength;
    expect(size).toBeLessThanOrEqual(
      MAX_GARMENTS * GARMENT_MAX_BYTES + RENDER_MAX_BYTES + 64 * 1024,
    );
    expect(size).toBeGreaterThan(MAX_GARMENTS * GARMENT_MAX_BYTES);
  });

  it("parseRenderResponse: usage counts become integers; anything else gives usage null and the image is still accepted", () => {
    const withUsage = (usage: unknown) => ({ data: [{ b64_json: B64(GOOD) }], usage });
    const good = parseRenderResponse(
      withUsage({
        input_tokens: 5000,
        output_tokens: 1500,
        input_tokens_details: { image_tokens: 4200, text_tokens: 800 },
      }),
    );
    expect(good).toMatchObject({
      ok: true,
      usage: { inputTokens: 5000, outputTokens: 1500, imageTokens: 4200 },
    });
    const bad: Record<string, unknown> = {
      missing: undefined,
      negative: { input_tokens: -1, output_tokens: 1, input_tokens_details: { image_tokens: 1 } },
      float: { input_tokens: 1.5, output_tokens: 1, input_tokens_details: { image_tokens: 1 } },
      string: { input_tokens: "5", output_tokens: 1, input_tokens_details: { image_tokens: 1 } },
      "no image tokens": { input_tokens: 5, output_tokens: 1 },
    };
    for (const [name, usage] of Object.entries(bad)) {
      expect(parseRenderResponse(withUsage(usage)), name).toMatchObject({ ok: true, usage: null });
    }
  });
});
