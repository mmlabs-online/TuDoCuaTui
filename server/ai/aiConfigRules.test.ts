// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  aiConfigAuditValue,
  DEFAULT_AI_CONFIG,
  DEFAULT_CAP_MICRO_USD,
  HARD_CAP_CEILING_MICRO_USD,
  parseAiConfigRow,
  PRICE_MAX,
  PRICED_KINDS,
  sameAiConfig,
  toAiConfigView,
} from "./aiConfigRules.js";
import { CREDIT_PRICES } from "./creditMath.js";

const row = (over: Record<string, unknown> = {}) => ({
  price_photo_fill: 1,
  price_suggest: 1,
  price_outfit_render: 13,
  monthly_cap_micro_usd: 20_000_000,
  tryon_enabled: true,
  updated_at: new Date(0),
  ...over,
});

describe("aiConfigRules", () => {
  it("DEFAULT_AI_CONFIG equals CREDIT_PRICES (photo_fill, suggest, outfit_render), DEFAULT_CAP_MICRO_USD 20_000_000 and tryOnEnabled true; HARD_CAP_CEILING_MICRO_USD 20_000_000; PRICE_MAX 100; all frozen", () => {
    expect(DEFAULT_AI_CONFIG.prices).toEqual({
      photo_fill: CREDIT_PRICES.photo_fill,
      suggest: CREDIT_PRICES.suggest,
      outfit_render: CREDIT_PRICES.outfit_render,
    });
    expect(DEFAULT_AI_CONFIG.capMicroUsd).toBe(20_000_000);
    expect(DEFAULT_CAP_MICRO_USD).toBe(20_000_000);
    expect(DEFAULT_AI_CONFIG.tryOnEnabled).toBe(true);
    expect(HARD_CAP_CEILING_MICRO_USD).toBe(20_000_000);
    expect(PRICE_MAX).toBe(100);
    expect(PRICED_KINDS).toEqual(["photo_fill", "suggest", "outfit_render"]);
    expect(Object.isFrozen(DEFAULT_AI_CONFIG)).toBe(true);
    expect(Object.isFrozen(DEFAULT_AI_CONFIG.prices)).toBe(true);
    expect(Object.isFrozen(PRICED_KINDS)).toBe(true);
  });

  it("migration defaults and checks match the constants", () => {
    const sql = readFileSync(
      path.resolve(import.meta.dirname, "../../db/migrations/20261213160000_ai_config.sql"),
      "utf8",
    ).replace(/^--.*$/gm, "");
    expect(sql).toMatch(/price_photo_fill int not null default 1 check/);
    expect(sql).toMatch(/price_suggest int not null default 1 check/);
    expect(sql).toMatch(/price_outfit_render int not null default 13 check/);
    expect(sql).toMatch(/monthly_cap_micro_usd int not null default 20000000/);
    expect(sql.match(new RegExp(`between 0 and ${PRICE_MAX}\\)`, "g"))).toHaveLength(3);
    expect(sql).toContain(`between 0 and ${HARD_CAP_CEILING_MICRO_USD})`);
  });

  it("parseAiConfigRow: a valid row gives the frozen config", () => {
    const c = parseAiConfigRow(row({ price_suggest: 0, monthly_cap_micro_usd: 0 }));
    expect(c).toEqual({
      prices: { photo_fill: 1, suggest: 0, outfit_render: 13 },
      capMicroUsd: 0,
      tryOnEnabled: true,
      updatedAt: new Date(0),
    });
    expect(Object.isFrozen(c)).toBe(true);
    expect(Object.isFrozen(c.prices)).toBe(true);
    expect(parseAiConfigRow(row({ price_outfit_render: 100 })).prices.outfit_render).toBe(100);
  });

  it("parseAiConfigRow throws on a bad price, cap or flag and on a missing row", () => {
    const bad: Record<string, unknown>[] = [
      ...[-1, 101, 1.5, "13", null].flatMap((v) => [
        { price_photo_fill: v },
        { price_suggest: v },
        { price_outfit_render: v },
      ]),
      ...[-1, 20_000_001, 1e7 + 0.5, "20000000", null].map((v) => ({ monthly_cap_micro_usd: v })),
      { tryon_enabled: "true" },
      { tryon_enabled: null },
    ];
    for (const over of bad) {
      expect(() => parseAiConfigRow(row(over)), JSON.stringify(over)).toThrow("ai config invalid");
    }
    expect(() => parseAiConfigRow(undefined)).toThrow("ai config invalid");
  });
});

describe("F-1201.4 helpers", () => {
  const cfg = parseAiConfigRow(row());

  it("aiConfigAuditValue flattens to the 5 keys, no key matches the audit secret regex; sameAiConfig true for equal values (ignores updatedAt), false for each single difference", () => {
    const v = aiConfigAuditValue(cfg);
    expect(v).toEqual({
      photoFill: 1,
      suggest: 1,
      outfitRender: 13,
      capMicroUsd: 20_000_000,
      tryOnEnabled: true,
    });
    for (const k of Object.keys(v)) expect(k).not.toMatch(/key|hint|cipher|secret|token|prompt/i);
    expect(sameAiConfig(cfg, parseAiConfigRow(row({ updated_at: new Date(5) })))).toBe(true);
    for (const over of [
      { price_photo_fill: 2 },
      { price_suggest: 2 },
      { price_outfit_render: 14 },
      { monthly_cap_micro_usd: 1 },
      { tryon_enabled: false },
    ]) {
      expect(sameAiConfig(cfg, parseAiConfigRow(row(over)))).toBe(false);
    }
  });

  it("toAiConfigView: ceiling, priceMax, ISO updatedAt from a Date, canRaiseCap passed through, prices copied", () => {
    const view = toAiConfigView(cfg, true);
    expect(view).toEqual({
      prices: { photo_fill: 1, suggest: 1, outfit_render: 13 },
      capMicroUsd: 20_000_000,
      capCeilingMicroUsd: 20_000_000,
      priceMax: 100,
      tryOnEnabled: true,
      updatedAt: "1970-01-01T00:00:00.000Z",
      canRaiseCap: true,
    });
    expect(view.prices).not.toBe(cfg.prices);
    expect(toAiConfigView(cfg, false).canRaiseCap).toBe(false);
  });
});
