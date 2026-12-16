// @ts-check
// AI_KEK: base64 of exactly 32 bytes. Unset or empty = AI off; malformed = AiConfigError (the server exits 2).
// TUDO_SUGGEST_PROVIDER (F-712.2, D62(3)): `claude` (default) or `gemini`, exact lowercase; anything else, empty
// included, is an AiConfigError even when AI is off.
// TUDO_CLAUDE_SUGGEST_READY (T-039, D63): unset = false, exactly `1` = true, anything else (empty included) is an
// AiConfigError even when AI is off. Claude is used for suggestions (primary or fallback) only when true.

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
 * @param {Record<string, string | undefined>} env
 * @returns {boolean}
 */
export function loadClaudeSuggestReady(env) {
  const v = env.TUDO_CLAUDE_SUGGEST_READY;
  if (v === undefined) return false;
  if (v === "1") return true;
  throw new AiConfigError("TUDO_CLAUDE_SUGGEST_READY must be unset or 1");
}

/**
 * Startup decision for AI. Always removes AI_KEK from env (it is never read again). Malformed throws.
 * @param {Record<string, string | undefined>} env
 * @param {{ importKek: (b64: string) => Promise<import("./crypto.js").AiKek> }} deps
 * @returns {Promise<{ ai: { kek: import("./crypto.js").AiKek, suggestProvider: "claude" | "gemini", claudeSuggestReady: boolean } | null, lines: string[] }>}
 */
export async function initAi(env, { importKek }) {
  /** @type {ReturnType<typeof loadAiConfig> & { suggestProvider: "claude" | "gemini", claudeSuggestReady: boolean }} */
  let cfg;
  try {
    const suggestProvider = loadSuggestProvider(env);
    const claudeSuggestReady = loadClaudeSuggestReady(env);
    cfg = { ...loadAiConfig(env), suggestProvider, claudeSuggestReady };
  } finally {
    delete env.AI_KEK;
  }
  if (cfg.mode === "off") return { ai: null, lines: ["ai not configured"] };
  const lines = ["ai configured"];
  if (!cfg.claudeSuggestReady)
    lines.push("claude suggestions off (TUDO_CLAUDE_SUGGEST_READY not set)");
  return {
    ai: {
      kek: await importKek(cfg.kekB64),
      suggestProvider: cfg.suggestProvider,
      claudeSuggestReady: cfg.claudeSuggestReady,
    },
    lines,
  };
}
