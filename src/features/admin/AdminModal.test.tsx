import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import {
  AiAdminError,
  type AdminAccount,
  type AdminAuditEntry,
  type AdminAuditPage,
  type AdminSpend,
  type AiAdminClient,
} from "@/data/aiAdmin";
import { AdminPage } from "./AdminPage";
import { ADMIN_COPY as COPY, adminErrorMessage } from "./copy";

afterEach(cleanup);

const KEY = "sk-" + "q".repeat(24) + "wxyz";
const SPEND: AdminSpend = {
  period: "2026-12",
  capMicroUsd: 20_000_000,
  spentMicroUsd: 3_500_000,
  remainingMicroUsd: 16_500_000,
};
const SETTINGS = { welcomeAmount: 300, monthlyAmount: 100, updatedAt: "t" };
const U1 = "0b9d3c52-7a4e-4f0b-8c1d-2e6f9a1b3c4d";
const U2 = "1c8e4d63-8b5f-4a1c-9d2e-3f7a0b2c4d5e";
const PENDING = [
  { userId: U1, amount: 300, createdAt: "2026-11-27T17:30:00Z" },
  { userId: U2, amount: 250, createdAt: "2026-11-28T03:00:00Z" },
];
const TEST_ACCOUNT: AdminAccount = {
  userId: "3b3b3b3b-3b3b-4b3b-8b3b-3b3b3b3b3b3b",
  email: null,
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
};
const fail = (status: number, code: AiAdminError["code"]) => () => {
  throw new AiAdminError(status, code);
};
const section = (id: string) => document.querySelector<HTMLElement>(`[aria-labelledby=${id}]`)!;
const prow = (id: string) => document.querySelector<HTMLElement>(`[data-user-id="${id}"]`)!;
const btn = (root: HTMLElement, name: string) =>
  within(root).getByRole("button", { name }) as HTMLButtonElement;
const dialog = () => document.querySelector<HTMLElement>(".confirm-content")!;
const credits = () => section("admin-credits-title");
const userInput = () =>
  within(credits()).getByLabelText(COPY.credits.userLabel) as HTMLInputElement;
const amountInput = () =>
  within(credits()).getByLabelText(COPY.credits.amountLabel) as HTMLInputElement;
const fillCredit = (user: string, amount: string) => {
  fireEvent.change(userInput(), { target: { value: user } });
  fireEvent.change(amountInput(), { target: { value: amount } });
};
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};
const fake = (o: Partial<AiAdminClient> = {}): AiAdminClient => ({
  me: vi.fn(async () => ({ id: "o", email: null, role: "owner" as const })),
  listKeys: vi.fn(async () => [
    { provider: "gemini" as const, keyHint: "••••abcd", updatedAt: "x" },
  ]),
  putKey: vi.fn(async () => "••••wxyz"),
  testKey: vi.fn(async () => {}),
  spend: vi.fn(async () => SPEND),
  getGrantSettings: vi.fn(async () => ({ ...SETTINGS })),
  putGrantSettings: vi.fn(async (v) => ({ ...v, updatedAt: "t" })),
  getAiConfig: vi.fn(async () => ({
    prices: { photo_fill: 5, suggest: 3, outfit_render: 13 },
    capMicroUsd: 20_000_000,
    capCeilingMicroUsd: 20_000_000,
    priceMax: 100,
    tryOnEnabled: true,
    updatedAt: "t",
    canRaiseCap: true,
  })),
  putAiConfig: vi.fn(),
  listPending: vi.fn(async () => PENDING.map((a) => ({ ...a }))),
  approvePending: vi.fn(async () => ({ status: "approved" as const, amount: 300 })),
  addCredits: vi.fn(async (_u: string, amount: number) => ({ amount, replay: false })),
  listCharacters: vi.fn(async () => [
    { id: "nu", version: 1, ready: true, updatedAt: "2026-12-10T10:00:00Z" },
    { id: "nam", version: null, ready: false, updatedAt: null },
  ]),
  generateCharacter: vi.fn(async () => ({
    id: "nu",
    version: 2,
    ready: true as const,
    updatedAt: "2026-12-13T00:00:00Z",
  })),
  listAudit: vi.fn(async () => ({ entries: [], nextBefore: null })),
  listAccounts: vi.fn(async () => ({ accounts: [], nextCursor: null })),
  getAccount: vi.fn(),
  getDeletion: vi.fn(async () => fail(404, "not_found")()),
  scheduleDeletion: vi.fn(async () => fail(404, "not_found")()),
  cancelDeletion: vi.fn(async () => fail(404, "not_found")()),
  ...o,
});
async function open(client: AiAdminClient, { isOwner = true } = {}) {
  render(<AdminPage client={client} isOwner={isOwner} onBack={() => {}} />);
  await waitFor(() => expect(screen.queryByText(COPY.loading)).toBeNull());
}
const row = (provider: string) =>
  document.querySelector<HTMLElement>(`[data-provider=${provider}]`)!;
