import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { STATS_COPY } from "./copy";
import { StatsRow } from "./StatsRow";
import { blankItem } from "./blankItem";

afterEach(cleanup);

test("total value keeps ₫ on the same line", () => {
  const { container } = render(
    <StatsRow items={[{ ...blankItem(), price: 1500000 }]} special="" onToggleSpecial={vi.fn()} />,
  );
  expect(container.querySelector(".money")?.textContent?.endsWith(" ₫")).toBe(true);
});

test("a new never-worn item counts as never worn but not as stale", () => {
  const dayMs = 86400000;
  const fresh = { ...blankItem(), id: "n1", createdAt: new Date().toISOString() };
  const old = {
    ...blankItem(),
    id: "n2",
    createdAt: new Date(Date.now() - 100 * dayMs).toISOString(),
  };
  const counts = (items: (typeof fresh)[]) => {
    const { container, unmount } = render(
      <StatsRow items={items} special="" onToggleSpecial={vi.fn()} />,
    );
    const read = (label: string) =>
      [...container.querySelectorAll(".stat-card")]
        .find((c) => c.querySelector("span")?.textContent === label)
        ?.querySelector("strong")?.textContent;
    const out = [read("≥ 90 ngày chưa mặc"), read("Chưa mặc lần nào")];
    unmount();
    return out;
  };
  expect(counts([fresh])).toEqual(["0", "1"]);
  expect(counts([fresh, old])).toEqual(["1", "2"]);
});

test("no price, no location, no wear yet: invitations instead of 0 ₫, 0 vị trí and an empty name", () => {
  const onAddMissing = vi.fn();
  const onOutfits = vi.fn();
  render(
    <StatsRow
      items={[{ ...blankItem(), id: "a", name: "Áo" }]}
      special=""
      onToggleSpecial={vi.fn()}
      onAddMissing={onAddMissing}
      onOutfits={onOutfits}
    />,
  );
  expect(screen.queryByText(/0 ₫/)).toBeNull();
  expect(screen.queryByText(/0 vị trí/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(STATS_COPY.addPrice) }));
  expect(onAddMissing).toHaveBeenLastCalledWith("price");
  fireEvent.click(screen.getByRole("button", { name: new RegExp(STATS_COPY.addLocation) }));
  expect(onAddMissing).toHaveBeenLastCalledWith("location");
  expect(screen.getByText(STATS_COPY.noWears)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(STATS_COPY.recordWear) }));
  expect(onOutfits).toHaveBeenCalledTimes(1);
});

test("with data: the figures show and the most-worn tile names the item the hero also labels", () => {
  render(
    <StatsRow
      items={[
        { ...blankItem(), id: "a", name: "Áo A", price: 200000, location: "Tủ 1", wearCount: 3 },
        { ...blankItem(), id: "b", name: "Quần B", wearCount: 5, lastWorn: "2026-12-01" },
      ]}
      special=""
      onToggleSpecial={vi.fn()}
      onAddMissing={vi.fn()}
    />,
  );
  expect(screen.getByText(STATS_COPY.locations(1))).toBeTruthy();
  expect(screen.getByText(/200\.000 ₫/)).toBeTruthy();
  expect(screen.getByText("Quần B")).toBeTruthy();
  expect(screen.getByText(STATS_COPY.wears(5))).toBeTruthy();
  expect(screen.queryByRole("button", { name: new RegExp(STATS_COPY.addPrice) })).toBeNull();
});
