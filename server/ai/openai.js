// @ts-check
// OpenAI key check: GET /v1/models (no tokens spent), the try-on render call: POST /v1/images/edits (F-711.2), and
// the text-only character call: POST /v1/images/generations (F-711.3).
// Pure adapters: no store, KEK, user, Drive, DB or logging. The key goes only into the Authorization header
// of a request to the pinned host. Only the status is read.

import { imageDimensions } from "./imageHeader.js";
import { readCapped } from "./readCapped.js";
import { mapOpenAiError, openAiErrorCodeOf } from "./providerErrors.js";
import { checkRenderBytes, RENDER_MAX_BYTES, RenderFileError } from "./renderFiles.js";

export const OPENAI_MODELS_URL = "https://api.openai.com/v1/models";

/**
 * Checks an OpenAI API key without spending tokens.
 * @param {{ fetch: typeof globalThis.fetch, key: string, timeoutMs?: number }} p
 * @returns {Promise<{ ok: true } | { ok: false, code: "invalid_key" | "provider_rate_limited" | "provider_unavailable" }>}
 */
export async function checkOpenAiKey({ fetch, key, timeoutMs = 10_000 }) {
  /** @type {Response | undefined} */
  let res;
  try {
    res = await fetch(OPENAI_MODELS_URL, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) return { ok: true };
    if (res.status === 401) return { ok: false, code: "invalid_key" };
    if (res.status === 429) return { ok: false, code: "provider_rate_limited" };
    return { ok: false, code: "provider_unavailable" };
  } catch {
    return { ok: false, code: "provider_unavailable" };
  } finally {
    await res?.body?.cancel().catch(() => {});
  }
}

export const OPENAI_EDITS_URL = "https://api.openai.com/v1/images/edits";
export const OPENAI_EDITS_TIMEOUT_MS = 120_000;
/** Part of the render cache key (D59(4)): bump it whenever the prompt or the output settings change. 2: BUG-019 per-category labels. 3: T-040 accessories. */
export const RENDER_STYLE_VERSION = 3;
/** Output requested from the provider; the format is unverified until Ming reads the live docs (F-711.2 A1, A8). */
export const RENDER_OUTPUT = Object.freeze({
  format: "webp",
  mimeType: "image/webp",
  compression: 75,
});
export const RENDER_SIZE = Object.freeze({ width: 1024, height: 1536 });
/** Equal to photos.js MAX_BYTES (a test asserts it); the stored garment photo is sent as it is (D59(8)). */
export const GARMENT_MAX_BYTES = 2 * 1024 * 1024;
export const MAX_GARMENTS = 5;
/** Base64 of RENDER_MAX_BYTES plus the JSON envelope, with headroom. */
export const MAX_IMAGE_RESPONSE_BYTES = 640 * 1024;
const MAX_ERROR_BYTES = 8 * 1024;

export const GARMENT_CATEGORIES = Object.freeze(
  /** @type {const} */ (["top", "bottom", "dress", "set", "ao_dai", "outer", "shoes", "accessory"]),
);
/** @typedef {(typeof GARMENT_CATEGORIES)[number]} GarmentCategory */
/** @type {Readonly<Record<GarmentCategory, Readonly<{ shows: string, piece: string }>>>} */
export const GARMENT_LABELS = Object.freeze({
  top: Object.freeze({ shows: "a top (shirt, blouse, T-shirt or similar)", piece: "top" }),
  bottom: Object.freeze({ shows: "a bottom (skirt, trousers or shorts)", piece: "bottom" }),
  dress: Object.freeze({ shows: "a dress", piece: "dress" }),
  set: Object.freeze({
    shows: "a matching set (top and bottom made as one set)",
    piece: "set",
  }),
  ao_dai: Object.freeze({
    shows: "an ao dai (Vietnamese long tunic with its trousers)",
    piece: "ao dai",
  }),
  outer: Object.freeze({ shows: "an outer layer (jacket, coat or similar)", piece: "outer layer" }),
  shoes: Object.freeze({ shows: "a pair of shoes", piece: "shoes" }),
  accessory: Object.freeze({
    shows: "an accessory such as a bag, scarf, hat or jewellery",
    piece: "accessory",
  }),
});

export const RENDER_PROMPT_BASE =
  "Draw the character in image 1 wearing the pieces shown in the other images, as one full-body picture " +
  "on a plain light background, in the same illustrated style as image 1. Keep the character's face, hair, " +
  "body shape and pose from image 1. Each of the other images names one piece: take only that piece from it, and " +
  "ignore any person, face, other clothing, other bag or accessory, background and text in that photo. Do not add any " +
  "garment, bag or accessory that is not in the images. Show every named piece.";

