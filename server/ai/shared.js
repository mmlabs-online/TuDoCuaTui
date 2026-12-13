// @ts-check
// The provider and model every signed-in user's text AI call uses (F-706.4, D52 "Gemini for text by default").
// Suggestions are the exception (F-712.2, D62): Claude or Gemini 3.8 Flash by TUDO_SUGGEST_PROVIDER, the other one
// as the single fallback. Changing a model is a code change: it must be in the spend price table, else 503 (unpriced).
import { defaultModelOf } from "./catalog.js";

export const SHARED_TEXT = Object.freeze({
  provider: /** @type {const} */ ("gemini"),
  model: /** @type {string} */ (defaultModelOf("gemini")),
});

/** Try-on renders (F-711.2, D59(1)): OpenAI image edits. The model must be in the spend price table. */
export const SHARED_IMAGE = Object.freeze({
  provider: /** @type {const} */ ("openai"),
  model: "gpt-image-2.6-flare",
});

/** The suggestion models (D62(3)); both must be in the spend price table. */
export const SUGGEST_MODELS = Object.freeze({
  claude: "claude-sonnet-5-5",
  gemini: "gemini-3.8-flash",
});

/**
 * The ordered provider chain each paid kind calls: the first is tried first, the next one is the single fallback
 * (D62(4)). A kind not listed here is refused before any I/O.
 * @param {"claude" | "gemini"} suggestProvider
 */
export function kindTargets(suggestProvider) {
  const other = suggestProvider === "claude" ? "gemini" : "claude";
  return Object.freeze({
    photo_fill: Object.freeze([SHARED_TEXT]),
    suggest: Object.freeze([
      Object.freeze({ provider: suggestProvider, model: SUGGEST_MODELS[suggestProvider] }),
      Object.freeze({ provider: other, model: SUGGEST_MODELS[other] }),
    ]),
    outfit_render: Object.freeze([SHARED_IMAGE]),
  });
}

/** The renderer's single target (renderLookup.js). */
export const KIND_TARGET = Object.freeze({ outfit_render: SHARED_IMAGE });
