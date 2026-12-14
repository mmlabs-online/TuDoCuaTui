import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { PhotoLoader } from "@/data/photoUrls";
import { PhotoLoaderContext } from "@/data/usePhotoUrl";
import type { Item } from "@/types/item";
import { ItemCard } from "./ItemCard";
import { ageInDays } from "./filters";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const makeItem = (over: Partial<Item> = {}): Item => ({
  id: "a",
  name: "Áo",
  category: "Áo",
  status: "Đang dùng",
  colors: [],
  seasons: [],
  brand: "",
  size: "",
  location: "",
  price: 0,
  purchaseDate: "",
  material: "",
  tags: [],
  notes: "",
  photo: "",
  wearCount: 1,
  lastWorn: "",
  createdAt: "",
  ...over,
});

const renderAt = (now: string, lastWorn: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  render(<ItemCard item={makeItem({ lastWorn })} age={ageInDays} onClick={() => {}} />);
};

describe("ItemCard wear pill", () => {
  test('shows "hôm nay" at 02:00 UTC+7 for an item worn today', () => {
    renderAt("2026-11-07T02:00:00+07:00", "2026-11-07");
    expect(screen.getByText(/hôm nay/)).toBeTruthy();
    expect(screen.queryByText(/-1 ngày/)).toBeNull();
  });

  test('shows "hơn 1 năm" for an item worn over 365 days ago', () => {
    renderAt("2026-11-07T02:00:00+07:00", "2025-11-01");
    expect(screen.getByText(/hơn 1 năm/)).toBeTruthy();
  });

  test('shows "1 ngày" at 00:30 UTC+7 for an item worn yesterday', () => {
    renderAt("2026-11-07T00:30:00+07:00", "2026-11-06");
    expect(screen.getByText(/1 ngày/)).toBeTruthy();
  });
});

describe("ItemCard never-worn", () => {
  test("never-worn item shows chưa mặc", () => {
    const { container } = render(
      <ItemCard
        item={makeItem({ wearCount: 0, lastWorn: "" })}
        age={ageInDays}
        onClick={() => {}}
      />,
    );
    expect(container.querySelector(".wear-pill")?.textContent).toBe("👕 0× · chưa mặc");
  });
});

describe("ItemCard photo", () => {
  test("renders the photo lazily", () => {
    render(
      <ItemCard item={makeItem({ photo: "/api/photos/p" })} age={ageInDays} onClick={() => {}} />,
    );
    const img = screen.getByAltText("Áo");
    expect(img.getAttribute("src")).toBe("/api/photos/p");
    expect(img.getAttribute("loading")).toBe("lazy");
  });

  test("asks the loader for the thumb variant", async () => {
    const acquire = vi.fn(() => ({ promise: Promise.resolve("blob:x/1"), release: vi.fn() }));
    const loader: PhotoLoader = {
      handles: (s) => s.startsWith("/api/photos/"),
      acquire,
      clear: vi.fn(),
    };
    render(
      <PhotoLoaderContext.Provider value={loader}>
        <ItemCard item={makeItem({ photo: "/api/photos/p" })} age={ageInDays} onClick={() => {}} />
      </PhotoLoaderContext.Provider>,
    );
    await screen.findByAltText("Áo");
    expect(acquire).toHaveBeenCalledWith("/api/photos/p", "thumb");
  });

  test('img error shows the "Chưa có ảnh" placeholder', () => {
    render(
      <ItemCard item={makeItem({ photo: "/api/photos/p" })} age={ageInDays} onClick={() => {}} />,
    );
    expect(screen.queryByText("Chưa có ảnh")).toBeNull();
    fireEvent.error(screen.getByAltText("Áo"));
    expect(screen.getByText("Chưa có ảnh")).toBeTruthy();
  });
});

describe("ItemCard empty fields (UX review)", () => {
  test("hides an empty brand and an empty location instead of placeholder text", () => {
    render(<ItemCard item={makeItem()} age={ageInDays} onClick={() => {}} />);
    expect(screen.queryByText(/Không hãng/)).toBeNull();
    expect(screen.queryByText("Chưa có vị trí")).toBeNull();
    expect(document.querySelector(".card-info .location")).toBeNull();
    expect(document.querySelector(".card-info p")?.textContent).toBe("Áo");
  });

  test("shows brand and location when they are set", () => {
    render(
      <ItemCard
        item={makeItem({ brand: "Ivy Moda", location: "Tủ 1" })}
        age={ageInDays}
        onClick={() => {}}
      />,
    );
    expect(screen.getByText("Áo · Ivy Moda")).toBeTruthy();
    expect(screen.getByText("Tủ 1")).toBeTruthy();
  });
});
