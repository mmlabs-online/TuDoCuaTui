import { isAdminKeyProvider, type AdminKeyProvider } from "@/features/admin/adminProviders";
import { isServerErrorCode, type AiServerErrorCode } from "@/shared/ai/errors";
import { ApiError } from "./apiErrors";
import { createAuthedFetch, type AuthOptions } from "./authFetch";

type FetchFn = typeof fetch;

/** Codes only the admin routes add; the shared AI list is mirrored by the server and stays untouched. */
export const ADMIN_ERROR_CODES = ["forbidden", "not_found"] as const;
export type AdminErrorCode = AiServerErrorCode | (typeof ADMIN_ERROR_CODES)[number] | "network";

const isAdminOnlyCode = (v: unknown): v is (typeof ADMIN_ERROR_CODES)[number] =>
  typeof v === "string" && (ADMIN_ERROR_CODES as readonly string[]).includes(v);

export class AiAdminError extends Error {
  constructor(
    public status: number,
    public code: AdminErrorCode,
    public requestId?: string,
  ) {
    super(code);
    this.name = "AiAdminError";
  }
}

export interface AdminMe {
  id: string;
  email: string | null;
  role: "owner" | "user";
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

export interface AiAdminClient {
  me(): Promise<AdminMe>;
  listKeys(): Promise<AdminKeyInfo[]>;
  /** Returns the masked hint of the stored key. */
  putKey(provider: AdminKeyProvider, apiKey: string): Promise<string>;
  testKey(provider: AdminKeyProvider): Promise<void>;
  spend(): Promise<AdminSpend>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const bad = () => new AiAdminError(200, "internal");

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
      );
    }
    return json;
  };
  const keyPath = (provider: AdminKeyProvider) => {
    if (!isAdminKeyProvider(provider)) throw new AiAdminError(400, "invalid_provider");
    return `/admin/ai-keys/${provider}`;
  };

  return {
    me: async () => {
      const j = await call("GET", "/auth/me");
      if (
        !isObj(j) ||
        typeof j.id !== "string" ||
        (j.email !== null && typeof j.email !== "string") ||
        (j.role !== "owner" && j.role !== "user")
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
  };
}
