export const MAX_AMOUNT = 100_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

/** A whole number of credits from 1 to MAX_AMOUNT, ASCII digits only; otherwise null. */
export function parseAmount(raw: string): number | null {
  const t = raw.trim();
  if (!/^[0-9]+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= MAX_AMOUNT ? n : null;
}

/** Pasted user id to the canonical lowercase UUID the server accepts; null when invalid or nil. */
export function normalizeUserId(raw: string): string | null {
  const t = raw.trim().toLowerCase();
  return UUID_RE.test(t) && t !== NIL_UUID ? t : null;
}

/** One key per form attempt; fits the server's ^[A-Za-z0-9_-]{1,128}$. */
export const newRequestKey = (): string => crypto.randomUUID();

export const shortId = (id: string): string => (id.length > 8 ? `${id.slice(0, 8)}…` : id);
