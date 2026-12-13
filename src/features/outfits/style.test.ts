import { describe, expect, it } from "vitest";

import { fitsStyle, itemColorIds, passesStyleRules } from "@/features/outfits/style";

const c = (...colors: string[]) => ({ colors });

describe("passesStyleRules", () => {
  it.each([
    [[], true],
    [[["den"], ["trang", "navy"], ["kem", "be", "nau", "xam"]], true],
    [[["do"], ["vang"], ["tim"]], true],
    [[["do"], ["vang"], ["tim"], ["cam"]], false],
    [[["do"], ["do", "den"], ["vang"]], true],
    [[["hoatiet", "do", "vang", "tim"]], true],
    [[["hoatiet"], ["trang"]], true],
    [[["hoatiet"], ["hoatiet", "den"]], false],
    [[["hoatiet", "hoatiet"]], true],
    [[["do"], ["vang"], ["tim"], ["unknown"]], false],
  ] as [string[][], boolean][])("%j -> %s", (lists, ok) => {
    expect(passesStyleRules(lists)).toBe(ok);
  });
});

describe("itemColorIds", () => {
  it("maps Vietnamese labels with diacritics to ids; empty colours give []", () => {
    expect(itemColorIds(c("Đen", "Hoạ tiết", "Xanh rêu"))).toEqual(["den", "hoatiet", "reu"]);
    expect(itemColorIds(c())).toEqual([]);
  });
});

describe("fitsStyle", () => {
  it("two patterned items fail", () => {
    expect(fitsStyle([c("Hoạ tiết"), c("Hoạ tiết")])).toBe(false);
  });

  it("3 non-neutral colours pass, a 4th fails", () => {
    const base = [c("Navy", "Be"), c("Đỏ", "Vàng"), c("Tím")];
    expect(fitsStyle(base)).toBe(true);
    expect(fitsStyle([...base, c("Cam")])).toBe(false);
  });
});
