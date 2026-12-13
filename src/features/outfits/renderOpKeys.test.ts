import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { AiSettingsError } from "@/data/aiSettings";
import type { AiErrorCode } from "@/shared/ai/errors";
import {
  createRenderOpKeys,
  renderFingerprint,
  renderOutcome,
  RENDER_OPS_KEY,
  RENDER_OP_TTL_MS,
} from "./renderOpKeys";

const digest = async (s: string) => createHash("sha256").update(s).digest("hex");
const fpOf = (n: number) => n.toString(16).padStart(64, "0");

function setup(start = 1_000_000) {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
  let t = start;
  let n = 0;
  const deps = { storage: () => storage, uuid: () => `key-${++n}`, now: () => t };
  return {
    data,
    deps,
    store: createRenderOpKeys(deps),
    advance: (ms: number) => (t += ms),
    stored: () =>
      JSON.parse(data.get(RENDER_OPS_KEY) ?? "[]") as {
        fp: string;
        key: string;
        createdAt: number;
      }[],
  };
}

describe("renderFingerprint", () => {
  const base = { itemIds: ["b", "a"], characterId: "nu", redraw: false };

  it("is 64 hex chars, order-independent, contains no id", async () => {
    const fp = await renderFingerprint(base, digest);
    expect(fp).toMatch(/^[0-9a-f]{64}$/);
    expect(await renderFingerprint({ ...base, itemIds: ["a", "b"] }, digest)).toBe(fp);
  });

  it("differs for character, redraw and item set", async () => {
    const fp = await renderFingerprint(base, digest);
    expect(await renderFingerprint({ ...base, characterId: "nam" }, digest)).not.toBe(fp);
    expect(await renderFingerprint({ ...base, redraw: true }, digest)).not.toBe(fp);
    expect(await renderFingerprint({ ...base, itemIds: ["a", "c"] }, digest)).not.toBe(fp);
  });

  it("uses WebCrypto by default and matches node's sha256", async () => {
    const fp = await renderFingerprint(base);
    expect(fp).toBe(await renderFingerprint(base, digest));
  });
});

describe("keyFor / settle", () => {
  it("mints once per fp; another fp gets another key", () => {
    const { store } = setup();
    const a = store.keyFor(fpOf(1));
    expect(store.keyFor(fpOf(1))).toBe(a);
    expect(store.keyFor(fpOf(2))).not.toBe(a);
  });

  it("persists at mint: a new store over the same storage returns the same key", () => {
    const { store, deps } = setup();
    const a = store.keyFor(fpOf(1));
    expect(createRenderOpKeys(deps).keyFor(fpOf(1))).toBe(a);
  });

  it("unknown keeps the key; definitive mints a new one next time", () => {
    const { store } = setup();
    const a = store.keyFor(fpOf(1));
    store.settle(fpOf(1), "unknown");
    expect(store.keyFor(fpOf(1))).toBe(a);
    store.settle(fpOf(1), "definitive");
    expect(store.keyFor(fpOf(1))).not.toBe(a);
  });

  it("expires at 15 min, keeps at 15 min - 1 ms, drops future-dated entries", () => {
    const s = setup();
    const a = s.store.keyFor(fpOf(1));
    s.advance(RENDER_OP_TTL_MS - 1);
    expect(s.store.keyFor(fpOf(1))).toBe(a);
    s.advance(1);
    expect(s.store.keyFor(fpOf(1))).not.toBe(a);
    s.data.set(
      RENDER_OPS_KEY,
      JSON.stringify([{ fp: fpOf(3), key: "future", createdAt: 9_999_999_999 }]),
    );
    expect(s.store.keyFor(fpOf(3))).not.toBe("future");
  });

  it("the 11th fp evicts the oldest; storage never holds more than 10", () => {
    const s = setup();
    const first = s.store.keyFor(fpOf(1));
    for (let i = 2; i <= 11; i++) {
      s.advance(1);
      s.store.keyFor(fpOf(i));
    }
    expect(s.stored()).toHaveLength(10);
    expect(s.stored().some((e) => e.fp === fpOf(1))).toBe(false);
    expect(s.store.keyFor(fpOf(1))).not.toBe(first);
    expect(s.stored()).toHaveLength(10);
  });

  it("stores only fp, key and createdAt", () => {
    const s = setup();
    s.store.keyFor(fpOf(1));
    expect(Object.keys(s.stored()[0]).sort()).toEqual(["createdAt", "fp", "key"]);
  });

  it("ignores and overwrites corrupt JSON, a non-array and bad entries", () => {
    const s = setup();
    s.data.set(RENDER_OPS_KEY, "{not json");
    const a = s.store.keyFor(fpOf(1));
    expect(s.stored()).toHaveLength(1);
    s.data.set(RENDER_OPS_KEY, JSON.stringify({ fp: fpOf(1) }));
    expect(s.store.keyFor(fpOf(1))).not.toBe(a);
    s.data.set(
      RENDER_OPS_KEY,
      JSON.stringify([
        { fp: fpOf(1), createdAt: 1_000_000 },
        { fp: "zz", key: "k", createdAt: 1_000_000 },
        { fp: fpOf(1), key: "k", createdAt: "x" },
      ]),
    );
    expect(s.store.keyFor(fpOf(1))).toMatch(/^key-/);
    expect(s.stored()).toHaveLength(1);
  });

  it("blocked storage keeps keys stable in memory and settle works", () => {
    const boom = () => {
      throw new Error("blocked");
    };
    for (const storage of [
      () => ({ getItem: boom, setItem: boom }),
      () => {
        throw new Error("blocked");
      },
    ]) {
      let n = 0;
      const store = createRenderOpKeys({ storage, uuid: () => `m-${++n}`, now: () => 5 });
      const a = store.keyFor(fpOf(1));
      expect(store.keyFor(fpOf(1))).toBe(a);
      store.settle(fpOf(1), "unknown");
      expect(store.keyFor(fpOf(1))).toBe(a);
      store.settle(fpOf(1), "definitive");
      expect(store.keyFor(fpOf(1))).not.toBe(a);
    }
  });
});

