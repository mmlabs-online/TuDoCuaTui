import { describe, expect, it } from "vitest";

import type { AdminAccount } from "@/data/aiAdmin";
import { bytesLabel, dayLabel, noticeLabel, sortAccounts, welcomeLabel } from "./accounts";
import { ADMIN_COPY as COPY } from "./copy";

const mk = (
  userId: string,
  total: number,
  renderBytes: number,
  lastActiveOn: string | null = null,
) =>
  ({
    userId,
    email: null,
    firstSeenOn: "2026-12-01",
    lastActiveOn,
    itemCount: 0,
    photoCount: 0,
    photoCap: null,
    renderCount: 0,
    renderBytes,
    credits: { monthly: 0, lasting: total, total },
    welcome: "none",
    aiNoticeAccepted: null,
  }) as AdminAccount;
const ids = (l: AdminAccount[]) => l.map((a) => a.userId);

describe("sortAccounts", () => {
  const list = [mk("c", 5, 10, "2026-12-13"), mk("a", 9, 5, "2026-12-14"), mk("b", 5, 99, null)];
  it("lastActive keeps the server order and returns a copy", () => {
    const out = sortAccounts(list, "lastActive");
    expect(ids(out)).toEqual(["c", "a", "b"]);
    expect(out).not.toBe(list);
  });
  it("credits: total desc, then userId; input not mutated", () => {
    expect(ids(sortAccounts(list, "credits"))).toEqual(["a", "b", "c"]);
    expect(ids(list)).toEqual(["c", "a", "b"]);
  });
  it("storage: renderBytes desc, then userId", () => {
    expect(ids(sortAccounts(list, "storage"))).toEqual(["b", "c", "a"]);
    expect(ids(sortAccounts([mk("z", 0, 7), mk("y", 0, 7)], "storage"))).toEqual(["y", "z"]);
  });
  it("empty list and all-equal credits", () => {
    expect(sortAccounts([], "credits")).toEqual([]);
    expect(ids(sortAccounts([mk("b", 1, 0), mk("a", 1, 0)], "credits"))).toEqual(["a", "b"]);
  });
});

describe("bytesLabel", () => {
  it("formats B, KB, MB, GB; negative and NaN are 0 B", () => {
    expect(bytesLabel(0)).toBe("0 B");
    expect(bytesLabel(1536)).toBe("1,5 KB");
    expect(bytesLabel(5 * 1024 * 1024)).toBe("5 MB");
    expect(bytesLabel(3.2 * 1024 ** 3)).toBe("3,2 GB");
    expect(bytesLabel(-5)).toBe("0 B");
    expect(bytesLabel(NaN)).toBe("0 B");
  });
});

describe("labels", () => {
  it("welcome state and AI notice mapping", () => {
    expect(welcomeLabel("approved")).toBe(COPY.accounts.welcome.approved);
    expect(welcomeLabel("pending")).toBe(COPY.accounts.welcome.pending);
    expect(welcomeLabel("none")).toBe(COPY.accounts.welcome.none);
    expect(noticeLabel(null)).toBe(COPY.accounts.notice.unknown);
    expect(noticeLabel(true)).toBe(COPY.accounts.notice.yes);
    expect(noticeLabel(false)).toBe(COPY.accounts.notice.no);
  });
  it("dayLabel: date or never-active", () => {
    expect(dayLabel("2026-12-14")).toBe("14/12/2026");
    expect(dayLabel(null)).toBe(COPY.accounts.neverActive);
  });
});
