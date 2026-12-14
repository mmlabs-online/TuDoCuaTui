import { describe, expect, it, vi } from "vitest";
import type { Item } from "@/types/item";
import { errorText, undoOutfitWear, wearOutfit, type WearFn } from "./wearOutfit";

const it_ = (id: string) => ({ id, name: id }) as Item;
const a = it_("a");
const b = it_("b");
const c = it_("c");

const wearWith = (impl: (item: Item, delta: 1 | -1) => { already?: boolean } | Error) =>
  vi.fn<WearFn>(async (item, delta) => {
    const r = impl(item, delta);
    if (r instanceof Error) throw r;
    return { wearCount: 1, lastWorn: "2026-12-14", already: !!r.already };
  });

describe("wearOutfit", () => {
  it("records one wear (+1) per piece, in order", async () => {
    const wear = wearWith(() => ({}));
    const r = await wearOutfit([a, b, c], wear);
    expect(wear.mock.calls.map(([i, d]) => [i.id, d])).toEqual([
      ["a", 1],
      ["b", 1],
      ["c", 1],
    ]);
    expect(r).toEqual({ added: [a, b, c], already: [] });
  });

  it("keeps pieces already worn today apart, so undo never touches them", async () => {
    const wear = wearWith((i) => ({ already: i.id === "b" }));
    const r = await wearOutfit([a, b, c], wear);
    expect(r.added).toEqual([a, c]);
    expect(r.already).toEqual([b]);
  });

  it("stops at the first failure and reports what was added before it", async () => {
    const boom = new Error("Mất kết nối");
    const wear = wearWith((i) => (i.id === "b" ? boom : {}));
    const r = await wearOutfit([a, b, c], wear);
    expect(wear).toHaveBeenCalledTimes(2);
    expect(r).toEqual({ added: [a], already: [], error: boom });
  });
});

describe("undoOutfitWear", () => {
  it("sends -1 for every added piece only", async () => {
    const wear = wearWith(() => ({}));
    const r = await undoOutfitWear([a, c], wear);
    expect(wear.mock.calls.map(([i, d]) => [i.id, d])).toEqual([
      ["a", -1],
      ["c", -1],
    ]);
    expect(r).toEqual({ left: [], error: undefined });
  });

  it("returns the pieces whose undo failed, and the first error", async () => {
    const boom = new Error("x");
    const wear = wearWith((i) => (i.id === "a" ? boom : {}));
    const r = await undoOutfitWear([a, c], wear);
    expect(r.left).toEqual([a]);
    expect(r.error).toBe(boom);
  });
});

it("errorText uses the error message or the fallback", () => {
  expect(errorText(new Error("Hết phiên"), "fb")).toBe("Hết phiên");
  expect(errorText("nope", "fb")).toBe("fb");
  expect(errorText(new Error(""), "fb")).toBe("fb");
});
