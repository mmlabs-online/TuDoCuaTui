import type { AiProvider } from "@/shared/ai/catalog";
import { AI_PROVIDERS } from "@/shared/ai/catalog";
import { isServerErrorCode } from "@/shared/ai/errors";
import { ApiError } from "./apiErrors";
import { AiSettingsError } from "./aiSettings";
import { createAuthedFetch, type AuthOptions } from "./authFetch";

type FetchFn = typeof fetch;

/** The image provider behind "Xem trên nhân vật" (not an `AiProvider`: the server-side parity list is text models). */
export type RenderProvider = "openai";

/** The body of `GET /api/ai/credits` (F-706.9). Costs come from the server; the client keeps no price table. */
export interface CreditView {
  balance: { period: string; monthly: number; lasting: number; total: number };
  welcome: "approved" | "pending";
  capReached: boolean;
  costs: { photo_fill: number; suggest: number; outfit_render: number };
  provider: AiProvider | null;
  render: { provider: RenderProvider | null; capReached: boolean; enabled: boolean };
}

export interface AiCreditsClient {
  get(): Promise<CreditView>;
}

const bad = () => new AiSettingsError(200, "internal");
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const count = (v: unknown): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw bad();
  return v;
};

/** Validates the response body; throws `AiSettingsError(200, "internal")` on a bad shape. Extra fields are dropped. */
export function parseCreditView(json: unknown): CreditView {
  if (!isObj(json) || !isObj(json.credits)) throw bad();
  const { balance, welcome, capReached, costs, provider, render } = json.credits;
  if (!isObj(balance) || !isObj(costs) || !isObj(render)) throw bad();
  if (typeof balance.period !== "string") throw bad();
  if (welcome !== "approved" && welcome !== "pending") throw bad();
  if (typeof capReached !== "boolean") throw bad();
  if (provider !== null && !AI_PROVIDERS.includes(provider as AiProvider)) throw bad();
  if (render.provider !== null && render.provider !== "openai") throw bad();
  if (typeof render.capReached !== "boolean") throw bad();
  if (typeof render.enabled !== "boolean") throw bad();
  return {
    balance: {
      period: balance.period,
      monthly: count(balance.monthly),
      lasting: count(balance.lasting),
      total: count(balance.total),
    },
    welcome,
    capReached,
    costs: {
      photo_fill: count(costs.photo_fill),
      suggest: count(costs.suggest),
      outfit_render: count(costs.outfit_render),
    },
    provider: provider as AiProvider | null,
    render: { provider: render.provider, capReached: render.capReached, enabled: render.enabled },
  };
}

/** Credits through the Node API (`GET /api/ai/credits`). Read-only. */
export function createHttpAiCredits(
  fetchFn: FetchFn = (...a) => fetch(...a),
  base = "/api",
  auth: AuthOptions = {},
): AiCreditsClient {
  const authedFetch = createAuthedFetch({ fetchFn, ...auth });
  return {
    get: async () => {
      let res: Response;
      try {
        res = await authedFetch(`${base}/ai/credits`, {
          method: "GET",
          headers: { Accept: "application/json" },
          cache: "no-store",
          credentials: "same-origin",
          redirect: "manual",
        });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401)
          throw new AiSettingsError(401, "unauthorized");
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
      return parseCreditView(json);
    },
  };
}
