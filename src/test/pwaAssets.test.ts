// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { THEME_COLORS } from "../lib/theme";

const root = path.resolve(__dirname, "../..");
const publicFile = (p: string) => path.join(root, "public", p);
const manifest = JSON.parse(fs.readFileSync(publicFile("manifest.webmanifest"), "utf8"));

/** Width and height from the IHDR chunk, after checking the PNG signature. */
function pngSize(p: string): string {
  const buf = fs.readFileSync(publicFile(p));
  expect(buf.subarray(0, 8).toString("hex"), p).toBe("89504e470d0a1a0a");
  return `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
}

describe("web app manifest", () => {
  it("has the install fields", () => {
    expect(manifest).toMatchObject({
      id: "/",
      start_url: "/",
      scope: "/",
      name: "Tủ đồ của tôi",
      short_name: "Tủ đồ",
      lang: "vi",
      display: "standalone",
    });
  });

  it("lists 192, 512 and maskable icons, and every file exists with its declared size", () => {
    expect(
      manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes} ${i.purpose}`),
    ).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);
    for (const icon of manifest.icons) {
      expect(icon.type).toBe("image/png");
      expect(pngSize(icon.src)).toBe(icon.sizes);
    }
  });

  it.each([
    ["/icons/apple-touch-icon.png", "180x180"],
    ["/favicon.png", "96x96"],
  ])("%s is a %s PNG", (file, size) => {
    expect(pngSize(file)).toBe(size);
  });

  it("uses the light theme colour, like the theme-color meta", () => {
    const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
    expect(manifest.theme_color).toBe(THEME_COLORS.light);
    expect(manifest.background_color).toBe(THEME_COLORS.light);
    expect(html).toContain(`<meta name="theme-color" content="${THEME_COLORS.light}" />`);
  });
});
