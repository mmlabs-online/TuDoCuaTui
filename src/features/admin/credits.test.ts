import { describe, expect, it } from "vitest";

import { newRequestKey, normalizeUserId, parseAmount, shortId } from "./credits";

const ID = "0b9d3c52-7a4e-4f0b-8c1d-2e6f9a1b3c4d";

describe("parseAmount", () => {
  it("accepts whole numbers 1..100000, trimmed", () => {
    expect(parseAmount("300")).toBe(300);
    expect(parseAmount(" 40 ")).toBe(40);
    expect(parseAmount("100000")).toBe(100000);
  });
  it("rejects everything else", () => {
    for (const raw of ["", "0", "100001", "1.5", "1e3", "+1", "-5", "０１", "12a"]) {
      expect(parseAmount(raw), raw).toBeNull();
    }
  });
});

describe("normalizeUserId", () => {
  it("trims and lowercases pasted input", () => {
    expect(normalizeUserId(`  ${ID.toUpperCase()}\n`)).toBe(ID);
  });
  it("rejects nil, short, hyphenless and empty values", () => {
    expect(normalizeUserId("00000000-0000-0000-0000-000000000000")).toBeNull();
    expect(normalizeUserId("0b9d3c52")).toBeNull();
    expect(normalizeUserId(ID.replaceAll("-", ""))).toBeNull();
    expect(normalizeUserId("")).toBeNull();
  });
});

describe("newRequestKey", () => {
  it("matches the server key pattern and differs per call", () => {
    const a = newRequestKey();
    expect(a).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    expect(newRequestKey()).not.toBe(a);
  });
});

describe("shortId", () => {
  it("keeps the first 8 characters plus an ellipsis", () => {
    expect(shortId(ID)).toBe("0b9d3c52…");
    expect(shortId("abc")).toBe("abc");
  });
});
