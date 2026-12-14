import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { OUTFITS_COPY } from "@/features/outfits/copy";
import { blankItem } from "@/features/items/blankItem";
import type { Item } from "@/types/item";
import { LAYOUT_COPY } from "./copy";
import { Hero } from "./Hero";

afterEach(cleanup);

const dayMs = 86400000;
const item = (over: Partial<Item>): Item => ({ ...blankItem(), ...over });

test("Hôm nay mặc gì? button calls onOutfits", () => {
  const onOutfits = vi.fn();
  render(<Hero items={[]} onOutfits={onOutfits} />);
  fireEvent.click(screen.getByRole("button", { name: OUTFITS_COPY.entry }));
  expect(onOutfits).toHaveBeenCalledTimes(1);
});

test("no Import / Export pair in the hero (they live in the header menu)", () => {
  render(<Hero items={[item({ id: "a" })]} />);
  expect(screen.queryByRole("button", { name: /Import/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /Export/ })).toBeNull();
});

test("stale line follows D51 and never shows a zero that only means no data", () => {
  const fresh = item({ id: "n1", createdAt: new Date().toISOString() });
  const old = item({ id: "n2", createdAt: new Date(Date.now() - 100 * dayMs).toISOString() });
  const { unmount } = render(<Hero items={[fresh]} />);
  expect(screen.queryByText(/Hôm nay có 0 món/)).toBeNull();
  expect(screen.getByText(LAYOUT_COPY.stale.noData)).toBeTruthy();
  unmount();
  const r2 = render(<Hero items={[fresh, old]} />);
  expect(screen.getByText(LAYOUT_COPY.stale.some(1))).toBeTruthy();
  r2.unmount();
  const worn = item({ id: "w", wearCount: 2, lastWorn: new Date().toISOString().slice(0, 10) });
  render(<Hero items={[fresh, worn]} />);
  expect(screen.getByText(LAYOUT_COPY.stale.none)).toBeTruthy();
});

test("collage labels come from the data, not from the position", () => {
  const photo = (id: string) => `data:image/png;base64,${id}`;
  const items = [
    item({ id: "zero", name: "Chưa mặc", photo: photo("a") }),
    item({
      id: "most",
      name: "Mặc nhiều",
      photo: photo("b"),
      wearCount: 7,
      lastWorn: "2026-12-01",
    }),
  ];
  render(<Hero items={items} />);
  const cards = [...document.querySelectorAll(".collage-card")];
  const labelOf = (alt: string) =>
    cards.find((c) => c.querySelector(`img[alt="${alt}"]`))?.querySelector("span")?.textContent;
  expect(labelOf("Mặc nhiều")).toBe("Mặc nhiều nhất");
  expect(labelOf("Chưa mặc")).toBeUndefined();
});
