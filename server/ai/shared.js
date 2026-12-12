// @ts-check
// The provider and model every signed-in user's text AI call uses (F-706.4, D52 "Gemini for text by default").
// Changing it is a code change: the model must be in the spend price table, else calls answer 503 (unpriced).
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

/** The provider and model each paid kind calls; a kind not listed here is refused before any I/O. */
export const KIND_TARGET = Object.freeze({
  photo_fill: SHARED_TEXT,
  suggest: SHARED_TEXT,
  outfit_render: SHARED_IMAGE,
});
