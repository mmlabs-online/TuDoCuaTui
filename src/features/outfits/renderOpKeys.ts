import { AiSettingsError } from "@/data/aiSettings";
import type { RenderRequest } from "@/data/aiRender";

export const RENDER_OPS_KEY = "tu-do-render-ops";
export const RENDER_OP_TTL_MS = 15 * 60_000;
export const RENDER_OPS_MAX = 10;

type Digest = (text: string) => Promise<string>;

const sha256Hex: Digest = async (text) => {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

/** A hash of one render intent (same items in any order, character, redraw). Never holds an id in clear. */
export function renderFingerprint(req: RenderRequest, digest: Digest = sha256Hex): Promise<string> {
  return digest(JSON.stringify([[...req.itemIds].sort(), req.characterId, req.redraw]));
}

interface Entry {
  fp: string;
  key: string;
  createdAt: number;
}

export interface RenderOpKeys {
  /** The idempotency key for this intent: the stored one, or a new one persisted before the caller sends. */
  keyFor(fp: string): string;
  /** "definitive" forgets the key; "unknown" keeps it so a retry replays the same operation. */
  settle(fp: string, outcome: "unknown" | "definitive"): void;
}

interface Deps {
  storage?: () => Pick<Storage, "getItem" | "setItem">;
  uuid?: () => string;
  now?: () => number;
}

const isEntry = (v: unknown): v is Entry => {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.fp === "string" &&
    /^[0-9a-f]{64}$/.test(e.fp) &&
    typeof e.key === "string" &&
    e.key !== "" &&
    typeof e.createdAt === "number" &&
    Number.isFinite(e.createdAt)
  );
};

export function createRenderOpKeys(deps: Deps = {}): RenderOpKeys {
  const storage = deps.storage ?? (() => localStorage);
  const uuid = deps.uuid ?? (() => crypto.randomUUID());
  const now = deps.now ?? (() => Date.now());
  // Mirrors the last write, so a blocked storage still gives stable keys for this store's lifetime.
  let memory: Entry[] = [];
  // Once a write failed, storage may be unreadable-as-truth (empty or stale), so memory wins.
  let writeFailed = false;

  const load = (): Entry[] => {
    let raw: unknown = memory;
    try {
      if (writeFailed) throw new Error("memory is authoritative");
      const text = storage().getItem(RENDER_OPS_KEY);
      try {
        raw = text === null ? [] : JSON.parse(text);
      } catch {
        raw = [];
      }
    } catch {
      // Storage blocked: use the in-memory copy.
    }
    if (!Array.isArray(raw)) return [];
    const t = now();
    return raw.filter(
      (e): e is Entry => isEntry(e) && e.createdAt <= t && t - e.createdAt < RENDER_OP_TTL_MS,
    );
  };

  const save = (entries: Entry[]): void => {
    memory = entries;
    try {
      storage().setItem(
        RENDER_OPS_KEY,
        JSON.stringify(entries.map(({ fp, key, createdAt }) => ({ fp, key, createdAt }))),
      );
      writeFailed = false;
    } catch {
      writeFailed = true; // Storage blocked: the in-memory copy stays.
    }
  };

  return {
    keyFor(fp) {
      const entries = load();
      const found = entries.find((e) => e.fp === fp);
      if (found) return found.key;
      const key = uuid();
      save([...entries, { fp, key, createdAt: now() }].slice(-RENDER_OPS_MAX));
      return key;
    },
    settle(fp, outcome) {
      if (outcome === "unknown") return;
      const entries = load();
      if (entries.some((e) => e.fp === fp)) save(entries.filter((e) => e.fp !== fp));
    },
  };
}

const DEFINITIVE_CODES = new Set([
  "provider_unavailable",
  "provider_bad_response",
  "ai_cap_reached",
]);
const UNKNOWN_CODES = new Set(["request_timeout", "internal", "ai_busy", "db_unavailable"]);

/**
 * Whether a failed render call ended definitively (the server answered and refunded, so a new tap gets a new key)
 * or with an unknown outcome (the server may still be working or may have finished, so keep the key).
 */
export function renderOutcome(err: unknown): "unknown" | "definitive" {
  if (!(err instanceof AiSettingsError) || err.status === 0) return "unknown";
  if (DEFINITIVE_CODES.has(err.code)) return "definitive";
  if (UNKNOWN_CODES.has(err.code) || err.status === 408 || err.status >= 500) return "unknown";
  return err.status >= 400 ? "definitive" : "unknown";
}
