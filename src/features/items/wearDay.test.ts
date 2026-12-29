import { describe, expect, test } from "vitest";
import { formatDay, wearDayError, yesterday } from "./wearDay";

describe("wearDay", () => {
  test("yesterday across month, year and leap day", () => {
    expect(yesterday("2026-03-05")).toBe("2026-03-04");
    expect(yesterday("2026-05-01")).toBe("2026-04-30");
    expect(yesterday("2026-01-01")).toBe("2025-12-31");
    expect(yesterday("2028-03-01")).toBe("2028-02-29");
  });

  test("formatDay gives dd/mm/yyyy", () => {
    expect(formatDay("2026-03-05")).toBe("05/03/2026");
  });

  test("wearDayError: empty, five-digit year, year below 1000, today, tomorrow", () => {
    const today = "2026-03-05";
    expect(wearDayError("", today)).toBe("dayRequired");
    expect(wearDayError("12026-01-01", today)).toBe("dayRequired");
    expect(wearDayError("0999-12-31", today)).toBe("dayRequired");
    expect(wearDayError("2026-03-05", today)).toBeNull();
    expect(wearDayError("2026-03-06", today)).toBe("dayFuture");
  });
});
