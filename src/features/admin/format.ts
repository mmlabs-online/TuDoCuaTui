/** Micro-USD integer to "$3.50". */
export function formatUsd(micro: number): string {
  return "$" + (Math.round(micro / 10_000) / 100).toFixed(2);
}

/** Whole percent of the cap used, clamped to 0..100; a zero cap counts as full. */
export function spendPercent(spent: number, cap: number): number {
  if (!(cap > 0)) return 100;
  return Math.min(100, Math.max(0, Math.round((spent * 100) / cap)));
}

export type SpendLevel = "ok" | "warn" | "full";

export function spendLevel(spent: number, cap: number): SpendLevel {
  if (!(cap > 0) || spent >= cap) return "full";
  return (spent * 100) / cap >= 80 ? "warn" : "ok";
}

/** "2026-12" to "12/2026"; anything else is returned unchanged. */
export function periodLabel(period: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  return m ? `${m[2]}/${m[1]}` : period;
}

/** ISO timestamp to "DD/MM/YYYY" in UTC+7; invalid input gives "". */
export function dateLabel(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = new Date(t + 7 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

/** ISO timestamp to "DD/MM/YYYY HH:mm" in UTC+7; invalid input gives "". */
export function dateTimeLabel(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = new Date(t + 7 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
