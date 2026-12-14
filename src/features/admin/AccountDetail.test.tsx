import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import {
  AiAdminError,
  type AdminAccount,
  type AdminAccountDetail,
  type AiAdminClient,
} from "@/data/aiAdmin";
import { AccountDetail } from "./AccountDetail";
import { ADMIN_COPY as COPY } from "./copy";

afterEach(cleanup);
const A = COPY.accounts;
const ID = "5a5a5a5a-5a5a-4a5a-8a5a-5a5a5a5a5a5a";

const account = (o: Partial<AdminAccount> = {}): AdminAccount => ({
  userId: ID,
  email: "who@example.com",
  firstSeenOn: "2026-12-01",
  lastActiveOn: "2026-12-10",
  itemCount: 7,
  photoCount: 4,
  photoCap: 500,
  renderCount: 2,
  renderBytes: 1536,
  credits: { monthly: 30, lasting: 12, total: 42 },
  welcome: "pending",
  aiNoticeAccepted: null,
  ...o,
});
const detail = (o: Partial<AdminAccount> = {}, grants: AdminAccountDetail["grants"] = []) => ({
  account: account(o),
  grants,
});
const setup = (
  c: Partial<AiAdminClient>,
  over: Partial<Parameters<typeof AccountDetail>[0]> = {},
) => {
  const client = {
    getAccount: vi.fn(async () => detail()),
    getDeletion: vi.fn(async () => {
      throw new AiAdminError(404, "not_found");
    }),
    approvePending: vi.fn(async () => ({ status: "approved" as const, amount: 300 })),
    ...c,
  } as unknown as AiAdminClient;
  const props = { onBack: vi.fn(), onAddCredits: vi.fn(), onChanged: vi.fn(), ...over };
  render(<AccountDetail client={client} account={account()} {...props} />);
  return { client, props };
};
const confirmBtn = () =>
  within(document.querySelector<HTMLElement>(".confirm-content")!).getByRole("button", {
    name: COPY.pending.confirm.confirm,
  });

describe("AccountDetail", () => {
  it("renders counts, bytes, credits, welcome and grant rows; no image or link element", async () => {
    setup({
      getAccount: vi.fn(async () =>
        detail({}, [
          {
            bucket: "welcome",
            amount: 300,
            period: null,
            approvedAt: null,
            createdAt: "2026-12-02T01:00:00.000Z",
          },
          {
            bucket: "monthly",
            amount: 60,
            period: "2026-12",
            approvedAt: "2026-12-01T00:00:00.000Z",
            createdAt: "2026-12-01T00:00:00.000Z",
          },
        ]),
      ),
    });
    await screen.findByText("who@example.com");
    for (const t of [
      "7",
      "4 / 500",
      "2",
      "1,5 KB",
      "30",
      "12",
      "42",
      A.welcome.pending,
      A.notice.unknown,
      "10/12/2026",
    ])
      expect(screen.getAllByText(t).length).toBeGreaterThan(0);
    expect(screen.getByText(`${A.history.bucket.monthly} 12/2026 · 01/12/2026`)).toBeTruthy();
    expect(
      screen.getByText(`${A.history.amount(300)} · ${A.history.pendingApproval}`),
    ).toBeTruthy();
    expect(document.querySelector("img, a, video, canvas")).toBeNull();
  });

  it("welcome pending: Duyệt opens the Confirm and approves once; success reloads and calls onChanged", async () => {
    const { client, props } = setup({
      getAccount: vi.fn(async () =>
        detail({}, [
          {
            bucket: "welcome",
            amount: 300,
            period: null,
            approvedAt: null,
            createdAt: "2026-12-02T00:00:00.000Z",
          },
        ]),
      ),
    });
    fireEvent.click(await screen.findByRole("button", { name: A.actions.approve }));
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(props.onChanged).toHaveBeenCalledTimes(1));
    expect(client.approvePending).toHaveBeenCalledTimes(1);
    expect(client.approvePending).toHaveBeenCalledWith(ID);
    expect(client.getAccount).toHaveBeenCalledTimes(2);
    expect(screen.getByText(COPY.pending.approved(300))).toBeTruthy();
  });

  it("approve not_found shows the pending not-found copy and does not call onChanged", async () => {
    const { props } = setup({
      approvePending: vi.fn(async () => {
        throw new AiAdminError(404, "not_found");
      }),
    });
    fireEvent.click(await screen.findByRole("button", { name: A.actions.approve }));
    fireEvent.click(confirmBtn());
    await screen.findByText(COPY.pending.notFound);
    expect(props.onChanged).not.toHaveBeenCalled();
  });

  it("Thêm credit calls onAddCredits(userId)", async () => {
    const { props } = setup({});
    fireEvent.click(await screen.findByRole("button", { name: A.actions.addCredits }));
    expect(props.onAddCredits).toHaveBeenCalledWith(ID);
  });

  it("Duyệt hidden when welcome is approved or none; empty grants show the empty text", async () => {
    for (const welcome of ["approved", "none"] as const) {
      cleanup();
      setup({ getAccount: vi.fn(async () => detail({ welcome })) });
      await screen.findByText(A.history.empty);
      expect(screen.queryByRole("button", { name: A.actions.approve })).toBeNull();
    }
  });

  it("404 shows the not-found message with a back button; other error offers retry", async () => {
    const { props } = setup({
      getAccount: vi.fn(async () => {
        throw new AiAdminError(404, "not_found");
      }),
    });
    await screen.findByText(A.notFound);
    fireEvent.click(screen.getByRole("button", { name: `← ${A.back}` }));
    expect(props.onBack).toHaveBeenCalled();
    cleanup();
    const getAccount = vi
      .fn()
      .mockRejectedValueOnce(new AiAdminError(0, "network"))
      .mockResolvedValue(detail());
    setup({ getAccount });
    fireEvent.click(await screen.findByRole("button", { name: COPY.retry }));
    await screen.findByText("who@example.com");
  });
});
