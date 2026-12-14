import {
  AI_PRICE_KINDS,
  type AiConfigInput,
  type AiConfigView,
  type AiPriceKind,
} from "@/data/aiAdmin";

export interface AiConfigDraft {
  prices: Record<AiPriceKind, string>;
  cap: string;
  tryOnEnabled: boolean;
}

export type DiffField = AiPriceKind | "cap" | "tryOn";
export interface DiffEntry {
  field: DiffField;
  from: number | boolean;
  to: number | boolean;
}

/** A whole number 0..max written with ASCII digits only; anything else is null. */
export function parsePriceInput(raw: string, max: number): number | null {
  if (!/^[0-9]{1,4}$/.test(raw)) return null;
  const n = Number(raw);
  return n <= max ? n : null;
}

/** Dollars with up to 2 decimals ("." or ",") to integer micro-USD, by integer maths. Null when malformed. */
export function usdToMicro(raw: string): number | null {
  const m = /^([0-9]{1,6})(?:[.,]([0-9]{1,2}))?$/.exec(raw);
  if (!m) return null;
  return (Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"))) * 10_000;
}

/** Cap in dollars, 0..ceiling (micro-USD). Null when malformed or above the ceiling. */
export function parseCapUsdInput(raw: string, ceilingMicroUsd: number): number | null {
  const micro = usdToMicro(raw);
  return micro !== null && micro <= ceilingMicroUsd ? micro : null;
}

export function draftFromView(view: AiConfigView): AiConfigDraft {
  const prices = {} as Record<AiPriceKind, string>;
  for (const k of AI_PRICE_KINDS) prices[k] = String(view.prices[k]);
  const cents = Math.round(view.capMicroUsd / 10_000);
  return {
    prices,
    cap: `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`,
    tryOnEnabled: view.tryOnEnabled,
  };
}

/** The request body for the draft, or null when any field is invalid. */
export function buildInput(draft: AiConfigDraft, view: AiConfigView): AiConfigInput | null {
  const prices = {} as Record<AiPriceKind, number>;
  for (const k of AI_PRICE_KINDS) {
    const n = parsePriceInput(draft.prices[k], view.priceMax);
    if (n === null) return null;
    prices[k] = n;
  }
  const capMicroUsd = parseCapUsdInput(draft.cap, view.capCeilingMicroUsd);
  if (capMicroUsd === null) return null;
  return { prices, capMicroUsd, tryOnEnabled: draft.tryOnEnabled };
}

/** Only the fields that differ from the current view. */
export function diffConfig(view: AiConfigView, input: AiConfigInput): DiffEntry[] {
  const out: DiffEntry[] = [];
  for (const k of AI_PRICE_KINDS) {
    if (view.prices[k] !== input.prices[k])
      out.push({ field: k, from: view.prices[k], to: input.prices[k] });
  }
  if (view.capMicroUsd !== input.capMicroUsd)
    out.push({ field: "cap", from: view.capMicroUsd, to: input.capMicroUsd });
  if (view.tryOnEnabled !== input.tryOnEnabled)
    out.push({ field: "tryOn", from: view.tryOnEnabled, to: input.tryOnEnabled });
  return out;
}

/** Prices changed to 0 (a price already 0 and unchanged is not listed). */
export function zeroPriceKinds(view: AiConfigView, input: AiConfigInput): AiPriceKind[] {
  return AI_PRICE_KINDS.filter((k) => input.prices[k] === 0 && view.prices[k] !== 0);
}

export const capRaise = (view: AiConfigView, input: AiConfigInput): boolean =>
  input.capMicroUsd > view.capMicroUsd;
