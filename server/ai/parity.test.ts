// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as sharedCatalog from "../../src/shared/ai/catalog.ts";
import { AI_ERROR_STATUS as sharedStatus } from "../../src/shared/ai/errors.ts";
import * as sharedMask from "../../src/shared/ai/mask.ts";
import * as sharedValidate from "../../src/shared/ai/validate.ts";
import { MAX_OUTFIT_COLORS, OUTFIT_COLOR_IDS } from "../../src/constants/outfitColors.ts";
import { OCCASION_IDS } from "../../src/constants/occasions.ts";
import { CATEGORY_TO_DB, COLOR_TO_DB, SEASON_TO_DB } from "../../src/data/mappers.ts";
import { CATEGORIES, COLOR_IDS, SEASONS } from "../validate.js";
import * as catalog from "./catalog.js";
import * as mask from "./mask.js";
import {
  passesStyleRules,
  SUGGEST_COLORS,
  SUGGEST_LIMITS,
  SUGGEST_NEUTRAL_COLORS,
  SUGGEST_OCCASIONS,
  SUGGEST_PATTERN_COLOR,
} from "./outfitSuggest.js";
import {
  NEUTRAL_COLOR_IDS,
  PATTERN_COLOR_ID,
  passesStyleRules as clientPassesStyleRules,
} from "../../src/features/outfits/style.ts";
import * as validate from "./validate.js";

describe("server/ai mirrors src/shared/ai", () => {
  it("constants are equal", () => {
    expect(catalog.AI_PROVIDERS).toEqual(sharedCatalog.AI_PROVIDERS);
    expect(catalog.AI_MODELS).toEqual(sharedCatalog.AI_MODELS);
    expect(catalog.RETIRED_MODEL_ALIASES).toEqual(sharedCatalog.RETIRED_MODEL_ALIASES);
    expect(catalog.AI_ERROR_STATUS).toEqual(sharedStatus);
    expect(validate.MAX_BODY_BYTES).toBe(sharedValidate.MAX_BODY_BYTES);
    expect(catalog.MODEL_ID_PATTERN.source).toBe(sharedCatalog.MODEL_ID_PATTERN.source);
    expect(catalog.MODEL_ID_PATTERN.flags).toBe(sharedCatalog.MODEL_ID_PATTERN.flags);
    for (const p of sharedCatalog.AI_PROVIDERS) {
      expect(catalog.defaultModelOf(p)).toBe(sharedCatalog.defaultModelOf(p));
      for (const m of [
        "gemini-2.5-flash",
        "gemini-2.5-pro",
        "gemini-3.5-flash-lite",
        "gemini-2.5-flash-lite",
        "toString",
        "__proto__",
        "",
      ]) {
        expect(catalog.currentModelId(p, m)).toBe(sharedCatalog.currentModelId(p, m));
      }
    }
  });

  it("validate agrees on a fixture table", () => {
    const a10 = "a".repeat(10);
    const keys: unknown[] = [
      "a".repeat(19),
      "a".repeat(20),
      "a".repeat(256),
      "a".repeat(257),
      `  ${"a".repeat(20)}  `,
      `${a10} ${a10}`,
      `${a10}\t${a10}`,
      `${a10}\n${a10}`,
      "é" + "a".repeat(20),
      "ă" + "a".repeat(20),
      "\u{1F600}" + "a".repeat(20),
      null,
      5,
      {},
    ];
    for (const k of keys) {
      expect(validate.validateApiKeyFormat(k)).toEqual(sharedValidate.validateApiKeyFormat(k));
    }
    for (const p of ["claude", "gemini", "Claude", "", "toString", 5, null]) {
      expect(validate.isAllowedProvider(p)).toBe(sharedValidate.isAllowedProvider(p));
    }
    for (const provider of sharedCatalog.AI_PROVIDERS) {
      const ids = sharedCatalog.AI_MODELS[provider].flatMap((m) => [
        m.id,
        m.id.toUpperCase(),
        m.id + " ",
      ]);
      for (const m of [...ids, "claude-opus-5-5", "gemini-x", "", null]) {
        expect(validate.isAllowedModel(provider, m)).toBe(
          sharedValidate.isAllowedModel(provider, m),
        );
      }
    }
  });

  it("mask agrees", () => {
    for (const k of ["  abcdefghijklmnopqrst1234  ", "abcdefghijklmnopqrst1234", "ab"]) {
      expect(mask.keyHintOf(k)).toBe(sharedMask.keyHintOf(k));
    }
    expect(mask.maskHint(null)).toBe(sharedMask.maskHint(null));
    expect(mask.maskHint("abcd")).toBe(sharedMask.maskHint("abcd"));
  });

  it("server vocabulary equals src/data/mappers.ts", () => {
    expect(COLOR_IDS).toEqual(Object.values(COLOR_TO_DB));
    expect(CATEGORIES).toEqual(Object.values(CATEGORY_TO_DB));
    expect(SEASONS).toEqual(Object.values(SEASON_TO_DB));
  });

  it("occasion enum equals the client", () => {
    expect(SUGGEST_OCCASIONS).toEqual([...OCCASION_IDS]);
  });

  it("outfit colour ids and limit equal the client", () => {
    expect(SUGGEST_COLORS).toEqual([...OUTFIT_COLOR_IDS]);
    expect(SUGGEST_LIMITS.colors).toBe(MAX_OUTFIT_COLORS);
  });
});

describe("style rules mirror src/features/outfits/style.ts", () => {
  it("neutral and pattern ids are equal and are colour ids", () => {
    expect(SUGGEST_NEUTRAL_COLORS).toEqual([...NEUTRAL_COLOR_IDS]);
    expect(SUGGEST_PATTERN_COLOR).toBe(PATTERN_COLOR_ID);
    for (const c of [...SUGGEST_NEUTRAL_COLORS, SUGGEST_PATTERN_COLOR]) {
      expect(COLOR_IDS).toContain(c);
    }
  });

  it("passesStyleRules agrees on a fixture table", () => {
    const table: string[][][] = [
      [],
      [["den"], ["trang", "navy"]],
      [["do"], ["vang"], ["tim"]],
      [["do"], ["vang"], ["tim"], ["cam"]],
      [["do"], ["do", "den"], ["vang"]],
      [["hoatiet", "do", "vang", "tim"]],
      [["hoatiet"], ["hoatiet", "den"]],
      [["hoatiet", "hoatiet"]],
      [["do"], ["vang"], ["tim"], ["unknown"]],
    ];
    for (const lists of table) {
      expect(passesStyleRules(lists)).toBe(clientPassesStyleRules(lists));
    }
  });

  it("AI_CANDIDATE_CAP equals SUGGEST_LIMITS.candidates (30)", () => {
    // Read as text: importing suggest.ts would pull the browser data layer into the server typecheck.
    const src = readFileSync(
      new URL("../../src/features/outfits/suggest.ts", import.meta.url),
      "utf8",
    );
    const cap = /export const AI_CANDIDATE_CAP = (\d+);/.exec(src);
    expect(Number(cap?.[1])).toBe(SUGGEST_LIMITS.candidates);
    expect(SUGGEST_LIMITS.candidates).toBe(30);
  });
});
