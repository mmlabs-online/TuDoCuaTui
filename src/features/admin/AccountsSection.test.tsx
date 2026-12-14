import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AiAdminError, type AdminAccount, type AiAdminClient } from "@/data/aiAdmin";
import { AccountsSection } from "./AccountsSection";
import { ADMIN_COPY as COPY } from "./copy";

afterEach(cleanup);
const A = COPY.accounts;

const acc = (n: number, o: Partial<AdminAccount> = {}): AdminAccount => ({
  userId: `${n}0000000-0000-4000-8000-000000000000`,
  email: `u${n}@example.com`,
  firstSeenOn: "2026-12-01",
  lastActiveOn: "2026-12-10",
  itemCount: 0,
  photoCount: 0,
  photoCap: null,
  renderCount: 0,
  renderBytes: 0,
  credits: { monthly: 0, lasting: 0, total: 0 },
  welcome: "none",
  aiNoticeAccepted: null,
  ...o,
});
const client = (o: Partial<AiAdminClient>) =>
  ({
    listAccounts: vi.fn(async () => ({ accounts: [], nextCursor: null })),
    getAccount: vi.fn(async () => ({ account: acc(1), grants: [] })),
    getDeletion: vi.fn(async () => {
      throw new AiAdminError(404, "not_found");
    }),
    ...o,
  }) as unknown as AiAdminClient;
const rowsText = () =>
  [...document.querySelectorAll(".admin-account-who")].map((e) => e.textContent);
const go = async (c: AiAdminClient) => {
  render(<AccountsSection client={c} onAddCredits={() => {}} />);
  await waitFor(() => expect(screen.queryByText(COPY.loading)).toBeNull());
};

describe("AccountsSection", () => {
  it("empty list shows the empty text", async () => {
    await go(client({}));
    expect(screen.getByText(A.empty)).toBeTruthy();
  });

  it("error shows retry and retry reloads", async () => {
    const listAccounts = vi
      .fn()
      .mockRejectedValueOnce(new AiAdminError(0, "network"))
      .mockResolvedValue({ accounts: [acc(1)], nextCursor: null });
    render(<AccountsSection client={client({ listAccounts })} onAddCredits={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: COPY.retry }));
    await screen.findByText("u1@example.com");
  });

  it("sort control reorders rows and Tải thêm keeps the chosen sort", async () => {
    const p1 = [
      acc(1, { credits: { monthly: 0, lasting: 1, total: 1 }, renderBytes: 50 }),
      acc(2, { credits: { monthly: 0, lasting: 9, total: 9 }, renderBytes: 10 }),
    ];
    const p2 = [acc(3, { credits: { monthly: 0, lasting: 5, total: 5 }, renderBytes: 99 })];
    const listAccounts = vi
      .fn()
      .mockResolvedValueOnce({ accounts: p1, nextCursor: "cur1" })
      .mockResolvedValueOnce({ accounts: p2, nextCursor: null });
    await go(client({ listAccounts }));
    expect(rowsText()).toEqual(["u1@example.com", "u2@example.com"]);
    fireEvent.click(screen.getByRole("button", { name: A.sort.credits }));
    expect(rowsText()).toEqual(["u2@example.com", "u1@example.com"]);
    fireEvent.click(screen.getByRole("button", { name: A.sort.storage }));
    expect(rowsText()).toEqual(["u1@example.com", "u2@example.com"]);
    fireEvent.click(screen.getByRole("button", { name: A.more }));
    await waitFor(() => expect(rowsText()).toHaveLength(3));
    expect(listAccounts).toHaveBeenLastCalledWith("cur1");
    expect(rowsText()).toEqual(["u3@example.com", "u1@example.com", "u2@example.com"]);
    fireEvent.click(screen.getByRole("button", { name: A.sort.lastActive }));
    expect(rowsText()).toEqual(["u1@example.com", "u2@example.com", "u3@example.com"]);
    expect(screen.queryByRole("button", { name: A.more })).toBeNull();
  });

  it("sort hint says sorting applies to loaded accounts", async () => {
    await go(client({}));
    expect(screen.getByText(A.sortHint)).toBeTruthy();
  });

  it("load-more error keeps loaded rows and shows a message", async () => {
    const listAccounts = vi
      .fn()
      .mockResolvedValueOnce({ accounts: [acc(1)], nextCursor: "c" })
      .mockRejectedValueOnce(new AiAdminError(0, "network"));
    await go(client({ listAccounts }));
    fireEvent.click(screen.getByRole("button", { name: A.more }));
    await screen.findByText(A.moreFailed);
    expect(rowsText()).toEqual(["u1@example.com"]);
    expect(screen.getByRole("button", { name: A.more })).toBeTruthy();
  });

  it("null email shows the short id; tapping opens detail, back keeps sort and rows", async () => {
    const a = acc(1, { email: null, credits: { monthly: 0, lasting: 1, total: 1 } });
    const b = acc(2, { credits: { monthly: 0, lasting: 9, total: 9 } });
    const getAccount = vi.fn(async () => ({ account: a, grants: [] }));
    await go(
      client({
        listAccounts: vi.fn(async () => ({ accounts: [a, b], nextCursor: null })),
        getAccount,
      }),
    );
    expect(rowsText()[0]).toBe("10000000…");
    fireEvent.click(screen.getByRole("button", { name: A.sort.credits }));
    fireEvent.click(screen.getByText("10000000…"));
    await screen.findByText(A.history.empty);
    expect(getAccount).toHaveBeenCalledWith(a.userId);
    fireEvent.click(screen.getByRole("button", { name: `← ${A.back}` }));
    expect(rowsText()).toEqual(["u2@example.com", "10000000…"]);
    expect(screen.getByRole("button", { name: A.sort.credits }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });
});
