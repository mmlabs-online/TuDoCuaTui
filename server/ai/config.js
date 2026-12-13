// @ts-check
// AI_KEK: base64 of exactly 32 bytes. Unset or empty = AI off; malformed = AiConfigError (the server exits 2).
// TUDO_SUGGEST_PROVIDER (F-712.2, D62(3)): `claude` (default) or `gemini`, exact lowercase; anything else, empty
// included, is an AiConfigError even when AI is off.

export class AiConfigError extends Error {}

/**
 * Messages name the variable, never the value.
 * @param {Record<string, string | undefined>} env
 * @returns {{ mode: "off" } | { mode: "on", kekB64: string }}
 */
export function loadAiConfig(env) {
  const v = env.AI_KEK || "";
  if (!v) return { mode: "off" };
  if (!/^[A-Za-z0-9+/]{43}=$/.test(v) || Buffer.from(v, "base64").length !== 32) {
    throw new AiConfigError("malformed AI_KEK (expected base64 of 32 bytes)");
  }
  return { mode: "on", kekB64: v };
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {"claude" | "gemini"}
 */
export function loadSuggestProvider(env) {
  const v = env.TUDO_SUGGEST_PROVIDER ?? "claude";
  if (v !== "claude" && v !== "gemini") {
    throw new AiConfigError("TUDO_SUGGEST_PROVIDER must be claude or gemini");
  }
  return v;
}

/**
 * Startup decision for AI. Always removes AI_KEK from env (it is never read again). Malformed throws.
 * @param {Record<string, string | undefined>} env
 * @param {{ importKek: (b64: string) => Promise<import("./crypto.js").AiKek> }} deps
 * @returns {Promise<{ ai: { kek: import("./crypto.js").AiKek, suggestProvider: "claude" | "gemini" } | null, line: string }>}
 */
export async function initAi(env, { importKek }) {
  /** @type {ReturnType<typeof loadAiConfig> & { suggestProvider: "claude" | "gemini" }} */
  let cfg;
  try {
    const suggestProvider = loadSuggestProvider(env);
    cfg = { ...loadAiConfig(env), suggestProvider };
  } finally {
    delete env.AI_KEK;
  }
  if (cfg.mode === "off") return { ai: null, line: "ai not configured" };
  return {
    ai: { kek: await importKek(cfg.kekB64), suggestProvider: cfg.suggestProvider },
    line: "ai configured",
  };
}
