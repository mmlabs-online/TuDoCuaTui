import { describe, expect, it } from "vitest";

import {
  dateLabel,
  dateTimeLabel,
  formatUsd,
  periodLabel,
  spendLevel,
  spendPercent,
} from "./format";

describe("formatUsd", () => {
  it("formats micro-USD as dollars with cents", () => {
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(3_500_000)).toBe("$3.50");
    expect(formatUsd(20_000_000)).toBe("$20.00");
    expect(formatUsd(1_234_567)).toBe("$1.23");
  });
});

describe("spendPercent / spendLevel", () => {
  it("clamps to 0..100 and handles a zero cap", () => {
    expect(spendPercent(3_500_000, 20_000_000)).toBe(18);
    expect(spendPercent(0, 20_000_000)).toBe(0);
    expect(spendPercent(25_000_000, 20_000_000)).toBe(100);
    expect(spendPercent(-5, 20_000_000)).toBe(0);
    expect(spendPercent(1, 0)).toBe(100);
  });
  it("is ok, warn from 80% and full at or over the cap", () => {
    expect(spendLevel(0, 20_000_000)).toBe("ok");
    expect(spendLevel(15_999_999, 20_000_000)).toBe("ok");
    expect(spendLevel(16_000_000, 20_000_000)).toBe("warn");
    expect(spendLevel(19_999_999, 20_000_000)).toBe("warn");
    expect(spendLevel(20_000_000, 20_000_000)).toBe("full");
    expect(spendLevel(1, 0)).toBe("full");
  });
});

describe("periodLabel", () => {
  it("formats YYYY-MM as MM/YYYY and leaves other input alone", () => {
    expect(periodLabel("2026-12")).toBe("12/2026");
    expect(periodLabel("soon")).toBe("soon");
  });
});

describe("dateLabel", () => {
  it("shows the UTC+7 calendar day", () => {
    expect(dateLabel("2026-11-27T17:30:00Z")).toBe("28/11/2026");
    expect(dateLabel("2026-11-27T16:59:00Z")).toBe("27/11/2026");
  });
  it("returns an empty string for invalid input", () => {
    expect(dateLabel("soon")).toBe("");
  });
});

describe("dateTimeLabel", () => {
  it("UTC+7, rolls over midnight, invalid gives empty", () => {
    expect(dateTimeLabel("2026-12-13T10:05:00Z")).toBe("13/12/2026 17:05");
    expect(dateTimeLabel("2026-12-13T17:30:00Z")).toBe("14/12/2026 00:30");
    expect(dateTimeLabel("nope")).toBe("");
  });
});
