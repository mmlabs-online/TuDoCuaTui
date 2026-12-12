// @vitest-environment node
import { describe, expect, it } from "vitest";
import { imageDimensions as browserDimensions } from "../../src/data/imageHeader.js";
import { imageDimensions } from "./imageHeader.js";

const bytes = (...parts: (number | string | ArrayLike<number>)[]) =>
  new Uint8Array(
    parts.flatMap((p) =>
      typeof p === "number"
        ? [p]
        : typeof p === "string"
          ? [...p].map((c) => c.charCodeAt(0))
          : Array.from(p),
    ),
  );
const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const u24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
const pad = (n: number) => new Array(n).fill(0);
const sof = (marker: number, w: number, h: number) =>
  bytes(0xff, marker, be16(17), 8, be16(h), be16(w), 3, pad(9));
const riff = (chunk: number[]) => bytes("RIFF", le32(chunk.length + 4), "WEBP", chunk);

const fixtures = {
  sof0: bytes(0xff, 0xd8, sof(0xc0, 1024, 1536)),
  sof2: bytes(0xff, 0xd8, 0xff, 0xe0, be16(6), pad(4), sof(0xc2, 800, 600)),
  vp8: riff([...bytes("VP8 ", le32(10), pad(3), 0x9d, 0x01, 0x2a, 0x00, 0x04, 0x00, 0x06)]),
  vp8l: riff([...bytes("VP8L", le32(5), 0x2f), ...le32(1023 | (1535 << 14))]),
  vp8x: riff([...bytes("VP8X", le32(10), pad(4), u24(1023), u24(1535))]),
};

describe("imageDimensions (server)", () => {
  it("reads JPEG SOF0/SOF2 and WebP VP8, VP8L, VP8X", () => {
    expect(imageDimensions(fixtures.sof0)).toEqual({ width: 1024, height: 1536 });
    expect(imageDimensions(fixtures.sof2)).toEqual({ width: 800, height: 600 });
    expect(imageDimensions(fixtures.vp8)).toEqual({ width: 1024, height: 1536 });
    expect(imageDimensions(fixtures.vp8l)).toEqual({ width: 1024, height: 1536 });
    expect(imageDimensions(fixtures.vp8x)).toEqual({ width: 1024, height: 1536 });
  });

  it("truncated, garbage, empty and PNG input -> null without throwing", () => {
    expect(imageDimensions(new Uint8Array())).toBeNull();
    expect(imageDimensions(bytes("hello world, not an image"))).toBeNull();
    expect(imageDimensions(fixtures.vp8x.slice(0, 26))).toBeNull();
    expect(imageDimensions(fixtures.sof0.slice(0, 8))).toBeNull();
    expect(imageDimensions(bytes(0x89, "PNG\r\n", 0x1a, 0x0a, pad(30)))).toBeNull();
    expect(imageDimensions(bytes(0xff, 0xd8, 0xff, 0xda, be16(8), pad(20)))).toBeNull();
  });

  it("gives the same result as src/data/imageHeader.ts on the JPEG and WebP fixtures", () => {
    for (const f of Object.values(fixtures)) {
      expect(imageDimensions(f)).toEqual(browserDimensions(f));
    }
  });
});
