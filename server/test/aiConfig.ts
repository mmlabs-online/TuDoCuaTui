// Test doubles for the app-wide AI config reader (F-1201.1).
import { DEFAULT_AI_CONFIG } from "../ai/aiConfigRules.js";

type Over = {
  prices?: Partial<{ photo_fill: number; suggest: number; outfit_render: number }>;
  capMicroUsd?: number;
  tryOnEnabled?: boolean;
};

/** A reader that serves DEFAULT_AI_CONFIG values with optional overrides; `calls` counts get(). */
export function fakeAiConfig(over: Over = {}) {
  const state = {
    value: {
      prices: { ...DEFAULT_AI_CONFIG.prices, ...over.prices },
      capMicroUsd: over.capMicroUsd ?? DEFAULT_AI_CONFIG.capMicroUsd,
      tryOnEnabled: over.tryOnEnabled ?? DEFAULT_AI_CONFIG.tryOnEnabled,
      updatedAt: new Date(0),
    },
    calls: 0,
    invalidated: 0,
  };
  return {
    state,
    async get() {
      state.calls++;
      return state.value;
    },
    invalidate() {
      state.invalidated++;
    },
  };
}

/** A reader whose get() always rejects with `err`. */
export function failingAiConfig(err: Error) {
  return {
    async get(): Promise<never> {
      throw err;
    },
    invalidate() {},
  };
}
