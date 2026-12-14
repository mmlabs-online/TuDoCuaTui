import { isTryOnCharacterId } from "@/constants/characters";
import { isAdminKeyProvider, type AdminKeyProvider } from "@/features/admin/adminProviders";
import { isServerErrorCode, type AiServerErrorCode } from "@/shared/ai/errors";
import { ApiError } from "./apiErrors";
import { createAuthedFetch, type AuthOptions } from "./authFetch";

type FetchFn = typeof fetch;

/** Codes only the admin routes add; the shared AI list is mirrored by the server and stays untouched. */
export const ADMIN_ERROR_CODES = [
  "forbidden",
  "not_found",
  "invalid_input",
  "unknown_user",
  "grant_key_mismatch",
  "conflict",
  "photos_unavailable",
  "character_store_failed",
  "account_protected",
  "confirm_mismatch",
  "deletion_too_late",
] as const;
export type AdminErrorCode = AiServerErrorCode | (typeof ADMIN_ERROR_CODES)[number] | "network";

const isAdminOnlyCode = (v: unknown): v is (typeof ADMIN_ERROR_CODES)[number] =>
  typeof v === "string" && (ADMIN_ERROR_CODES as readonly string[]).includes(v);

export class AiAdminError extends Error {
  constructor(
    public status: number,
    public code: AdminErrorCode,
    public requestId?: string,
    /** From a 400 `invalid_input`: which field and why (strings only; never shown raw). */
    public field?: string,
    public reason?: string,
  ) {
    super(code);
    this.name = "AiAdminError";
  }
}

export type AdminRole = "owner" | "admin" | "user";
export interface AdminMe {
  id: string;
  email: string | null;
  role: AdminRole;
}
export interface AdminKeyInfo {
  provider: AdminKeyProvider;
  keyHint: string;
  updatedAt: string;
}
export interface AdminSpend {
  period: string;
  capMicroUsd: number;
  spentMicroUsd: number;
  remainingMicroUsd: number;
}

export type AiPriceKind = "photo_fill" | "suggest" | "outfit_render";
export const AI_PRICE_KINDS: readonly AiPriceKind[] = ["photo_fill", "suggest", "outfit_render"];
export interface AiConfigInput {
  prices: Record<AiPriceKind, number>;
  capMicroUsd: number;
  tryOnEnabled: boolean;
}
export interface AiConfigView extends AiConfigInput {
  capCeilingMicroUsd: number;
  priceMax: number;
  updatedAt: string;
  canRaiseCap: boolean;
}

export interface AdminGrantSettings {
  welcomeAmount: number;
  monthlyAmount: number;
  updatedAt: string;
}
export interface AdminPendingAccount {
  userId: string;
  amount: number;
  createdAt: string;
}
export interface AdminApproveResult {
  status: "approved" | "already_approved";
  amount: number;
}
export interface AdminGrantResult {
  amount: number;
  replay: boolean;
}

export interface AdminCharacter {
  id: string;
  version: number | null;
  ready: boolean;
  updatedAt: string | null;
}
export interface AdminCharacterResult {
  id: string;
  version: number;
  ready: true;
  updatedAt: string;
}

export interface AdminAuditEntry {
  id: string;
  createdAt: string;
  actorUserId: string;
  action: string;
  targetUserId: string | null;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
}
export interface AdminAuditPage {
  entries: AdminAuditEntry[];
  nextBefore: string | null;
}

export type AdminWelcomeState = "approved" | "pending" | "none";
export interface AdminAccount {
  userId: string;
  email: string | null;
  firstSeenOn: string;
  lastActiveOn: string | null;
  itemCount: number;
  photoCount: number;
  photoCap: number | null;
  renderCount: number;
  renderBytes: number;
  credits: { monthly: number; lasting: number; total: number };
  welcome: AdminWelcomeState;
  aiNoticeAccepted: boolean | null;
}
export interface AdminAccountPage {
  accounts: AdminAccount[];
  nextCursor: string | null;
}
export type AdminGrantBucket = "welcome" | "monthly" | "manual";
export interface AdminGrant {
  bucket: AdminGrantBucket;
  amount: number;
  period: string | null;
  approvedAt: string | null;
  createdAt: string;
}
export interface AdminAccountDetail {
  account: AdminAccount;
  grants: AdminGrant[];
}

