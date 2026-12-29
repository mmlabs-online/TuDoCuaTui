/** Pure helpers for the back-dated wear form (F-501). Days are YYYY-MM-DD strings. */
export type WearDayError = "dayRequired" | "dayFuture";

export function yesterday(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function wearDayError(day: string, today: string): WearDayError | null {
  // Shape and lower bound (the server's) first: a five-digit year would compare as earlier than today.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < "1000-01-01") return "dayRequired";
  return day > today ? "dayFuture" : null;
}

/** dd/mm/yyyy */
export const formatDay = (day: string) => day.split("-").reverse().join("/");
