import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { PhotoLoader } from "@/data/photoUrls";
import { PhotoLoaderContext } from "@/data/usePhotoUrl";
import type { Item } from "@/types/item";
import { OUTFITS_COPY } from "./copy";
import { OutfitCollage } from "./OutfitCollage";

afterEach(cleanup);

const API = "/api/photos/11111111-1111-4111-8111-111111111111";
const mk = (category: string, over: Partial<Item> = {}) =>
  ({ id: category, name: `${category} của tôi`, category, photo: "", ...over }) as Item;
const tiles = () => [...document.querySelectorAll(".outfit-collage-tile")];
const glyph = () => document.querySelector(".outfit-collage-glyph")?.textContent;
const noPhoto = OUTFITS_COPY.collage.noPhoto;

test("tiles follow the layer order", () => {
  render(
    <OutfitCollage
      pieces={[mk("Phụ kiện"), mk("Giày/dép"), mk("Quần/váy"), mk("Khoác"), mk("Áo")]}
    />,
  );
  expect(tiles().map((t) => t.querySelector(".outfit-collage-name")?.textContent)).toEqual(
    ["Áo", "Quần/váy", "Khoác", "Giày/dép", "Phụ kiện"].map((c) => `${c} của tôi`),
  );
});

test("loads photos through the photo loader", async () => {
  const acquire = vi.fn(() => ({ promise: Promise.resolve("blob:x/1"), release: vi.fn() }));
  const loader: PhotoLoader = {
    handles: (s) => s.startsWith("/api/photos/"),
    acquire,
    clear: vi.fn(),
  };
  render(
    <PhotoLoaderContext.Provider value={loader}>
      <OutfitCollage pieces={[mk("Đầm", { photo: API })]} />
    </PhotoLoaderContext.Provider>,
  );
  const img = await screen.findByAltText("Đầm của tôi");
  expect(img.getAttribute("src")).toBe("blob:x/1");
  expect(acquire).toHaveBeenCalledWith(API, "thumb");
});

test("no photo", () => {
  render(<OutfitCollage pieces={[mk("Đầm")]} />);
  expect(glyph()).toBe("❀");
  expect(screen.getByText("Đầm của tôi")).toBeTruthy();
  expect(screen.getByText(noPhoto)).toBeTruthy();
  expect(document.querySelector("img")).toBeNull();
  cleanup();
  render(<OutfitCollage pieces={[mk("Đầm", { name: "" })]} />);
  expect(screen.getByText("Đầm")).toBeTruthy();
});

test("failed photo", () => {
  render(<OutfitCollage pieces={[mk("Đầm", { photo: "/broken.jpg" })]} />);
  fireEvent.error(screen.getByAltText("Đầm của tôi"));
  expect(glyph()).toBe("❀");
  expect(screen.getByText("Đầm của tôi")).toBeTruthy();
  expect(screen.queryByText(noPhoto)).toBeNull();
  expect(document.querySelector("img")).toBeNull();
});
