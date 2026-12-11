// Source of truth: src/shared/ai; mirrored by server/ai/*.js; server/ai/parity.test.ts enforces equality.

export const AI_PROVIDERS = ["claude", "gemini"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export interface AiModel {
  id: string;
  label: string;
  isDefault: boolean;
}

/** Allowlist of models per provider. Gemini ids from the ai.google.dev live pages read on 2026-12-08 (T-033). */
export const AI_MODELS: Record<AiProvider, readonly AiModel[]> = {
  claude: [
    { id: "claude-opus-5-5", label: "Claude Opus 5.5", isDefault: false },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", isDefault: false },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", isDefault: true },
  ],
  gemini: [
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", isDefault: false },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", isDefault: true },
    { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite", isDefault: false },
  ],
};

/** Gemini ids Google shut down (2026-12-01), mapped to the model Google reroutes them to. */
export const RETIRED_MODEL_ALIASES: Record<AiProvider, Readonly<Record<string, string>>> = {
  claude: {},
  gemini: {
    "gemini-2.5-flash": "gemini-3.5-flash-lite",
    "gemini-2.5-pro": "gemini-3.8-flash",
  },
};

export const MODEL_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,99}$/;

/** Settings as the browser sees them. The key itself is never part of it. */
export interface AiSettingsView {
  provider: AiProvider;
  model: string;
  keyHint: string | null;
  hasKey: boolean;
  modelSupported: boolean;
  updatedAt: string;
}

export function defaultModelOf(provider: AiProvider): string | null {
  return AI_MODELS[provider].find((m) => m.isDefault)?.id ?? null;
}

/** The current id for a stored model id: a retired id becomes its replacement, anything else is unchanged. */
export function currentModelId(provider: AiProvider, model: string): string {
  const aliases = RETIRED_MODEL_ALIASES[provider];
  return aliases && Object.prototype.hasOwnProperty.call(aliases, model) ? aliases[model]! : model;
}