const rowBtn = (provider: string, name: string) =>
  within(row(provider)).getByRole("button", { name });
const typeKey = (provider: string, v: string) =>
  fireEvent.change(within(row(provider)).getByLabelText(/API key/), { target: { value: v } });

describe("AdminModal sections", () => {
  it("loads spend and keys independently: one failing does not blank the other", async () => {
    await open(
      fake({
        spend: vi.fn(async () => {
          throw new AiAdminError(500, "internal");
        }),
      }),
    );
    expect(screen.getByRole("alert").textContent).toContain(adminErrorMessage("internal"));
    expect(screen.getByRole("button", { name: COPY.retry })).toBeTruthy();
    expect(row("gemini")).toBeTruthy();
  });

  it("forbidden shows the owner-only message, no retry and no data", async () => {
    const forbidden = () => {
      throw new AiAdminError(403, "forbidden");
    };
    await open(
      fake({ spend: vi.fn(async () => forbidden()), listKeys: vi.fn(async () => forbidden()) }),
    );
    expect(screen.getAllByText(adminErrorMessage("forbidden"))).toHaveLength(2);
    expect(screen.queryByRole("button", { name: COPY.retry })).toBeNull();
    expect(document.querySelector("[data-provider]")).toBeNull();
  });
});

describe("AdminModal ai config", () => {
  it("the AI config section renders between spend and pending for the owner and for a non-owner admin", async () => {
    for (const isOwner of [true, false]) {
      await open(fake(), { isOwner });
      const ids = [...document.querySelectorAll("section[aria-labelledby]")].map((n) =>
        n.getAttribute("aria-labelledby"),
      );
      const i = ids.indexOf("admin-ai-config-title");
      expect(i).toBeGreaterThan(-1);
      expect(ids[i - 1]).toBe(ids.find((x) => x?.includes("spend")));
      expect(ids[i + 1]).toBe(ids.find((x) => x?.includes("pending")));
      cleanup();
    }
  });
});

describe("AdminModal characters", () => {
  it("renders the characters section for owner and for admin", async () => {
    for (const isOwner of [true, false]) {
      await open(fake(), { isOwner });
      expect(section("admin-characters-title")).toBeTruthy();
      expect(document.querySelector('[data-character-id="nam"]')).toBeTruthy();
      cleanup();
    }
  });
});

