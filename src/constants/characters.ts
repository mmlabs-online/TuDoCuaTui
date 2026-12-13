/** Characters offered for "Xem trên nhân vật" (F-711.6). Ids match `server/ai/characters.js` (a test keeps them equal). */
export const TRYON_CHARACTERS = [
  { id: "nu", label: "Nhân vật nữ" },
  { id: "nam", label: "Nhân vật nam" },
] as const;

export const isTryOnCharacterId = (id: unknown): id is string =>
  typeof id === "string" && TRYON_CHARACTERS.some((c) => c.id === id);

export const characterLabel = (id: string): string | null =>
  TRYON_CHARACTERS.find((c) => c.id === id)?.label ?? null;

/** Provider cost ceiling of one reference render, in micro-USD: `estimateMicroUsd("openai", "gpt-image-2.6-flare", "character_ref")` in `server/ai/spendPrices.js` (a test keeps them equal). */
export const CHARACTER_REF_COST_MICRO_USD = 53_000;