/** @param {readonly GarmentCategory[]} categories */
export function buildRenderPrompt(categories) {
  const lines = ["Image 1 is the character reference."];
  categories.forEach((c, i) =>
    lines.push(
      `Image ${i + 2} shows ${GARMENT_LABELS[c].shows}: draw only the ${GARMENT_LABELS[c].piece} from it.`,
    ),
  );
  return `${RENDER_PROMPT_BASE}\n${lines.join("\n")}`;
}

/** @param {Uint8Array} b */
const isJpeg = (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/**
 * The input check of buildRenderForm, usable before any provider call (F-711.4): 1..5 garments, an allowed reference
 * and JPEG garments of at most GARMENT_MAX_BYTES with a known category.
 * @param {{ reference: { bytes: Uint8Array, mimeType: string }, garments: { bytes: Uint8Array, category: string }[] }} p
 * @returns {{ refExt: "webp" | "jpg" } | null} null when an input is not allowed
 */
export function checkRenderInputs({ reference, garments }) {
  if (!Array.isArray(garments) || garments.length < 1 || garments.length > MAX_GARMENTS)
    return null;
  /** @type {"webp" | "jpg"} */
  let refExt;
  try {
    refExt = checkRenderBytes(reference?.bytes, reference?.mimeType);
  } catch (err) {
    if (err instanceof RenderFileError) return null;
    throw err;
  }
  for (const g of garments) {
    if (
      !(g?.bytes instanceof Uint8Array) ||
      g.bytes.byteLength === 0 ||
      g.bytes.byteLength > GARMENT_MAX_BYTES ||
      !isJpeg(g.bytes) ||
      !GARMENT_CATEGORIES.includes(/** @type {any} */ (g.category))
    ) {
      return null;
    }
  }
  return { refExt };
}

/**
 * @param {{ reference: { bytes: Uint8Array, mimeType: string }, garments: { bytes: Uint8Array, category: string }[] }} p
 * @returns {FormData | null} null when an input is not allowed
 */
export function buildRenderForm({ reference, garments }) {
  const checked = checkRenderInputs({ reference, garments });
  if (!checked) return null;
  const { refExt } = checked;
  const form = new FormData();
  form.append("model", "");
  form.append("prompt", buildRenderPrompt(garments.map((g) => /** @type {any} */ (g.category))));
  form.append(
    "image[]",
    new Blob([/** @type {any} */ (reference.bytes)], { type: reference.mimeType }),
    `reference.${refExt}`,
  );
  garments.forEach((g, i) =>
    form.append(
      "image[]",
      new Blob([/** @type {any} */ (g.bytes)], { type: "image/jpeg" }),
      `garment-${i + 1}.jpg`,
    ),
  );
  form.append("size", `${RENDER_SIZE.width}x${RENDER_SIZE.height}`);
  form.append("quality", "medium");
  form.append("n", "1");
  form.append("output_format", RENDER_OUTPUT.format);
  form.append("output_compression", String(RENDER_OUTPUT.compression));
  return form;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_B64_CHARS = Math.ceil(RENDER_MAX_BYTES / 3) * 4;

/** @typedef {{ inputTokens: number, outputTokens: number, imageTokens: number }} RenderUsage */

/** @param {unknown} v */
const isCount = (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/**
 * The token counts of a response, or null unless all three are non-negative integers. Nothing else is read.
 * @param {unknown} u @returns {RenderUsage | null}
 */
function parseUsage(u) {
  const x = /** @type {any} */ (u);
  const out = x?.output_tokens;
  const inp = x?.input_tokens;
  const img = x?.input_tokens_details?.image_tokens;
  return isCount(inp) && isCount(out) && isCount(img)
    ? { inputTokens: inp, outputTokens: out, imageTokens: img }
    : null;
}

/**
 * @param {unknown} body parsed JSON of a 200 response
 * @returns {{ ok: true, bytes: Buffer, mimeType: string, usage: RenderUsage | null } | { ok: false, code: "provider_bad_response" }}
 */
export function parseRenderResponse(body) {
  const bad = /** @type {const} */ ({ ok: false, code: "provider_bad_response" });
  const data = /** @type {any} */ (body)?.data;
  if (!Array.isArray(data) || data.length !== 1) return bad;
  const b64 = data[0]?.b64_json;
  if (typeof b64 !== "string" || b64.length > MAX_B64_CHARS) return bad;
  if (b64.length % 4 !== 0 || !BASE64.test(b64)) return bad;
  const bytes = Buffer.from(b64, "base64");
  try {
    checkRenderBytes(bytes, RENDER_OUTPUT.mimeType);
  } catch (err) {
    if (err instanceof RenderFileError) return bad;
    throw err;
  }
  const dim = imageDimensions(bytes);
  if (!dim || dim.width !== RENDER_SIZE.width || dim.height !== RENDER_SIZE.height) return bad;
  return {
    ok: true,
    bytes,
    mimeType: RENDER_OUTPUT.mimeType,
    usage: parseUsage(/** @type {any} */ (body)?.usage),
  };
}

/**
 * One images/edits call: the character reference plus 1..5 garment photos and the fixed prompt. Exactly one fetch,
 * no retry. Nothing is stored or logged; the caller stores the bytes. The key goes only into the Authorization header.
 * @param {{
 *   fetch: typeof globalThis.fetch, key: string, model: string,
 *   reference: { bytes: Uint8Array, mimeType: string },
 *   garments: { bytes: Uint8Array, category: string }[],
 *   signal?: AbortSignal, timeoutMs?: number,
 * }} p
 * @returns {Promise<
 *   { ok: true, bytes: Buffer, mimeType: string, usage: RenderUsage | null } |
 *   { ok: false, code: "bad_request" | "invalid_key" | "key_forbidden" | "model_unavailable" | "provider_rate_limited" | "provider_unavailable" | "provider_bad_response" }
 * >}
 */
export async function openAiRenderCall({
  fetch,
  key,
  model,
  reference,
  garments,
  signal,
  timeoutMs = OPENAI_EDITS_TIMEOUT_MS,
}) {
  const form = buildRenderForm({ reference, garments });
  if (!form || typeof model !== "string" || model === "") return { ok: false, code: "bad_request" };
  form.set("model", model);
  /** @type {Response | undefined} */
  let res;
  try {
    res = await fetch(OPENAI_EDITS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      redirect: "error",
      signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]),
    });
    if (!res.ok) {
      return {
        ok: false,
        code: mapOpenAiError(res.status, openAiErrorCodeOf(await readCapped(res, MAX_ERROR_BYTES))),
      };
    }
    return parseRenderResponse(await readCapped(res, MAX_IMAGE_RESPONSE_BYTES));
  } catch {
    return { ok: false, code: "provider_unavailable" };
  } finally {
    await res?.body?.cancel().catch(() => {});
  }
}