describe("AdminModal keys", () => {
  it("shows the hint for a configured provider and disables Test for an unconfigured one", async () => {
    await open(fake());
    expect(within(row("gemini")).getByText("Đã lưu: ••••abcd")).toBeTruthy();
    expect(within(row("claude")).getByText(COPY.keys.none)).toBeTruthy();
    expect((rowBtn("claude", COPY.keys.test) as HTMLButtonElement).disabled).toBe(true);
    expect((rowBtn("gemini", COPY.keys.test) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a non-owner admin sees keys and Test but no Set/Replace button, and the owner-only note", async () => {
    await open(fake(), { isOwner: false });
    expect(screen.getByText(COPY.eyebrowAdmin)).toBeTruthy();
    expect(screen.getByText(COPY.keys.ownerOnly)).toBeTruthy();
    expect(within(row("gemini")).getByText(COPY.keys.saved("••••abcd"))).toBeTruthy();
    expect(rowBtn("gemini", COPY.keys.test)).toBeTruthy();
    expect(within(row("gemini")).queryByRole("button", { name: COPY.keys.replace })).toBeNull();
    expect(within(row("claude")).queryByRole("button", { name: COPY.keys.set })).toBeNull();
  });

  it("sets a key: one call with the trimmed key, hint shown, key gone from the DOM", async () => {
    const client = fake();
    await open(client);
    fireEvent.click(rowBtn("claude", COPY.keys.set));
    typeKey("claude", `  ${KEY}  `);
    fireEvent.click(rowBtn("claude", COPY.keys.save));
    await waitFor(() => expect(within(row("claude")).getByText("Đã lưu: ••••wxyz")).toBeTruthy());
    expect(client.putKey).toHaveBeenCalledTimes(1);
    expect(client.putKey).toHaveBeenCalledWith("claude", KEY);
    expect(document.body.innerHTML).not.toContain(KEY);
    expect(document.querySelector("input[type=password]")).toBeNull();
  });

  it("replace asks for confirmation first; cancel makes no call", async () => {
    const client = fake();
    await open(client);
    fireEvent.click(rowBtn("gemini", COPY.keys.replace));
    typeKey("gemini", KEY);
    fireEvent.click(rowBtn("gemini", COPY.keys.save));
    expect(screen.getByText(COPY.keys.confirm.title("Gemini"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: COPY.keys.confirm.cancel }));
    expect(client.putKey).not.toHaveBeenCalled();
    expect(document.body.innerHTML).not.toContain(KEY);

    fireEvent.click(rowBtn("gemini", COPY.keys.replace));
    typeKey("gemini", KEY);
    fireEvent.click(rowBtn("gemini", COPY.keys.save));
    fireEvent.click(screen.getByRole("button", { name: COPY.keys.confirm.confirm }));
    await waitFor(() => expect(client.putKey).toHaveBeenCalledWith("gemini", KEY));
  });

  it("a failed save shows the mapped message and still clears the key", async () => {
    const client = fake({
      putKey: vi.fn(async () => {
        throw new AiAdminError(400, "invalid_key_format");
      }),
    });
    await open(client);
    fireEvent.click(rowBtn("claude", COPY.keys.set));
    typeKey("claude", KEY);
    fireEvent.click(rowBtn("claude", COPY.keys.save));
    await waitFor(() =>
      expect(within(row("claude")).getByRole("alert").textContent).toBe(
        adminErrorMessage("invalid_key_format"),
      ),
    );
    expect(document.body.innerHTML).not.toContain(KEY);
    expect(document.querySelector("input[type=password]")).toBeNull();
  });

  it("an invalid format disables Save and makes no call", async () => {
    const client = fake();
    await open(client);
    fireEvent.click(rowBtn("claude", COPY.keys.set));
    typeKey("claude", "short");
    const save = rowBtn("claude", COPY.keys.save) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(save);
    expect(client.putKey).not.toHaveBeenCalled();
  });

  it("Test shows success inline and mapped failure copy only", async () => {
    const testKey = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new AiAdminError(422, "invalid_key"));
    await open(fake({ testKey }));
    fireEvent.click(rowBtn("gemini", COPY.keys.test));
    await waitFor(() => expect(within(row("gemini")).getByText(COPY.keys.testOk)).toBeTruthy());
    fireEvent.click(rowBtn("gemini", COPY.keys.test));
    await waitFor(() =>
      expect(within(row("gemini")).getByRole("alert").textContent).toBe(
        COPY.keys.testFailed + adminErrorMessage("invalid_key"),
      ),
    );
  });

  it("a double click calls the client once and other key buttons are disabled while busy", async () => {
    let finish!: () => void;
    const testKey = vi.fn(() => new Promise<void>((r) => (finish = r)));
    await open(fake({ testKey }));
    const test = rowBtn("gemini", COPY.keys.test);
    fireEvent.click(test);
    fireEvent.click(test);
    expect(testKey).toHaveBeenCalledTimes(1);
    expect((rowBtn("claude", COPY.keys.set) as HTMLButtonElement).disabled).toBe(true);
    finish();
    await waitFor(() =>
      expect((rowBtn("claude", COPY.keys.set) as HTMLButtonElement).disabled).toBe(false),
    );
  });
});

describe("AdminModal spend", () => {
  it("shows amount, month, percent and a progressbar", async () => {
    await open(fake());
    expect(screen.getByText("$3.50 / $20.00")).toBeTruthy();
    expect(screen.getByText("Tháng 12/2026")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("18");
  });
  it("takes the cap from the server", async () => {
    await open(fake({ spend: vi.fn(async () => ({ ...SPEND, capMicroUsd: 50_000_000 })) }));
    expect(screen.getByText("$3.50 / $50.00")).toBeTruthy();
  });
  it("shows the empty state at $0", async () => {
    await open(fake({ spend: vi.fn(async () => ({ ...SPEND, spentMicroUsd: 0 })) }));
    expect(screen.getByText(COPY.spend.none)).toBeTruthy();
  });
  it("shows AI off with the bar clamped when spent reaches the cap", async () => {
    await open(fake({ spend: vi.fn(async () => ({ ...SPEND, spentMicroUsd: 21_000_000 })) }));
    expect(screen.getByText(COPY.spend.full)).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
  });
});

describe("AdminModal new sections: load states", () => {
  it("settings and pending fail independently: the other sections stay rendered", async () => {
    await open(fake({ listPending: vi.fn(async () => fail(500, "internal")()) }));
    const pending = section("admin-pending-title");
    expect(within(pending).getByRole("alert").textContent).toContain(adminErrorMessage("internal"));
    expect(btn(pending, COPY.retry)).toBeTruthy();
    expect(section("admin-grants-title").querySelector("input")).toBeTruthy();
    expect(userInput()).toBeTruthy();
    expect(row("gemini")).toBeTruthy();
  });

  it("forbidden in the new sections shows the owner-only message and no Retry", async () => {
    const forbidden = vi.fn(async () => fail(403, "forbidden")());
    await open(fake({ listPending: forbidden, getGrantSettings: forbidden }));
    for (const id of ["admin-pending-title", "admin-grants-title"]) {
      expect(within(section(id)).getByText(adminErrorMessage("forbidden"))).toBeTruthy();
      expect(within(section(id)).queryByRole("button", { name: COPY.retry })).toBeNull();
    }
  });
});

describe("AdminModal grant settings", () => {
  const inputs = () => {
    const el = section("admin-grants-title").querySelectorAll("input");
    return [el[0]!, el[1]!];
  };
  const save = () => btn(section("admin-grants-title"), COPY.grants.save);

  it("loads, validates, saves both fields", async () => {
    const client = fake();
    await open(client);
    const [w, m] = inputs();
    expect(w!.value).toBe("300");
    expect(m!.value).toBe("100");
    expect(save().disabled).toBe(true);
    for (const bad of ["0", "100001", ""]) {
      fireEvent.change(m!, { target: { value: bad } });
      expect(save().disabled, bad).toBe(true);
    }
    fireEvent.change(m!, { target: { value: "120" } });
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByText(COPY.grants.saved)).toBeTruthy());
    expect(client.putGrantSettings).toHaveBeenCalledTimes(1);
    expect(client.putGrantSettings).toHaveBeenCalledWith({
      welcomeAmount: 300,
      monthlyAmount: 120,
    });
    expect(save().disabled).toBe(true);
  });

  it("invalid_input from the server shows its copy", async () => {
    await open(fake({ putGrantSettings: vi.fn(async () => fail(400, "invalid_input")()) }));
    fireEvent.change(inputs()[0]!, { target: { value: "5" } });
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByText(adminErrorMessage("invalid_input"))).toBeTruthy());
  });
});

