import { describe, expect, it } from "vitest";
import { COLOR_FROM_DB, COLOR_TO_DB } from "@/data/mappers";
import {
  MAX_OUTFIT_COLORS,
  normalizeOutfitColors,
  OUTFIT_COLOR_IDS,
  outfitColorChoices,
} from "./outfitColors";

describe("OUTFIT_COLOR_IDS", () => {
  it("is COLOR_TO_DB order without hoatiet; max 3", () => {
    expect(OUTFIT_COLOR_IDS).toEqual(Object.values(COLOR_TO_DB).filter((c) => c !== "hoatiet"));
    expect(OUTFIT_COLOR_IDS).toHaveLength(15);
    expect(MAX_OUTFIT_COLORS).toBe(3);
  });
});

describe("outfitColorChoices", () => {
  it("keeps order, maps labels, drops hoatiet and unknown ids, [] for empty", () => {
    const present = new Set(["navy", "den", "hoatiet", "mystery", "trang"]);
    expect(outfitColorChoices(present)).toEqual([
      { id: "den", label: COLOR_FROM_DB.den },
      { id: "trang", label: COLOR_FROM_DB.trang },
      { id: "navy", label: COLOR_FROM_DB.navy },
    ]);
    expect(outfitColorChoices(new Set())).toEqual([]);
  });
});

describe("normalizeOutfitColors", () => {
  const all = [...OUTFIT_COLOR_IDS];
  it("dedupes, drops ids not allowed, sorts, caps at 3", () => {
    expect(normalizeOutfitColors(["trang", "navy", "trang"], all)).toEqual(["navy", "trang"]);
    expect(normalizeOutfitColors(["navy", "do"], ["navy"])).toEqual(["navy"]);
    expect(normalizeOutfitColors(["hoatiet", "x"], all)).toEqual([]);
    expect(normalizeOutfitColors(["den", "trang", "xam", "kem"], all)).toEqual([
      "den",
      "kem",
      "trang",
    ]);
    expect(normalizeOutfitColors([], all)).toEqual([]);
  });
});
