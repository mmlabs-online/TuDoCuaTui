import { describe, expect, it } from "vitest";
import {
  parseAiConfigBody,
  parseAuditQuery,
  parseManualGrantBody,
  parseSettingsBody,
  parseUserIdParam,
} from "./adminValidate.js";

describe("parseSettingsBody", () => {
  it("accepts {welcomeAmount, monthlyAmount} integers 1..100000", () => {
    expect(parseSettingsBody({ welcomeAmount: 300, monthlyAmount: 60 })).toEqual({
      ok: true,
      value: { welcomeAmount: 300, monthlyAmount: 60 },
    });
    expect(parseSettingsBody({ welcomeAmount: 1, monthlyAmount: 100000 }).ok).toBe(true);
  });

  it("rejects extra keys, missing keys, 0, 100001, 1.5, strings, null, arrays and a __proto__ key", () => {
    const bad = (b: unknown) => parseSettingsBody(b).ok;
    expect(bad({ welcomeAmount: 3, monthlyAmount: 6, extra: 1 })).toBe(false);
    expect(bad({ welcomeAmount: 3 })).toBe(false);
    expect(bad({ welcomeAmount: 0, monthlyAmount: 6 })).toBe(false);
    expect(bad({ welcomeAmount: 3, monthlyAmount: 100001 })).toBe(false);
    expect(bad({ welcomeAmount: 1.5, monthlyAmount: 6 })).toBe(false);
    expect(bad({ welcomeAmount: "300", monthlyAmount: 6 })).toBe(false);
    expect(bad(null)).toBe(false);
    expect(bad([300, 60])).toBe(false);
    expect(bad(JSON.parse(`{"welcomeAmount":3,"monthlyAmount":6,"__proto__":{}}`))).toBe(false);
    expect(parseSettingsBody({ welcomeAmount: 0, monthlyAmount: 6 })).toEqual({
      ok: false,
      field: "welcomeAmount",
      reason: "amountInvalid",
    });
  });
});

describe("parseManualGrantBody", () => {
  it("accepts {amount, requestKey}", () => {
    expect(parseManualGrantBody({ amount: 50, requestKey: "a_B-1" })).toEqual({
      ok: true,
      value: { amount: 50, requestKey: "a_B-1" },
    });
    expect(parseManualGrantBody({ amount: 1, requestKey: "x".repeat(128) }).ok).toBe(true);
  });

  it("rejects a bad amount, an empty or 129-char key, a key with space, đ or /, and extra keys", () => {
    const bad = (b: unknown) => parseManualGrantBody(b).ok;
    expect(bad({ amount: 0, requestKey: "k" })).toBe(false);
    expect(bad({ amount: 2.5, requestKey: "k" })).toBe(false);
    expect(bad({ amount: 5, requestKey: "" })).toBe(false);
    expect(bad({ amount: 5, requestKey: "x".repeat(129) })).toBe(false);
    expect(bad({ amount: 5, requestKey: "a b" })).toBe(false);
    expect(bad({ amount: 5, requestKey: "đ" })).toBe(false);
    expect(bad({ amount: 5, requestKey: "a/b" })).toBe(false);
    expect(bad({ amount: 5, requestKey: 7 })).toBe(false);
    expect(bad({ amount: 5, requestKey: "k", userId: "x" })).toBe(false);
    expect(bad({ amount: 5 })).toBe(false);
  });
});

describe("parseUserIdParam", () => {
  it("accepts a canonical lowercase UUID only", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(parseUserIdParam(id)).toBe(id);
    expect(parseUserIdParam("AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA")).toBeNull();
    expect(parseUserIdParam("00000000-0000-0000-0000-000000000000")).toBeNull();
    expect(parseUserIdParam("%2e%2e")).toBeNull();
    expect(parseUserIdParam("")).toBeNull();
    expect(parseUserIdParam(undefined)).toBeNull();
  });
});

describe("parseAuditQuery", () => {
  it("empty query gives the defaults", () => {
    expect(parseAuditQuery("")).toEqual({ ok: true, value: { before: null, limit: 20 } });
  });

  it("accepts before and limit", () => {
    expect(parseAuditQuery("before=123&limit=50")).toEqual({
      ok: true,
      value: { before: "123", limit: 50 },
    });
    expect(parseAuditQuery("limit=1")).toEqual({ ok: true, value: { before: null, limit: 1 } });
  });

  it("rejects bad before, bad limit, duplicate and unknown keys", () => {
    for (const q of [
      "before=0",
      "before=01",
      "before=-1",
      "before=abc",
      "before=1234567890123456789",
      "before=",
      "limit=0",
      "limit=51",
      "limit=2.5",
      "limit=",
      "limit=007",
      "limit=1&limit=2",
      "before=1&before=2",
      "page=2",
    ]) {
      expect(parseAuditQuery(q).ok, q).toBe(false);
    }
  });
});

describe("parseAiConfigBody", () => {
  const ok = () => ({
    prices: { photo_fill: 1, suggest: 2, outfit_render: 13 },
    capMicroUsd: 5_000_000,
    tryOnEnabled: false,
  });
  const bad = (field: string, reason: string) => ({ ok: false, field, reason });

  it("valid body gives the value; non-object, array, null, missing/extra top key, bad prices object give body/shape", () => {
    expect(parseAiConfigBody(ok())).toEqual({ ok: true, value: ok() });
    for (const b of [
      null,
      "x",
      [],
      {},
      { ...ok(), extra: 1 },
      { prices: ok().prices, capMicroUsd: 1 },
      { ...ok(), prices: null },
      { ...ok(), prices: [] },
      { ...ok(), prices: { photo_fill: 1, suggest: 1 } },
      { ...ok(), prices: { ...ok().prices, extra: 1 } },
    ]) {
      expect(parseAiConfigBody(b)).toEqual(bad("body", "shape"));
    }
  });

  it("each price -1, 101, 1.5, '1', null is prices.<kind>/priceInvalid, in order; 0 and 100 accepted", () => {
    for (const kind of ["photo_fill", "suggest", "outfit_render"] as const) {
      for (const v of [-1, 101, 1.5, "1", null]) {
        const b = ok();
        (b.prices as Record<string, unknown>)[kind] = v;
        expect(parseAiConfigBody(b)).toEqual(bad(`prices.${kind}`, "priceInvalid"));
      }
      for (const v of [0, 100]) {
        const b = ok();
        b.prices[kind] = v;
        expect(parseAiConfigBody(b).ok).toBe(true);
      }
    }
    const two = { ...ok(), prices: { photo_fill: 1, suggest: -1, outfit_render: -1 } };
    expect(parseAiConfigBody(two)).toEqual(bad("prices.suggest", "priceInvalid"));
  });

  it("cap -1, 20000001, 0.5, '0', null is capInvalid; 0 and 20000000 accepted; tryOnEnabled 'true', 1, null is flagInvalid", () => {
    for (const v of [-1, 20_000_001, 0.5, "0", null]) {
      expect(parseAiConfigBody({ ...ok(), capMicroUsd: v })).toEqual(
        bad("capMicroUsd", "capInvalid"),
      );
    }
    for (const v of [0, 20_000_000]) {
      expect(parseAiConfigBody({ ...ok(), capMicroUsd: v }).ok).toBe(true);
    }
    for (const v of ["true", 1, null]) {
      expect(parseAiConfigBody({ ...ok(), tryOnEnabled: v })).toEqual(
        bad("tryOnEnabled", "flagInvalid"),
      );
    }
  });
});