describe("AdminModal pending", () => {
  const pending = () => section("admin-pending-title");
  const confirmBtn = (name: string) => within(dialog()).getByRole("button", { name });

  it("empty state", async () => {
    await open(fake({ listPending: vi.fn(async () => []) }));
    expect(within(pending()).getByText(COPY.pending.empty)).toBeTruthy();
  });

  it("approve after confirm removes the row; cancel makes no call", async () => {
    const client = fake();
    await open(client);
    expect(within(prow(U1)).getByText(/28\/11\/2026/)).toBeTruthy();
    fireEvent.click(btn(prow(U1), COPY.pending.approve));
    expect(dialog().textContent).toContain(COPY.pending.confirm.title("0b9d3c52…", 300));
    expect(dialog().textContent).toContain(U1);
    fireEvent.click(confirmBtn(COPY.pending.confirm.cancel));
    expect(client.approvePending).not.toHaveBeenCalled();
    expect(prow(U1)).toBeTruthy();
    fireEvent.click(btn(prow(U1), COPY.pending.approve));
    fireEvent.click(confirmBtn(COPY.pending.confirm.confirm));
    await waitFor(() => expect(prow(U1)).toBeNull());
    expect(client.approvePending).toHaveBeenCalledTimes(1);
    expect(client.approvePending).toHaveBeenCalledWith(U1);
    expect(prow(U2)).toBeTruthy();
  });

  it("already_approved counts as success", async () => {
    await open(
      fake({
        approvePending: vi.fn(async () => ({ status: "already_approved" as const, amount: 300 })),
      }),
    );
    fireEvent.click(btn(prow(U1), COPY.pending.approve));
    fireEvent.click(confirmBtn(COPY.pending.confirm.confirm));
    await waitFor(() => expect(prow(U1)).toBeNull());
    expect(within(pending()).getByText(COPY.pending.approved(300))).toBeTruthy();
  });

  it("a double click on Confirm sends one approve", async () => {
    const d = deferred<{ status: "approved"; amount: number }>();
    const client = fake({ approvePending: vi.fn(() => d.promise) });
    await open(client);
    fireEvent.click(btn(prow(U1), COPY.pending.approve));
    const ok = confirmBtn(COPY.pending.confirm.confirm);
    fireEvent.click(ok);
    fireEvent.click(ok);
    expect(client.approvePending).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(btn(prow(U2), COPY.pending.approve).disabled).toBe(true));
    d.resolve({ status: "approved", amount: 300 });
    await waitFor(() => expect(prow(U1)).toBeNull());
  });

  it("not_found shows the 'no longer pending' copy and reloads", async () => {
    const client = fake({ approvePending: vi.fn(async () => fail(404, "not_found")()) });
    await open(client);
    fireEvent.click(btn(prow(U1), COPY.pending.approve));
    fireEvent.click(confirmBtn(COPY.pending.confirm.confirm));
    await waitFor(() => expect(within(pending()).getByText(COPY.pending.notFound)).toBeTruthy());
    await waitFor(() => expect(client.listPending).toHaveBeenCalledTimes(2));
  });

  it("row 'Cộng credit' prefills the credit form without sending", async () => {
    const client = fake();
    await open(client);
    fireEvent.click(btn(prow(U2), COPY.pending.addCredits));
    await waitFor(() => expect(userInput().value).toBe(U2));
    expect(client.addCredits).not.toHaveBeenCalled();
  });
});

