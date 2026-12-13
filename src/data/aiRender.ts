import { ApiError } from "./apiErrors";
import { AiSettingsError } from "./aiSettings";
import { createAuthedFetch, type AuthOptions } from "./authFetch";
import { isServerErrorCode } from "@/shared/ai/errors";

type FetchFn = typeof fetch;

export interface AiCharacter {
  id: string;
  version: number | null;
  ready: boolean;
}

/** `GET /ai/render`: what a tap would cost, and the render that already exists (if any). */
export interface RenderLookup {
  renderId: string | null;
  stale: boolean;
  cost: number;
  notShown: string[];
}

/** `POST /ai/render`. */
export interface RenderResult {
  renderId: string | null;
  cached: boolean;
  stale: boolean;
  notShown: string[];
}

export interface RenderRequest {
  itemIds: string[];
  characterId: string;
  redraw: boolean;
}

export interface AiRenderClient {
  characters(signal?: AbortSignal): Promise<AiCharacter[]>;
  lookup(
    input: { itemIds: string[]; characterId: string },
    signal?: AbortSignal,
  ): Promise<RenderLookup>;
  /** One provider call per call; the caller owns `opKey` and never retries on its own (D59). */
  render(input: RenderRequest, opKey: string, signal?: AbortSignal): Promise<RenderResult>;
  /** The image bytes, keeping the response's own `image/*` type. */
  image(renderId: string, signal?: AbortSignal): Promise<Blob>;
}

const bad = () => new AiSettingsError(200, "internal");
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");
const count = (v: unknown): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw bad();
  return v;
};

export function parseCharacters(json: unknown): AiCharacter[] {
  const list = isObj(json) ? json.characters : null;
  if (!Array.isArray(list)) throw bad();
  return list.map((c) => {
    if (!isObj(c) || typeof c.id !== "string" || typeof c.ready !== "boolean") throw bad();
    const version = c.version === null ? null : count(c.version);
    return { id: c.id, version, ready: c.ready };
  });
}

const renderId = (v: unknown): string | null => {
  if (v === null || typeof v === "string") return v;
  throw bad();
};

export function parseRenderLookup(json: unknown): RenderLookup {
  if (!isObj(json) || typeof json.stale !== "boolean" || !isStrings(json.notShown)) throw bad();
  return {
    renderId: renderId(json.renderId),
    stale: json.stale,
    cost: count(json.cost),
    notShown: json.notShown,
  };
}

export function parseRenderResult(json: unknown): RenderResult {
  if (
    !isObj(json) ||
    typeof json.cached !== "boolean" ||
    typeof json.stale !== "boolean" ||
    !isStrings(json.notShown)
  )
    throw bad();
  return {
    renderId: renderId(json.renderId),
    cached: json.cached,
    stale: json.stale,
    notShown: json.notShown,
  };
}

/** Try-on renders through the Node API (`/ai/render`, `/renders/:id`, `/characters`). */
export function createHttpAiRender(
  fetchFn: FetchFn = (...a) => fetch(...a),
  base = "/api",
  auth: AuthOptions = {},
): AiRenderClient {
  const authedFetch = createAuthedFetch({ fetchFn, ...auth });

  /** Sends the request and maps transport failures; the caller reads the response. */
  const send = async (url: string, init: RequestInit): Promise<Response> => {
    try {
      return await authedFetch(url, {
        ...init,
        credentials: "same-origin",
        redirect: "manual",
      });
    } catch (e) {
      if (init.signal?.aborted) throw e;
      if (e instanceof ApiError && e.status === 401) {
        throw new AiSettingsError(401, "unauthorized");
      }
      throw new AiSettingsError(0, "network");
    }
  };

  const jsonOf = async (res: Response): Promise<unknown> => {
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

  const getJson = {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  } as const;

  return {
    characters: async (signal) =>
      parseCharacters(await jsonOf(await send(`${base}/characters`, { ...getJson, signal }))),
    lookup: async ({ itemIds, characterId }, signal) => {
      const items = itemIds.map(encodeURIComponent).join(",");
      const url = `${base}/ai/render?items=${items}&character=${encodeURIComponent(characterId)}`;
      return parseRenderLookup(await jsonOf(await send(url, { ...getJson, signal })));
    },
    render: async ({ itemIds, characterId, redraw }, opKey, signal) =>
      parseRenderResult(
        await jsonOf(
          await send(`${base}/ai/render`, {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Content-Type": "application/json",
              "Idempotency-Key": opKey,
            },
            body: JSON.stringify({ itemIds, characterId, redraw }),
            cache: "no-store",
            signal,
          }),
        ),
      ),
    image: async (id, signal) => {
      const network = () => new ApiError(0, "network");
      let res: Response;
      try {
        res = await authedFetch(`${base}/renders/${encodeURIComponent(id)}`, {
          method: "GET",
          headers: { Accept: "image/*" },
          signal,
          credentials: "same-origin",
          redirect: "manual",
        });
      } catch (e) {
        if (signal?.aborted || e instanceof ApiError) throw e;
        throw network();
      }
      if (!res.ok) throw new ApiError(res.status, "unexpected");
      const type = (res.headers.get("content-type") ?? "").toLowerCase();
      if (!type.startsWith("image/")) throw new ApiError(res.status, "unexpected");
      try {
        return await res.blob();
      } catch (e) {
        if (signal?.aborted) throw e;
        throw network();
      }
    },
  };
}
