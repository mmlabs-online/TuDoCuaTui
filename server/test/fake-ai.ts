// Fakes for the paid AI routes (F-706.4, D45): no database and no real provider. In-memory shared-key store,
// credit ledger (reserve, commit, refund with replay) and spend meter (cap switch, settle log).

export const SHARED_KEY = "AIza-SHARED-SENTINEL-0123456789abcdef";

const PRICES: Record<string, number> = {
  photo_fill: 1,
  suggest: 3,
  sticker: 10,
  outfit_render: 13,
};

export function fakeAppKeys(
  opts: {
    key?: string | null;
    unreadable?: boolean;
    has?: boolean | Record<string, boolean>;
    /** Per provider (F-712.2): a key, null (not_configured) or "unreadable"; a provider not listed uses `key`. */
    keys?: Record<string, string | null | "unreadable">;
  } = {},
) {
  const calls: string[] = [];
  const hasCalls: string[] = [];
  return {
    calls,
    hasCalls,
    async has(provider: string) {
      hasCalls.push(provider);
      const h = opts.has ?? true;
      return typeof h === "boolean" ? h : (h[provider] ?? false);
    },
    async open(provider: string) {
      calls.push(provider);
      const per = opts.keys && Object.hasOwn(opts.keys, provider) ? opts.keys[provider] : undefined;
      if (per === "unreadable") return { ok: false as const, status: 409, code: "key_unreadable" };
      if (per === null) return { ok: false as const, status: 409, code: "not_configured" };
      if (typeof per === "string") return { ok: true as const, key: per };
      if (opts.unreadable) return { ok: false as const, status: 409, code: "key_unreadable" };
      const key = opts.key === undefined ? SHARED_KEY : opts.key;
      if (key === null) return { ok: false as const, status: 409, code: "not_configured" };
      return { ok: true as const, key };
    },
  };
}

export interface FakeOp {
  opKey: string;
  kind: string;
  state: "reserved" | "committed" | "refunded";
  expired: boolean;
  requestHash: string | null;
  result: unknown;
  errorCode: string | null;
}

export function fakeCredits(
  opts: {
    balance?: number;
    welcomePending?: boolean;
    monthly?: number;
    lasting?: number;
    welcome?: "approved" | "pending";
    extra?: Record<string, unknown>;
    fail?: Error;
  } = {},
) {
  const ops = new Map<string, FakeOp>();
  const paid = new Map<string, number>();
  const log: string[] = [];
  const state = { balance: opts.balance ?? 10, lastPrice: undefined as number | undefined };
  const key = (u: string, k: string) => `${u}:${k}`;
  return {
    state,
    ops,
    log,
    async balance(userId: string) {
      log.push(`balance:${userId}`);
      if (opts.fail) throw opts.fail;
      const monthly = opts.monthly ?? 60;
      const lasting = opts.lasting ?? 300;
      return {
        period: "2026-11",
        monthly,
        lasting,
        total: monthly + lasting,
        welcome: opts.welcome ?? ("approved" as "approved" | "pending"),
        welcomePending: opts.welcome === "pending",
        ...opts.extra,
      };
    },
    async reserve(userId: string, opKey: string, kind: string, priceArg?: number) {
      log.push(`reserve:${kind}`);
      state.lastPrice = priceArg;
      const existing = ops.get(key(userId, opKey));
      if (existing) {
        return existing.kind === kind
          ? { status: "replay" as const, op: existing }
          : { status: "op_key_mismatch" as const };
      }
      const price = priceArg ?? PRICES[kind];
      if (state.balance < price) {
        return {
          status: opts.welcomePending ? ("welcome_pending" as const) : ("insufficient" as const),
        };
      }
      state.balance -= price;
      paid.set(key(userId, opKey), price);
      const op: FakeOp = {
        opKey,
        kind,
        state: "reserved",
        expired: false,
        requestHash: null,
        result: null,
        errorCode: null,
      };
      ops.set(key(userId, opKey), op);
      return { status: "reserved" as const, op };
    },
    async commit(
      userId: string,
      opKey: string,
      data: { requestHash?: string; result?: unknown } = {},
    ) {
      log.push("commit");
      const op = ops.get(key(userId, opKey));
      if (!op) return { status: "not_found" as const };
      if (op.state !== "reserved") return { status: "noop" as const, op };
      op.state = "committed";
      op.requestHash = data.requestHash ?? null;
      op.result = data.result ?? null;
      return { status: "committed" as const, op };
    },
    async refund(userId: string, opKey: string, data: { errorCode?: string } = {}) {
      log.push("refund");
      const op = ops.get(key(userId, opKey));
      if (!op) return { status: "not_found" as const };
      if (op.state !== "reserved") return { status: "noop" as const, op };
      op.state = "refunded";
      op.errorCode = data.errorCode ?? null;
      state.balance += paid.get(key(userId, opKey)) ?? PRICES[op.kind];
      return { status: "refunded" as const, op };
    },
  };
}