describe("AdminModal accounts", () => {
  it("accounts section mounted; Thêm credit from detail prefills CreditsSection", async () => {
    const A1 = "2a2a2a2a-2a2a-4a2a-8a2a-2a2a2a2a2a2a";
    const acc = { ...TEST_ACCOUNT, userId: A1, email: "a@example.com" };
    const client = fake({
      listAccounts: vi.fn(async () => ({ accounts: [acc], nextCursor: null })),
      getAccount: vi.fn(async () => ({ account: acc, grants: [] })),
    });
    await open(client);
    const accounts = section("admin-accounts-title");
    fireEvent.click(within(accounts).getByText("a@example.com"));
    fireEvent.click(
      await within(accounts).findByRole("button", { name: COPY.accounts.actions.addCredits }),
    );
    await waitFor(() => expect(userInput().value).toBe(A1));
    expect(client.addCredits).not.toHaveBeenCalled();
  });
});

describe("AdminModal credits", () => {
  const submit = () => btn(credits(), COPY.credits.submit);
  const confirmBtn = (name: string) => within(dialog()).getByRole("button", { name });
  const keys = (client: AiAdminClient) =>
    (client.addCredits as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[2] as string);

  it("'Tài khoản của tôi' fills me().id", async () => {
    await open(fake({ me: vi.fn(async () => ({ id: U1, email: null, role: "owner" as const })) }));
    fireEvent.click(btn(credits(), COPY.credits.mine));
    await waitFor(() => expect(userInput().value).toBe(U1));
  });

  it("Add is disabled until UUID and amount are valid", async () => {
    const client = fake();
    await open(client);
    expect(submit().disabled).toBe(true);
    fillCredit("nope", "40");
    expect(submit().disabled).toBe(true);
    expect(within(credits()).getByText(COPY.credits.badUser)).toBeTruthy();
    fillCredit(U1, "0");
    expect(submit().disabled).toBe(true);
    fillCredit(U1.toUpperCase(), "40");
    expect(submit().disabled).toBe(false);
    expect(client.addCredits).not.toHaveBeenCalled();
  });

  it("add after confirm shows the granted amount; cancel makes no call", async () => {
    const client = fake();
    await open(client);
    fillCredit(U1, "40");
    fireEvent.click(submit());
    expect(dialog().textContent).toContain(U1);
    fireEvent.click(confirmBtn(COPY.credits.confirm.cancel));
    expect(client.addCredits).not.toHaveBeenCalled();
    fireEvent.click(submit());
    fireEvent.click(confirmBtn(COPY.credits.confirm.confirm));
    await waitFor(() => expect(within(credits()).getByText(COPY.credits.done(40))).toBeTruthy());
    expect(client.addCredits).toHaveBeenCalledTimes(1);
    expect(client.addCredits).toHaveBeenCalledWith(U1, 40, expect.any(String));
  });

  it("a double click on Confirm sends one request", async () => {
    const d = deferred<{ amount: number; replay: boolean }>();
    const client = fake({ addCredits: vi.fn(() => d.promise) });
    await open(client);
    fillCredit(U1, "40");
    fireEvent.click(submit());
    const ok = confirmBtn(COPY.credits.confirm.confirm);
    fireEvent.click(ok);
    fireEvent.click(ok);
    expect(client.addCredits).toHaveBeenCalledTimes(1);
    d.resolve({ amount: 40, replay: false });
    await waitFor(() => expect(within(credits()).getByText(COPY.credits.done(40))).toBeTruthy());
  });

  it("retry after a network error reuses the requestKey", async () => {
    const addCredits = vi
      .fn()
      .mockImplementationOnce(async () => fail(0, "network")())
      .mockImplementation(async (_u: string, amount: number) => ({ amount, replay: true }));
    const client = fake({ addCredits });
    await open(client);
    fillCredit(U1, "40");
    fireEvent.click(submit());
    fireEvent.click(confirmBtn(COPY.credits.confirm.confirm));
    await waitFor(() => expect(within(credits()).getByText(/lần nữa/)).toBeTruthy());
    fireEvent.click(submit());
    fireEvent.click(confirmBtn(COPY.credits.confirm.confirm));
    await waitFor(() => expect(addCredits).toHaveBeenCalledTimes(2));
    const k = keys(client);
    expect(k[0]).toBe(k[1]);
  });

  it("a new requestKey after success and after editing amount or target", async () => {
    const uuid = vi.spyOn(crypto, "randomUUID");
    uuid.mockReturnValueOnce("key-1" as never).mockReturnValueOnce("key-2" as never);
    uuid.mockReturnValueOnce("key-3" as never).mockReturnValueOnce("key-4" as never);
    const addCredits = vi
      .fn()
      .mockImplementationOnce(async () => fail(500, "internal")())
      .mockImplementation(async (_u: string, amount: number) => ({ amount, replay: false }));
    const client = fake({ addCredits });
    await open(client);
    const go = async (n: number) => {
      fireEvent.click(submit());
      fireEvent.click(confirmBtn(COPY.credits.confirm.confirm));
      await waitFor(() => expect(addCredits).toHaveBeenCalledTimes(n));
      await waitFor(() => expect(credits().querySelector(".admin-key-status")).toBeTruthy());
      await waitFor(() => expect(btn(credits(), COPY.credits.mine).disabled).toBe(false));
    };
    fillCredit(U1, "40");
    await go(1); // key-1, uncertain failure
    fireEvent.change(amountInput(), { target: { value: "41" } }); // edit resets the key
    await go(2); // key-2, success
    fireEvent.change(amountInput(), { target: { value: "41" } });
    await go(3); // key-3 after success
    fireEvent.change(userInput(), { target: { value: U2 } });
    fireEvent.change(amountInput(), { target: { value: "41" } });
    await go(4);
    expect(keys(client)).toEqual(["key-1", "key-2", "key-3", "key-4"]);
    uuid.mockRestore();
  });

  it("grant_key_mismatch and unknown_user show their copy; mismatch mints a new key", async () => {
    const uuid = vi.spyOn(crypto, "randomUUID");
    uuid.mockReturnValueOnce("key-a" as never).mockReturnValueOnce("key-b" as never);
    const addCredits = vi
      .fn()
      .mockImplementationOnce(async () => fail(409, "grant_key_mismatch")())
      .mockImplementationOnce(async () => fail(404, "unknown_user")())
      .mockImplementation(async (_u: string, amount: number) => ({ amount, replay: false }));
    const client = fake({ addCredits });
    await open(client);
    fillCredit(U1, "40");
    fireEvent.click(submit());
    fireEvent.click(confirmBtn(COPY.credits.confirm.confirm));
    await waitFor(() =>
      expect(within(credits()).getByText(adminErrorMessage("grant_key_mismatch"))).toBeTruthy(),
    );
    fireEvent.click(submit());
    fireEvent.click(confirmBtn(COPY.credits.confirm.confirm));
    await waitFor(() =>
      expect(within(credits()).getByText(adminErrorMessage("unknown_user"))).toBeTruthy(),
    );
    expect(keys(client)).toEqual(["key-a", "key-b"]);
    uuid.mockRestore();
  });
});

