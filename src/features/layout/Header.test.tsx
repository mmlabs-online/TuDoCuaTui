import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Header } from "./Header";
import { SETTINGS_COPY } from "@/features/settings/copy";
import { ADMIN_COPY } from "@/features/admin/copy";
import { LAYOUT_COPY } from "./copy";

afterEach(cleanup);

test("Add button keeps an accessible name when its label is hidden", () => {
  const onAdd = vi.fn();
  render(
    <Header
      count={0}
      dark={false}
      onToggleDark={vi.fn()}
      onImport={vi.fn()}
      onExport={vi.fn()}
      onAdd={onAdd}
    />,
  );
  const btn = screen.getByRole("button", { name: LAYOUT_COPY.addItem });
  expect(btn.getAttribute("aria-label")).toBe(LAYOUT_COPY.addItem);
  fireEvent.click(btn);
  expect(onAdd).toHaveBeenCalled();
});

const baseProps = {
  count: 0,
  onToggleDark: vi.fn(),
  onImport: vi.fn(),
  onExport: vi.fn(),
  onAdd: vi.fn(),
};

test('AI settings button shows the "ai" icon, not the sun-like "settings" icon (BUG-005)', () => {
  const onSettings = vi.fn();
  render(<Header {...baseProps} dark={false} onSettings={onSettings} />);
  const btn = screen.getByRole("button", { name: SETTINGS_COPY.open });
  expect(btn.querySelector("svg")?.getAttribute("data-icon")).toBe("ai");
  fireEvent.click(btn);
  expect(onSettings).toHaveBeenCalledTimes(1);
});

test("theme toggle keeps its sun/moon icon", () => {
  const { rerender } = render(<Header {...baseProps} dark={true} />);
  expect(
    screen
      .getByRole("button", { name: "Đổi giao diện" })
      .querySelector("svg")
      ?.getAttribute("data-icon"),
  ).toBe("sun");
  rerender(<Header {...baseProps} dark={false} />);
  expect(
    screen
      .getByRole("button", { name: "Đổi giao diện" })
      .querySelector("svg")
      ?.getAttribute("data-icon"),
  ).toBe("moon");
});

test("Import, Export and Quản trị AI sit in one secondary menu; Thêm món đồ stays the primary action", () => {
  const onImport = vi.fn();
  const onAdmin = vi.fn();
  const { rerender } = render(<Header {...baseProps} onImport={onImport} dark={false} />);
  expect(screen.queryByRole("button", { name: /Import|Export/ })).toBeNull();
  const more = screen.getByRole("button", { name: LAYOUT_COPY.more });
  expect(more.getAttribute("aria-haspopup")).toBe("menu");
  fireEvent.click(more);
  expect(more.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Import", "Export"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Import" }));
  expect(onImport).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("menu")).toBeNull();
  rerender(<Header {...baseProps} dark={false} onAdmin={onAdmin} />);
  fireEvent.click(more);
  fireEvent.click(screen.getByRole("menuitem", { name: ADMIN_COPY.open }));
  expect(onAdmin).toHaveBeenCalledTimes(1);
  expect(document.querySelectorAll(".header-actions .btn-primary")).toHaveLength(1);
});

test("menu keyboard: ↓ opens on the first entry, arrows move, Escape closes and returns focus", () => {
  render(<Header {...baseProps} dark={false} onAdmin={vi.fn()} />);
  const more = screen.getByRole("button", { name: LAYOUT_COPY.more });
  more.focus();
  fireEvent.keyDown(more, { key: "ArrowDown" });
  const items = screen.getAllByRole("menuitem");
  expect(document.activeElement).toBe(items[0]);
  fireEvent.keyDown(items[0], { key: "ArrowUp" });
  expect(document.activeElement).toBe(items[items.length - 1]);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(more);
});
