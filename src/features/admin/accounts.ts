import type { AdminAccount } from "@/data/aiAdmin";
import { ADMIN_COPY as COPY } from "./copy";

export type SortKey = "lastActive" | "credits" | "storage";
export const SORT_KEYS: readonly SortKey[] = ["lastActive", "credits", "storage"];

const byId = (a: AdminAccount, b: AdminAccount) =>
  a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;

/** A new array. Last active keeps the server order (the server sorts it); the others are a view over what is loaded. */
export function sortAccounts(list: readonly AdminAccount[], key: SortKey): AdminAccount[] {
  const out = [...list];
  if (key === "credits") return out.sort((a, b) => b.credits.total - a.credits.total || byId(a, b));
  if (key === "storage") return out.sort((a, b) => b.renderBytes - a.renderBytes || byId(a, b));
  return out;
}

/** Bytes to "0 B", "1,5 KB", "2 MB", "3,2 GB"; negative or non-finite counts as 0. */
export function bytesLabel(bytes: number): string {
  const n = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (n < 1024) return `${Math.round(n)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const r = Math.round(v * 10) / 10;
  return `${String(r).replace(".", ",")} ${units[i]}`;
}

export const welcomeLabel = (w: AdminAccount["welcome"]): string => COPY.accounts.welcome[w];

export const noticeLabel = (v: boolean | null): string =>
  v === null
    ? COPY.accounts.notice.unknown
    : v
      ? COPY.accounts.notice.yes
      : COPY.accounts.notice.no;

/** "2026-12-14" to "14/12/2026"; null or anything else gives the never-active text. */
export function dayLabel(day: string | null): string {
  const m = day ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : COPY.accounts.neverActive;
}