export type DeletionProtected = "owner" | "self" | "admin";
export interface AdminDeletionJob {
  state: "scheduled" | "purging" | "done" | "cancelled";
  scheduledAt: string;
  purgeAfter: string;
  finishedAt: string | null;
}
/** What deleting one account would remove (counts only) and the current job. */
export interface AdminDeletionPreview {
  counts: { items: number; photos: number; renders: number; renderBytes: number };
  protected: DeletionProtected | null;
  /** The text the admin types to confirm: the stored email, else the full user id. */
  confirmIdentifier: string;
  deletion: AdminDeletionJob | null;
}
export interface AdminScheduleResult {
  purgeAfter: string;
  /** True when a job already existed (the request was repeated). */
  replay: boolean;
}
export interface AdminCancelResult {
  status: "cancelled" | "not_scheduled";
}

export interface AiAdminClient {
  me(): Promise<AdminMe>;
  listKeys(): Promise<AdminKeyInfo[]>;
  /** Returns the masked hint of the stored key. */
  putKey(provider: AdminKeyProvider, apiKey: string): Promise<string>;
  testKey(provider: AdminKeyProvider): Promise<void>;
  spend(): Promise<AdminSpend>;
  getGrantSettings(): Promise<AdminGrantSettings>;
  putGrantSettings(s: {
    welcomeAmount: number;
    monthlyAmount: number;
  }): Promise<AdminGrantSettings>;
  getAiConfig(): Promise<AiConfigView>;
  putAiConfig(input: AiConfigInput): Promise<AiConfigView>;
  listPending(): Promise<AdminPendingAccount[]>;
  approvePending(userId: string): Promise<AdminApproveResult>;
  addCredits(userId: string, amount: number, requestKey: string): Promise<AdminGrantResult>;
  listCharacters(): Promise<AdminCharacter[]>;
  /** Generates or regenerates the reference render (a paid provider call). Sends no body. */
  generateCharacter(id: string): Promise<AdminCharacterResult>;
  /** Latest first; pass the previous page's `nextBefore` to continue. */
  listAudit(before?: string): Promise<AdminAuditPage>;
  /** Most recently active first; pass the previous page's `nextCursor` to continue. */
  listAccounts(cursor?: string): Promise<AdminAccountPage>;
  /** Aggregates and grant history of one account; no content. */
  getAccount(userId: string): Promise<AdminAccountDetail>;
  getDeletion(userId: string): Promise<AdminDeletionPreview>;
  /** `confirm` is the typed identifier; the server checks it again. Repeating the call is a success (`replay`). */
  scheduleDeletion(userId: string, confirm: string): Promise<AdminScheduleResult>;
  /** 409 `deletion_too_late` when the purge has started. */
  cancelDeletion(userId: string): Promise<AdminCancelResult>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const bad = () => new AiAdminError(200, "internal");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const AUDIT_ID_RE = /^[1-9][0-9]{0,17}$/;
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

const isCount = (v: unknown): v is number => isInt(v) && v >= 0;
const CURSOR_RE = /^[A-Za-z0-9_-]{1,200}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Copies only the allow-listed fields; anything else malformed is `internal`. */
const toAdminAccount = (a: unknown): AdminAccount => {
  if (
    !isObj(a) ||
    typeof a.userId !== "string" ||
    !UUID_RE.test(a.userId) ||
    (a.email !== null && typeof a.email !== "string") ||
    typeof a.firstSeenOn !== "string" ||
    !DAY_RE.test(a.firstSeenOn) ||
    (a.lastActiveOn !== null &&
      !(typeof a.lastActiveOn === "string" && DAY_RE.test(a.lastActiveOn))) ||
    !isCount(a.itemCount) ||
    !isCount(a.photoCount) ||
    (a.photoCap !== null && !isCount(a.photoCap)) ||
    !isCount(a.renderCount) ||
    !isCount(a.renderBytes) ||
    !isObj(a.credits) ||
    !isCount(a.credits.monthly) ||
    !isCount(a.credits.lasting) ||
    !isCount(a.credits.total) ||
    (a.welcome !== "approved" && a.welcome !== "pending" && a.welcome !== "none") ||
    (a.aiNoticeAccepted !== null && typeof a.aiNoticeAccepted !== "boolean")
  )
    throw bad();
  return {
    userId: a.userId,
    email: a.email,
    firstSeenOn: a.firstSeenOn,
    lastActiveOn: a.lastActiveOn,
    itemCount: a.itemCount,
    photoCount: a.photoCount,
    photoCap: a.photoCap,
    renderCount: a.renderCount,
    renderBytes: a.renderBytes,
    credits: { monthly: a.credits.monthly, lasting: a.credits.lasting, total: a.credits.total },
    welcome: a.welcome,
    aiNoticeAccepted: a.aiNoticeAccepted,
  };
};

const toAdminGrant = (g: unknown): AdminGrant => {
  if (
    !isObj(g) ||
    (g.bucket !== "welcome" && g.bucket !== "monthly" && g.bucket !== "manual") ||
    !isInt(g.amount) ||
    (g.period !== null && typeof g.period !== "string") ||
    (g.approvedAt !== null && typeof g.approvedAt !== "string") ||
    typeof g.createdAt !== "string"
  )
    throw bad();
  return {
    bucket: g.bucket,
    amount: g.amount,
    period: g.period,
    approvedAt: g.approvedAt,
    createdAt: g.createdAt,
  };
};

const toSettings = (j: unknown): AdminGrantSettings => {
  if (
    !isObj(j) ||
    !isInt(j.welcomeAmount) ||
    !isInt(j.monthlyAmount) ||
    typeof j.updatedAt !== "string"
  )
    throw bad();
  return { welcomeAmount: j.welcomeAmount, monthlyAmount: j.monthlyAmount, updatedAt: j.updatedAt };
};

const toAiConfig = (j: unknown): AiConfigView => {
  if (
    !isObj(j) ||
    !isObj(j.prices) ||
    !AI_PRICE_KINDS.every((k) => isInt((j.prices as Record<string, unknown>)[k])) ||
    !isInt(j.capMicroUsd) ||
    !isInt(j.capCeilingMicroUsd) ||
    !isInt(j.priceMax) ||
    typeof j.tryOnEnabled !== "boolean" ||
    typeof j.updatedAt !== "string" ||
    typeof j.canRaiseCap !== "boolean"
  )
    throw bad();
  const p = j.prices as Record<AiPriceKind, number>;
  return {
    prices: { photo_fill: p.photo_fill, suggest: p.suggest, outfit_render: p.outfit_render },
    capMicroUsd: j.capMicroUsd,
    capCeilingMicroUsd: j.capCeilingMicroUsd,
    priceMax: j.priceMax,
    tryOnEnabled: j.tryOnEnabled,
    updatedAt: j.updatedAt,
    canRaiseCap: j.canRaiseCap,
  };
};

const DELETION_STATES = ["scheduled", "purging", "done", "cancelled"] as const;
const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

/** Copies only the allow-listed fields; anything else malformed is `internal`. */
const toDeletionPreview = (j: unknown): AdminDeletionPreview => {
  if (
    !isObj(j) ||
    !isObj(j.counts) ||
    !isCount(j.counts.items) ||
    !isCount(j.counts.photos) ||
    !isCount(j.counts.renders) ||
    !isCount(j.counts.renderBytes) ||
    (j.protected !== null &&
      j.protected !== "owner" &&
      j.protected !== "self" &&
      j.protected !== "admin") ||
    typeof j.confirmIdentifier !== "string" ||
    j.confirmIdentifier === ""
  )
    throw bad();
  let deletion: AdminDeletionJob | null = null;
  if (j.deletion !== null) {
    const d = j.deletion;
    if (
      !isObj(d) ||
      !(DELETION_STATES as readonly unknown[]).includes(d.state) ||
      !isIso(d.scheduledAt) ||
      !isIso(d.purgeAfter) ||
      (d.finishedAt !== null && !isIso(d.finishedAt))
    )
      throw bad();
    deletion = {
      state: d.state as AdminDeletionJob["state"],
      scheduledAt: d.scheduledAt,
      purgeAfter: d.purgeAfter,
      finishedAt: d.finishedAt,
    };
  }
  return {
    counts: {
      items: j.counts.items,
      photos: j.counts.photos,
      renders: j.counts.renders,
      renderBytes: j.counts.renderBytes,
    },
    protected: j.protected,
    confirmIdentifier: j.confirmIdentifier,
    deletion,
  };
};

/** Owner admin routes through the Node API. The key is only ever in the PUT body. */
export function createHttpAiAdmin(
  fetchFn: FetchFn = (...a) => fetch(...a),
  base = "/api",
  auth: AuthOptions = {},
): AiAdminClient {
  const authedFetch = createAuthedFetch({ fetchFn, ...auth });
  const call = async (method: string, path: string, body?: unknown): Promise<unknown> => {
    let res: Response;
    try {
      res = await authedFetch(`${base}${path}`, {
        method,
        headers: {
          Accept: "application/json",
          ...(body !== undefined && { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        credentials: "same-origin",
        redirect: "manual",
      });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) throw new AiAdminError(401, "unauthorized");
      throw new AiAdminError(0, "network");
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new AiAdminError(res.status, "internal");
    }
    if (!res.ok) {
      const e = isObj(json) && isObj(json.error) ? json.error : undefined;
      const requestId = typeof e?.requestId === "string" ? e.requestId : undefined;
      const code = e?.code;
      throw new AiAdminError(
        res.status,
        isServerErrorCode(code) || isAdminOnlyCode(code) ? code : "internal",
        requestId,
        typeof e?.field === "string" ? e.field : undefined,
        typeof e?.reason === "string" ? e.reason : undefined,
      );
    }
    return json;
  };
  const accountPath = (id: string) => {
    if (typeof id !== "string" || !UUID_RE.test(id) || id === NIL_UUID)
      throw new AiAdminError(400, "invalid_input");
    return `/admin/accounts/${id}`;
  };
  const keyPath = (provider: AdminKeyProvider) => {
    if (!isAdminKeyProvider(provider)) throw new AiAdminError(400, "invalid_provider");
    return `/admin/ai-keys/${provider}`;
  };
  const userPath = (area: "pending" | "users", id: string) => {
    if (typeof id !== "string" || !UUID_RE.test(id) || id === NIL_UUID)
      throw new AiAdminError(400, "invalid_input");
    return `/admin/credits/${area}/${id}`;
  };

  return {
    me: async () => {
      const j = await call("GET", "/auth/me");
      if (
        !isObj(j) ||
        typeof j.id !== "string" ||
        (j.email !== null && typeof j.email !== "string") ||
        (j.role !== "owner" && j.role !== "admin" && j.role !== "user")
      )
        throw bad();
      return { id: j.id, email: j.email, role: j.role };
    },
    listKeys: async () => {
      const j = await call("GET", "/admin/ai-keys");
      if (!isObj(j) || !Array.isArray(j.keys)) throw bad();
      return j.keys.map((k: unknown) => {
        if (
          !isObj(k) ||
          !isAdminKeyProvider(k.provider) ||
          typeof k.keyHint !== "string" ||
          typeof k.updatedAt !== "string"
        )
          throw bad();
        return { provider: k.provider, keyHint: k.keyHint, updatedAt: k.updatedAt };
      });
    },
    putKey: async (provider, apiKey) => {
      const j = await call("PUT", keyPath(provider), { apiKey });
      if (!isObj(j) || j.ok !== true || typeof j.keyHint !== "string") throw bad();
      return j.keyHint;
    },
    testKey: async (provider) => {
      const j = await call("POST", `${keyPath(provider)}/test`, {});
      if (!isObj(j) || j.ok !== true) throw bad();
    },
    spend: async () => {
      const j = await call("GET", "/admin/spend");
      if (
        !isObj(j) ||
        typeof j.period !== "string" ||
        !isInt(j.capMicroUsd) ||
        !isInt(j.spentMicroUsd) ||
        !isInt(j.remainingMicroUsd)
      )
        throw bad();
      return {
        period: j.period,
        capMicroUsd: j.capMicroUsd,
        spentMicroUsd: j.spentMicroUsd,
        remainingMicroUsd: j.remainingMicroUsd,
      };
    },
    getGrantSettings: async () => toSettings(await call("GET", "/admin/credits/settings")),
    putGrantSettings: async ({ welcomeAmount, monthlyAmount }) =>
      toSettings(await call("PUT", "/admin/credits/settings", { welcomeAmount, monthlyAmount })),
    getAiConfig: async () => toAiConfig(await call("GET", "/admin/ai-config")),
    putAiConfig: async ({ prices, capMicroUsd, tryOnEnabled }) =>
      toAiConfig(
        await call("PUT", "/admin/ai-config", {
          prices: {
            photo_fill: prices.photo_fill,
            suggest: prices.suggest,
            outfit_render: prices.outfit_render,
          },
          capMicroUsd,
          tryOnEnabled,
        }),
      ),
    listPending: async () => {
      const j = await call("GET", "/admin/credits/pending");
      if (!isObj(j) || !Array.isArray(j.accounts)) throw bad();
      return j.accounts.map((a: unknown) => {
        if (
          !isObj(a) ||
          typeof a.userId !== "string" ||
          !isInt(a.amount) ||
          typeof a.createdAt !== "string"
        )
          throw bad();
        return { userId: a.userId, amount: a.amount, createdAt: a.createdAt };
      });
    },
    approvePending: async (userId) => {
      const j = await call("POST", `${userPath("pending", userId)}/approve`);
      if (
        !isObj(j) ||
        (j.status !== "approved" && j.status !== "already_approved") ||
        !isInt(j.amount)
      )
        throw bad();
      return { status: j.status, amount: j.amount };
    },
    addCredits: async (userId, amount, requestKey) => {
      const j = await call("POST", `${userPath("users", userId)}/grants`, { amount, requestKey });
      if (!isObj(j) || !isObj(j.grant) || !isInt(j.grant.amount)) throw bad();
      return { amount: j.grant.amount, replay: j.replay === true };
    },
    listCharacters: async () => {
      const j = await call("GET", "/admin/characters");
      if (!isObj(j) || !Array.isArray(j.characters)) throw bad();
      return j.characters.map((c: unknown) => {
        if (
          !isObj(c) ||
          !isTryOnCharacterId(c.id) ||
          typeof c.ready !== "boolean" ||
          (c.version !== null && !isInt(c.version)) ||
          (c.updatedAt !== null && typeof c.updatedAt !== "string")
        )
          throw bad();
        return { id: c.id, version: c.version, ready: c.ready, updatedAt: c.updatedAt };
      });
    },
    generateCharacter: async (id) => {
      if (!isTryOnCharacterId(id)) throw new AiAdminError(400, "invalid_input");
      const j = await call("POST", `/admin/characters/${id}/generate`);
      if (
        !isObj(j) ||
        j.id !== id ||
        !isInt(j.version) ||
        j.ready !== true ||
        typeof j.updatedAt !== "string"
      )
        throw bad();
      return { id, version: j.version, ready: true, updatedAt: j.updatedAt };
    },
    listAccounts: async (cursor) => {
      if (cursor !== undefined && (typeof cursor !== "string" || !CURSOR_RE.test(cursor)))
        throw new AiAdminError(400, "invalid_input");
      const j = await call(
        "GET",
        `/admin/accounts${cursor === undefined ? "" : `?cursor=${encodeURIComponent(cursor)}`}`,
      );
      if (
        !isObj(j) ||
        !Array.isArray(j.accounts) ||
        (j.nextCursor !== null &&
          !(typeof j.nextCursor === "string" && CURSOR_RE.test(j.nextCursor)))
      )
        throw bad();
      return { accounts: j.accounts.map(toAdminAccount), nextCursor: j.nextCursor };
    },
    getAccount: async (userId) => {
      const j = await call("GET", accountPath(userId));
      if (!isObj(j) || !Array.isArray(j.grants)) throw bad();
      return { account: toAdminAccount(j.account), grants: j.grants.map(toAdminGrant) };
    },
    getDeletion: async (userId) =>
      toDeletionPreview(await call("GET", `${accountPath(userId)}/deletion`)),
    scheduleDeletion: async (userId, confirm) => {
      const j = await call("PUT", `${accountPath(userId)}/deletion`, { confirm });
      if (
        !isObj(j) ||
        j.status !== "scheduled" ||
        !isIso(j.purgeAfter) ||
        typeof j.replay !== "boolean"
      )
        throw bad();
      return { purgeAfter: j.purgeAfter, replay: j.replay };
    },
    cancelDeletion: async (userId) => {
      const j = await call("DELETE", `${accountPath(userId)}/deletion`);
      if (!isObj(j) || (j.status !== "cancelled" && j.status !== "not_scheduled")) throw bad();
      return { status: j.status };
    },
    listAudit: async (before) => {
      if (before !== undefined && (typeof before !== "string" || !AUDIT_ID_RE.test(before)))
        throw new AiAdminError(400, "invalid_input");
      const j = await call("GET", `/admin/audit${before === undefined ? "" : `?before=${before}`}`);
      if (
        !isObj(j) ||
        !Array.isArray(j.entries) ||
        (j.nextBefore !== null &&
          !(typeof j.nextBefore === "string" && AUDIT_ID_RE.test(j.nextBefore)))
      )
        throw bad();
      const values = (v: unknown) => {
        if (v !== null && !isObj(v)) throw bad();
        return v as Record<string, unknown> | null;
      };
      const entries = j.entries.map((e: unknown): AdminAuditEntry => {
        if (
          !isObj(e) ||
          typeof e.id !== "string" ||
          !AUDIT_ID_RE.test(e.id) ||
          typeof e.createdAt !== "string" ||
          Number.isNaN(Date.parse(e.createdAt)) ||
          typeof e.actorUserId !== "string" ||
          typeof e.action !== "string" ||
          (e.targetUserId !== null && typeof e.targetUserId !== "string")
        )
          throw bad();
        return {
          id: e.id,
          createdAt: e.createdAt,
          actorUserId: e.actorUserId,
          action: e.action,
          targetUserId: e.targetUserId,
          oldValue: values(e.oldValue),
          newValue: values(e.newValue),
        };
      });
      return { entries, nextBefore: j.nextBefore };
    },
  };
}
