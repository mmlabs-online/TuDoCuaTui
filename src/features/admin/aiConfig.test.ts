import { describe, expect, it } from "vitest";

import type { AiConfigView } from "@/data/aiAdmin";
import {
  buildInput,
  capRaise,
  diffConfig,
  draftFromView,
  parseCapUsdInput,
  parsePriceInput,
  usdToMicro,
  zeroPriceKinds,
} from "./aiConfig";

const VIEW: AiConfigView = {
  prices: { photo_fill: 5, suggest: 3, outfit_render: 13 },
  capMicroUsd: 20_000_000,
  capCeilingMicroUsd: 20_000_000,
  priceMax: 100,
  tryOnEnabled: true,
  updatedAt: "t",
  canRaiseCap: true,
};

describe("aiConfig", () => {
  it("parsePriceInput: '0', '13', '100' ok; '', ' ', '-1', '101', '1.5', '1e1', fullwidth, '13a' null", () => {
    expect(["0", "13", "100"].map((s) => parsePriceInput(s, 100))).toEqual([0, 13, 100]);
    for (const s of ["", " ", "-1", "101", "1.5", "1e1", "１３", "13a", " 13"])
      expect(parsePriceInput(s, 100)).toBeNull();
    expect(parsePriceInput("50", 40)).toBeNull();
  });
  it("parseCapUsdInput/usdToMicro: exact integer micro-USD, rejects out of range and malformed", () => {
    expect(usdToMicro("0")).toBe(0);
    expect(usdToMicro("12.5")).toBe(12_500_000);
    expect(usdToMicro("12,50")).toBe(12_500_000);
    expect(usdToMicro("0.01")).toBe(10_000);
    expect(usdToMicro("0.07")).toBe(70_000);
    expect(parseCapUsdInput("20", 20_000_000)).toBe(20_000_000);
    for (const s of ["", "-1", "1.234", "abc", "1.", ".5", " 1"]) expect(usdToMicro(s)).toBeNull();
    expect(parseCapUsdInput("20.01", 20_000_000)).toBeNull();
  });
  it("draftFromView and buildInput round-trip; invalid draft gives null", () => {
    const d = draftFromView(VIEW);
    expect(d.cap).toBe("20.00");
    expect(buildInput(d, VIEW)).toEqual({
      prices: VIEW.prices,
      capMicroUsd: 20_000_000,
      tryOnEnabled: true,
    });
    expect(buildInput({ ...d, cap: "21" }, VIEW)).toBeNull();
    expect(buildInput({ ...d, prices: { ...d.prices, suggest: "x" } }, VIEW)).toBeNull();
  });
  it("diffConfig lists only changed fields as {from,to}; no change returns []", () => {
    const base = buildInput(draftFromView(VIEW), VIEW)!;
    expect(diffConfig(VIEW, base)).toEqual([]);
    expect(
      diffConfig(VIEW, {
        prices: { ...base.prices, outfit_render: 5 },
        capMicroUsd: 10_000_000,
        tryOnEnabled: false,
      }),
    ).toEqual([
      { field: "outfit_render", from: 13, to: 5 },
      { field: "cap", from: 20_000_000, to: 10_000_000 },
      { field: "tryOn", from: true, to: false },
    ]);
  });
  it("zeroPriceKinds lists each kind changed to 0; a price already 0 and unchanged is not listed", () => {
    const base = buildInput(draftFromView(VIEW), VIEW)!;
    const input = { ...base, prices: { ...base.prices, suggest: 0, photo_fill: 0 } };
    expect(zeroPriceKinds(VIEW, input)).toEqual(["photo_fill", "suggest"]);
    const v0 = { ...VIEW, prices: { ...VIEW.prices, suggest: 0 } };
    expect(zeroPriceKinds(v0, { ...base, prices: v0.prices })).toEqual([]);
  });
  it("capRaise true only when new cap > current cap", () => {
    const base = buildInput(draftFromView(VIEW), VIEW)!;
    expect(capRaise(VIEW, base)).toBe(false);
    expect(capRaise(VIEW, { ...base, capMicroUsd: 1 })).toBe(false);
    expect(capRaise({ ...VIEW, capMicroUsd: 1 }, base)).toBe(true);
  });
});
