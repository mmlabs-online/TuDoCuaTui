// @ts-check
// Model price table, token ceilings and no-charge rules (the monthly cap lives in ai_config, F-1201.1) (F-706.2, D53).
// Pure logic, no I/O.
import { vnToday } from "../validate.js";

export const PRICE_VERSION = "2026-12-08";

/**
 * Worst-case input tokens for one photo under MAX_BYTES (2 MiB, any dimensions).
 * Gemini bills 258 tokens per 768x768 tile; Claude bills ~w*h/750 after downscale.
 */
export const IMAGE_TOKENS_MAX = 10_000;

/**
 * Pessimistic token ceilings per operation kind.
 * Output: Gemini MAX_OUTPUT_TOKENS (2048) + largest maxThinkingTokens in GEMINI_PARAMS (2048, assumes Gemini 3
 * thinking is billed on top of maxOutputTokens; not verified, T-033). Claude max_tokens (default 1024; suggest 2048) is not higher.
 * Suggest input: UTF-8 bytes of the worst-case prompt + schema (30 candidates, 4-byte name/material at their limits, every colour
 * and season, all in avoid; F-712.2) + 1,000 margin + 500 Claude tool overhead, rounded up to 1,000. suggestOutfits.js refuses a larger prompt.
 * Suggest output: Gemini 2048 + 2048 thinking; Claude max_tokens 2048 (F-712.2).
 * Photo fill input: IMAGE_TOKENS_MAX + largest tag instruction bytes + tag schema JSON + 1000 margin.
 * sticker: null means priced per image only.
 */
export const KIND_CEILINGS = Object.freeze({
  photo_fill: Object.freeze({ inputTokens: 16_000, outputTokens: 4_096 }),
  suggest: Object.freeze({ inputTokens: 27_000, outputTokens: 4_096 }),
  sticker: null,
  // F-711.2: 1 reference + up to 5 garments, 2,000 tokens each (F-705 measured about 1,350 for the 1024x1536
  // reference and 208..900 for smaller images), 1,500 text (longest prompt about 1,050 bytes, rounded up with margin); output was a constant 1,132 (F-705 result.md:125-131).
  outfit_render: Object.freeze({
    imageInputTokens: 12_000,
    textInputTokens: 1_500,
    outputTokens: 1_600,
  }),
  // F-711.3: one text-only generation (fixed description, no input image); same output ceiling as a render.
  character_ref: Object.freeze({
    imageInputTokens: 0,
    textInputTokens: 1_000,
    outputTokens: 1_600,
  }),
});

/**
 * Prices in integer micro-USD per million tokens or per image.
 * Snapshot of the ticket T-033 live-page read of 2026-12-08 (the pages could not be re-read at implementation).
 * gemini-3.8-flash uses the 2027-01-01 price (D53 pessimistic). Gemini 3 may bill images by media_resolution;
 * IMAGE_TOKENS_MAX is kept as the upper bound.
 */
export const PRICES = Object.freeze({
  "gemini:gemini-3.5-flash-lite": Object.freeze({
    inMicroUsdPerMTok: 300_000,
    outMicroUsdPerMTok: 2_500_000,
  }),
  "gemini:gemini-3.8-flash": Object.freeze({
    inMicroUsdPerMTok: 1_500_000,
    outMicroUsdPerMTok: 7_500_000,
  }),
  "gemini:gemini-2.5-flash-lite": Object.freeze({
    inMicroUsdPerMTok: 100_000,
    outMicroUsdPerMTok: 400_000,
  }),
  "claude:claude-haiku-5-5": Object.freeze({
    inMicroUsdPerMTok: 100_000,
    outMicroUsdPerMTok: 500_000,
  }),
  "claude:claude-sonnet-5-5": Object.freeze({
    inMicroUsdPerMTok: 2_000_000,
    outMicroUsdPerMTok: 10_000_000,
  }),
  "claude:claude-opus-5-5": Object.freeze({
    inMicroUsdPerMTok: 4_000_000,
    outMicroUsdPerMTok: 20_000_000,
  }),
  // F-711.2: 2026-12-08 rates from F-705 result.md:125, not re-verified; Ming confirms the live price before the
  // OpenAI key is set (D59(2)(c)). Image-specific fields so no text kind can price against this row.
  "openai:gpt-image-2.6-flare": Object.freeze({
    imageInMicroUsdPerMTok: 8_000_000,
    textInMicroUsdPerMTok: 5_000_000,
    imageOutMicroUsdPerMTok: 30_000_000,
  }),
});

/**
 * Estimates cost in integer micro-USD. Returns null if unpriced.
 * @param {string} provider
 * @param {string} model
 * @param {string} kind
 * @param {Record<string, any>} [table]
 * @returns {number | null}
 */
export function estimateMicroUsd(provider, model, kind, table = PRICES) {
  const key = `${provider}:${model}`;
  if (!Object.hasOwn(table, key)) return null;
  const entry = table[key];
  if (!entry || typeof entry !== "object") return null;

  if (kind === "outfit_render" || kind === "character_ref") {
    const c = KIND_CEILINGS[kind];
    if (
      typeof entry.imageInMicroUsdPerMTok !== "number" ||
      typeof entry.textInMicroUsdPerMTok !== "number" ||
      typeof entry.imageOutMicroUsdPerMTok !== "number"
    ) {
      return null;
    }
    return (
      Math.ceil((c.imageInputTokens * entry.imageInMicroUsdPerMTok) / 1e6) +
      Math.ceil((c.textInputTokens * entry.textInMicroUsdPerMTok) / 1e6) +
      Math.ceil((c.outputTokens * entry.imageOutMicroUsdPerMTok) / 1e6)
    );
  }

  if (kind === "sticker") {
    if (typeof entry.microUsdPerImage === "number") {
      const inPart =
        typeof entry.inMicroUsdPerMTok === "number"
          ? Math.ceil((IMAGE_TOKENS_MAX * entry.inMicroUsdPerMTok) / 1e6)
          : 0;
      return Math.ceil(entry.microUsdPerImage + inPart);
    }
    return null;
  }

  if (Object.hasOwn(KIND_CEILINGS, kind)) {
    const c = KIND_CEILINGS[/** @type {keyof typeof KIND_CEILINGS} */ (kind)];
    if (!c || !("inputTokens" in c)) return null;
    if (
      typeof entry.inMicroUsdPerMTok !== "number" ||
      typeof entry.outMicroUsdPerMTok !== "number"
    ) {
      return null;
    }
    const inCost = Math.ceil((c.inputTokens * entry.inMicroUsdPerMTok) / 1e6);
    const outCost = Math.ceil((c.outputTokens * entry.outMicroUsdPerMTok) / 1e6);
    return inCost + outCost;
  }

  return null;
}

/**
 * Outcomes confirmed by provider HTTP response to have incurred zero provider charge.
 * not_sent: request aborted or not sent
 * 401/403/404/429 HTTP statuses before generation
 */
export const NO_CHARGE_OUTCOMES = Object.freeze([
  "not_sent",
  "invalid_key",
  "key_forbidden",
  "model_unavailable",
  "provider_rate_limited",
]);

/**
 * @param {unknown} outcome
 * @returns {boolean}
 */
export function isConfirmedNoCharge(outcome) {
  return typeof outcome === "string" && NO_CHARGE_OUTCOMES.includes(outcome);
}

/**
 * Period string 'YYYY-MM' in Asia/Ho_Chi_Minh (UTC+7, D53).
 * @param {number} [nowMs]
 * @returns {string}
 */
export function spendPeriod(nowMs) {
  return vnToday(nowMs ?? Date.now()).slice(0, 7);
}