describe("AdminModal audit", () => {
  const entry = (id: number, o: Partial<AdminAuditEntry> = {}): AdminAuditEntry => ({
    id: String(id),
    createdAt: "2026-12-13T10:00:00Z",
    actorUserId: U1,
    action: "credits.manual_added",
    targetUserId: U2,
    oldValue: null,
    newValue: { amount: 50 },
    ...o,
  });
  const audit = () => section("admin-audit-title");
  const ids = () =>
    [...audit().querySelectorAll<HTMLElement>("[data-audit-id]")].map((e) => e.dataset.auditId);
  const page = (entries: AdminAuditEntry[], nextBefore: string | null): AdminAuditPage => ({
    entries,
    nextBefore,
  });

  it("latest first, Xem thêm appends with listAudit(nextBefore) and hides at the end", async () => {
    const listAudit = vi.fn(async (before?: string) =>
      before === undefined ? page([entry(30), entry(29)], "29") : page([entry(28)], null),
    );
    await open(fake({ listAudit }));
    expect(ids()).toEqual(["30", "29"]);
    expect(
      within(audit()).getAllByText(COPY.audit.actions["credits.manual_added"]("50")),
    ).toHaveLength(2);
    fireEvent.click(btn(audit(), COPY.audit.more));
    await waitFor(() => expect(ids()).toEqual(["30", "29", "28"]));
    expect(listAudit).toHaveBeenLastCalledWith("29");
    expect(within(audit()).queryByRole("button", { name: COPY.audit.more })).toBeNull();
  });

  it("key entry shows the provider and nothing from the values", async () => {
    const e = entry(5, {
      action: "ai_key.replaced",
      targetUserId: null,
      newValue: { provider: "gemini", keyHint: "••••abcd", extra: "SECRET-X" },
    });
    await open(fake({ listAudit: vi.fn(async () => page([e], null)) }));
    expect(within(audit()).getByText(COPY.audit.actions["ai_key.replaced"]("Gemini"))).toBeTruthy();
    expect(audit().textContent).not.toContain("abcd");
    expect(audit().textContent).not.toContain("SECRET-X");
  });

  it("empty state; load error retries; forbidden shows no retry", async () => {
    await open(fake());
    expect(within(audit()).getByText(COPY.audit.empty)).toBeTruthy();
    cleanup();

    const listAudit = vi
      .fn()
      .mockRejectedValueOnce(new AiAdminError(500, "internal"))
      .mockResolvedValue(page([entry(1)], null));
    await open(fake({ listAudit }));
    expect(within(audit()).getByRole("alert").textContent).toContain(adminErrorMessage("internal"));
    fireEvent.click(btn(audit(), COPY.retry));
    await waitFor(() => expect(ids()).toEqual(["1"]));
    cleanup();

    await open(fake({ listAudit: vi.fn(async () => fail(403, "forbidden")()) }));
    expect(within(audit()).getByText(adminErrorMessage("forbidden"))).toBeTruthy();
    expect(within(audit()).queryByRole("button", { name: COPY.retry })).toBeNull();
  });

  it("Xem thêm is single-flight; a failure keeps loaded entries and shows an alert", async () => {
    const d = deferred<AdminAuditPage>();
    const listAudit = vi.fn(async (before?: string) =>
      before === undefined ? page([entry(3)], "3") : d.promise,
    );
    await open(fake({ listAudit }));
    const more = btn(audit(), COPY.audit.more);
    fireEvent.click(more);
    fireEvent.click(more);
    expect(listAudit).toHaveBeenCalledTimes(2);
    d.reject(new AiAdminError(500, "internal"));
    await waitFor(() =>
      expect(within(audit()).getByRole("alert").textContent).toContain(
        adminErrorMessage("internal"),
      ),
    );
    expect(ids()).toEqual(["3"]);
  });

  it("an audit failure does not affect the other sections", async () => {
    await open(fake({ listAudit: vi.fn(async () => fail(500, "internal")()) }));
    expect(within(audit()).getByRole("alert")).toBeTruthy();
    expect(row("gemini")).toBeTruthy();
    expect(userInput()).toBeTruthy();
  });
});
