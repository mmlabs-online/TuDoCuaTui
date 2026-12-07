import type { AiSettingsView } from "@/shared/ai/catalog";
import { ApiError } from "./apiErrors";
import { createAuthedFetch, type AuthOptions } from "./authFetch";
import { isServerErrorCode, type AiErrorCode } from "@/shared/ai/errors";

type FetchFn = typeof fetch;

export class AiSettingsError extends Error {
  constructor(
    public status: number,
    public code: AiErrorCode,
    public requestId?: string,
  ) {
    super(code);
    this.name = "AiSettingsError";
  }
}

export interface AiSettingsClient {
  get(): Promise<AiSettingsView | null>;
  deleteKey(): Promise<AiSettingsView | null>;
}

/** AI settings through the Node API (`/api/ai-settings`). Read-only plus deleting a stored old key (D52). */
export function createHttpAiSettings(
  fetchFn: FetchFn = (...a) => fetch(...a),
  base = "/api",
  auth: AuthOptions = {},
): AiSettingsClient {
  const authedFetch = createAuthedFetch({ fetchFn, ...auth });
  const call = async (method: string, path: string, body?: unknown): Promise<unknown> => {
    let res: Response;
    try {
      res = await authedFetch(`${base}/ai-settings${path}`, {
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
      if (e instanceof ApiError && e.status === 401) throw new AiSettingsError(401, "unauthorized");
      throw new AiSettingsError(0, "network");
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new AiSettingsError(res.status, "internal");
    }
    if (!res.ok) {
      const e = (json as { error?: { code?: unknown; requestId?: unknown } } | null)?.error;
      const requestId = typeof e?.requestId === "string" ? e.requestId : undefined;
      throw new AiSettingsError(
        res.status,
        isServerErrorCode(e?.code) ? e.code : "internal",
        requestId,
      );
    }
    return json;
  };
  const settingsOf = (json: unknown): AiSettingsView | null => {
    if (typeof json !== "object" || json === null || !("settings" in json)) {
      throw new AiSettingsError(200, "internal");
    }
    return (json as { settings: AiSettingsView | null }).settings;
  };

  return {
    get: async () => settingsOf(await call("GET", "")),
    deleteKey: async () => settingsOf(await call("DELETE", "/key")),
  };
}