export function fakeSpend(
  opts: {
    cap?: boolean;
    unpriced?: boolean;
    capReached?: boolean | Record<string, boolean>;
    /** Answer cap_reached on the Nth reserve only (F-712.2). */
    capOn?: number;
  } = {},
) {
  const state = {
    cap: opts.cap ?? false,
    unpriced: opts.unpriced ?? false,
    capReached: opts.capReached ?? false,
  };
  const capChecks: { provider: string; model: string; kind?: string }[] = [];
  const reserves: { provider: string; model: string; kind: string }[] = [];
  const settles: { spendId: string; outcome: string }[] = [];
  return {
    state,
    reserves,
    settles,
    capChecks,
    async capReached(p: { provider: string; model: string; kind?: string }) {
      capChecks.push(p);
      const c = state.capReached;
      return typeof c === "boolean" ? c : (c[p.provider] ?? false);
    },
    async reserve(p: { provider: string; model: string; kind: string }) {
      reserves.push(p);
      if (state.unpriced) return { status: "unpriced" as const };
      if (state.cap || opts.capOn === reserves.length) {
        return {
          status: "cap_reached" as const,
          spentMicroUsd: 0,
          capMicroUsd: 0,
          period: "2026-11",
        };
      }
      return {
        status: "reserved" as const,
        spendId: `00000000-0000-4000-8000-${String(reserves.length).padStart(12, "0")}`,
        estimateMicroUsd: 1,
        period: "2026-11",
      };
    },
    async settle(spendId: string, outcome: string) {
      settles.push({ spendId, outcome });
      return { status: "charged" as const };
    },
    async status() {
      return {
        period: "2026-11",
        capMicroUsd: 0,
        spentMicroUsd: 0,
        remainingMicroUsd: 0,
        priceVersion: "test",
      };
    },
  };
}

interface CacheKey {
  day: string;
  fingerprint: string;
  occasion: string;
  weatherBucket: string;
}

/** In-memory suggest_cache (F-707.3): rows keyed by user and key parts, with get / put logs. */
export function fakeSuggestCache(opts: { failPut?: boolean; failGet?: boolean } = {}) {
  const rows = new Map<string, unknown>();
  const gets: { userId: string; key: CacheKey }[] = [];
  const puts: { userId: string; key: CacheKey }[] = [];
  const id = (userId: string, k: CacheKey) =>
    JSON.stringify([userId, k.day, k.fingerprint, k.occasion, k.weatherBucket]);
  return {
    rows,
    gets,
    puts,
    flags: opts,
    id,
    async get(userId: string, key: CacheKey) {
      gets.push({ userId, key });
      if (opts.failGet) throw new Error("cache read down");
      return rows.has(id(userId, key)) ? structuredClone(rows.get(id(userId, key))) : null;
    },
    async put(userId: string, key: CacheKey, result: unknown) {
      puts.push({ userId, key });
      if (opts.failPut) throw new Error("cache write down");
      rows.set(id(userId, key), structuredClone(result));
    },
  };
}
