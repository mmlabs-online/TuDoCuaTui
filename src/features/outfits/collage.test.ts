import { expect, test } from "vitest";
import type { Item } from "@/types/item";
import { collageLayers } from "./collage";

const mk = (category: string, id = category) => ({ id, name: id, category }) as Item;
const ids = (items: Item[]) => items.map((i) => i.id);
const layers = (pieces: Item[]) => {
  const { main, extras } = collageLayers(pieces);
  return { main: ids(main), extras: ids(extras) };
};

test("sorts shoes-before-outer input into outer, shoes, accessory", () => {
  expect(layers([mk("Đầm"), mk("Giày/dép"), mk("Phụ kiện"), mk("Khoác")])).toEqual({
    main: ["Đầm"],
    extras: ["Khoác", "Giày/dép", "Phụ kiện"],
  });
});

test("puts the top above the bottom, whatever the input order", () => {
  expect(layers([mk("Quần/váy"), mk("Áo")]).main).toEqual(["Áo", "Quần/váy"]);
  expect(layers([mk("Áo"), mk("Quần/váy")]).main).toEqual(["Áo", "Quần/váy"]);
});

test("a dress, set or áo dài is the main layer", () => {
  for (const category of ["Đầm", "Set đồ", "Áo dài"])
    expect(layers([mk("Giày/dép"), mk(category)])).toEqual({
      main: [category],
      extras: ["Giày/dép"],
    });
});

test("keeps repeated roles in input order and handles no main, no extras and empty input", () => {
  expect(layers([mk("Phụ kiện", "b"), mk("Phụ kiện", "a")])).toEqual({
    main: [],
    extras: ["b", "a"],
  });
  expect(layers([mk("Đầm")])).toEqual({ main: ["Đầm"], extras: [] });
  expect(layers([])).toEqual({ main: [], extras: [] });
});

test("does not mutate the input", () => {
  const pieces = [mk("Giày/dép"), mk("Khoác"), mk("Đầm")];
  collageLayers(pieces);
  expect(ids(pieces)).toEqual(["Giày/dép", "Khoác", "Đầm"]);
});