describe("write fails but read works", () => {
  const boom = () => {
    throw new Error("blocked");
  };
  const check = (storage: () => { getItem: (k: string) => string | null; setItem: () => void }) => {
    let n = 0;
    const store = createRenderOpKeys({ storage, uuid: () => `w-${++n}`, now: () => 5 });
    const a = store.keyFor(fpOf(1));
    expect(store.keyFor(fpOf(1))).toBe(a);
    store.settle(fpOf(1), "unknown");
    expect(store.keyFor(fpOf(1))).toBe(a);
    store.settle(fpOf(1), "definitive");
    expect(store.keyFor(fpOf(1))).not.toBe(a);
  };

  it("getItem returns null, setItem throws", () => {
    check(() => ({ getItem: () => null, setItem: boom }));
  });

  it("getItem returns an old list, setItem throws", () => {
    const old = JSON.stringify([{ fp: fpOf(2), key: "old", createdAt: 1 }]);
    check(() => ({ getItem: () => old, setItem: boom }));
  });
});

describe("renderOutcome", () => {
  const e = (status: number, code: AiErrorCode) => new AiSettingsError(status, code);

  it("unknown for network, abort, foreign errors and timeouts / server faults", () => {
    expect(renderOutcome(e(0, "network"))).toBe("unknown");
    expect(renderOutcome(new DOMException("x", "AbortError"))).toBe("unknown");
    expect(renderOutcome(new Error("x"))).toBe("unknown");
    expect(renderOutcome(e(408, "request_timeout"))).toBe("unknown");
    expect(renderOutcome(e(500, "internal"))).toBe("unknown");
    expect(renderOutcome(e(200, "internal"))).toBe("unknown");
    expect(renderOutcome(e(503, "ai_busy"))).toBe("unknown");
    expect(renderOutcome(e(503, "db_unavailable"))).toBe("unknown");
    expect(renderOutcome(e(503, "server_misconfigured"))).toBe("unknown");
    expect(renderOutcome(e(504, "internal"))).toBe("unknown");
  });

  it("definitive for answered and refunded errors", () => {
    const cases: [number, AiErrorCode][] = [
      [402, "credits_exhausted"],
      [402, "welcome_pending"],
      [429, "rate_limited"],
      [400, "bad_request"],
      [404, "bad_request"],
      [409, "not_configured"],
      [401, "unauthorized"],
      [502, "provider_unavailable"],
      [502, "provider_bad_response"],
      [503, "ai_cap_reached"],
    ];
    for (const [status, code] of cases) expect(renderOutcome(e(status, code))).toBe("definitive");
  });
});