export const OPENAI_GENERATIONS_URL = "https://api.openai.com/v1/images/generations";
const MAX_GENERATE_PROMPT_CHARS = 4000;

/**
 * JSON body of a text-only image generation (F-711.3): no image or mask field exists, so no photo can be sent.
 * The parameters are unverified until Ming reads the live docs (F-711.3 A2).
 * @param {{ model: string, prompt: string }} p
 * @returns {Record<string, unknown> | null} null when an input is not allowed
 */
export function buildGenerateBody({ model, prompt }) {
  if (
    typeof model !== "string" ||
    model === "" ||
    typeof prompt !== "string" ||
    prompt === "" ||
    prompt.length > MAX_GENERATE_PROMPT_CHARS
  ) {
    return null;
  }
  return {
    model,
    prompt,
    size: `${RENDER_SIZE.width}x${RENDER_SIZE.height}`,
    quality: "medium",
    n: 1,
    output_format: RENDER_OUTPUT.format,
    output_compression: RENDER_OUTPUT.compression,
  };
}

/**
 * One images/generations call from a fixed text prompt. Exactly one fetch, no retry. Nothing is stored or logged.
 * @param {{
 *   fetch: typeof globalThis.fetch, key: string, model: string, prompt: string,
 *   signal?: AbortSignal, timeoutMs?: number,
 * }} p
 * @returns {Promise<
 *   { ok: true, bytes: Buffer, mimeType: string } |
 *   { ok: false, code: "bad_request" | "invalid_key" | "key_forbidden" | "model_unavailable" | "provider_rate_limited" | "provider_unavailable" | "provider_bad_response" }
 * >}
 */
export async function openAiGenerateCall({
  fetch,
  key,
  model,
  prompt,
  signal,
  timeoutMs = OPENAI_EDITS_TIMEOUT_MS,
}) {
  const body = buildGenerateBody({ model, prompt });
  if (!body) return { ok: false, code: "bad_request" };
  /** @type {Response | undefined} */
  let res;
  try {
    res = await fetch(OPENAI_GENERATIONS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]),
    });
    if (!res.ok) {
      return {
        ok: false,
        code: mapOpenAiError(res.status, openAiErrorCodeOf(await readCapped(res, MAX_ERROR_BYTES))),
      };
    }
    return parseRenderResponse(await readCapped(res, MAX_IMAGE_RESPONSE_BYTES));
  } catch {
    return { ok: false, code: "provider_unavailable" };
  } finally {
    await res?.body?.cancel().catch(() => {});
  }
}
