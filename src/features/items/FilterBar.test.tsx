// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilterBar } from "./FilterBar";

afterEach(cleanup);

describe("FilterBar", () => {
  it("keeps the search box and the filter row as separate children of .toolbar", () => {
    const { container } = render(
      <FilterBar
        query=""
        onQuery={vi.fn()}
        filters={{ status: "", season: "", location: "", color: "", special: "" }}
        onFilter={vi.fn()}
        sort=""
        onSort={vi.fn()}
        category="Tất cả"
        onCategory={vi.fn()}
        locationOptions={[]}
        counts={{}}
        total={0}
      />,
    );
    const toolbar = container.querySelector(".toolbar")!;
    expect([...toolbar.children].map((c) => `${c.tagName.toLowerCase()}.${c.className}`)).toEqual([
      "label.searchbox",
      "div.filter-row",
    ]);
    const labels = [...toolbar.querySelectorAll(".filter-row > .filter-select")];
    // No storage location yet: that dropdown is hidden; the sort reads "Sắp xếp: <choice>".
    expect(labels.map((l) => l.querySelector("option")?.textContent)).toEqual([
      "Trạng thái",
      "Mùa",
      "Màu",
      "Sắp xếp: Mới thêm",
    ]);
  });

  it("each filter select has an aria-label", () => {
    render(
      <FilterBar
        query=""
        onQuery={vi.fn()}
        filters={{ status: "", season: "", location: "", color: "", special: "" }}
        onFilter={vi.fn()}
        sort=""
        onSort={vi.fn()}
        category="Tất cả"
        onCategory={vi.fn()}
        locationOptions={[]}
        counts={{}}
        total={0}
      />,
    );
    for (const name of ["Trạng thái", "Mùa", "Màu", "Sắp xếp"]) {
      expect(screen.getByRole("combobox", { name }).getAttribute("aria-label")).toBe(name);
    }
  });

  const bar = (o: { locations?: string[]; location?: string; sort?: string } = {}) =>
    render(
      <FilterBar
        query=""
        onQuery={vi.fn()}
        filters={{ status: "", season: "", location: o.location ?? "", color: "", special: "" }}
        onFilter={vi.fn()}
        sort={o.sort ?? "Mới thêm"}
        onSort={vi.fn()}
        category="Tất cả"
        onCategory={vi.fn()}
        locationOptions={o.locations ?? []}
        counts={{}}
        total={0}
      />,
    );

  it("shows the storage-location dropdown once a location exists (or one is still selected)", () => {
    bar();
    expect(screen.queryByRole("combobox", { name: "Vị trí lưu trữ" })).toBeNull();
    cleanup();
    bar({ locations: ["Tủ 1"] });
    expect(screen.getByRole("combobox", { name: "Vị trí lưu trữ" })).toBeTruthy();
    cleanup();
    bar({ location: "Tủ 1" });
    expect(screen.getByRole("combobox", { name: "Vị trí lưu trữ" })).toBeTruthy();
  });

  it("the sort shows its field name with the current choice and has no empty option", () => {
    bar({ sort: "Tên A→Z" });
    const sort = screen.getByRole("combobox", { name: "Sắp xếp" }) as HTMLSelectElement;
    expect(sort.selectedOptions[0].textContent).toBe("Sắp xếp: Tên A→Z");
    expect(sort.value).toBe("Tên A→Z");
    expect([...sort.options].some((o) => o.value === "")).toBe(false);
  });
});
