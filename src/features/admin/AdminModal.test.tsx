import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AiAdminError, type AdminSpend, type AiAdminClient } from "@/data/aiAdmin";
import { AdminModal } from "./AdminModal";
import { ADMIN_COPY as COPY, adminErrorMessage } from "./copy";

afterEach(cleanup);

const KEY = "sk-" + "q".repeat(24) + "wxyz";
const SPEND: AdminSpend = {
  period: "2026-12",
  capMicroUsd: 20_000_000,
  spentMicroUsd: 3_500_000,
  remainingMicroUsd: 16_500_000,
};
const fake = (o: Partial<AiAdminClient> = {}): AiAdminClient => ({
  me: vi.fn(async () => ({ id: "o", email: null, role: "owner" as const })),
  listKeys: vi.fn(async () => [
    { provider: "gemini" as const, keyHint: "••••abcd", updatedAt: "x" },
  ]),
  putKey: vi.fn(async () => "••••wxyz"),
  testKey: vi.fn(async () => {}),
  spend: vi.fn(async () => SPEND),
  ...o,
});
async function open(client: AiAdminClient) {
  render(<AdminModal client={client} onClose={() => {}} />);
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

describe("AdminModal keys", () => {
  it("shows the hint for a configured provider and disables Test for an unconfigured one", async () => {
    await open(fake());
    expect(within(row("gemini")).getByText("Đã lưu: ••••abcd")).toBeTruthy();
    expect(within(row("claude")).getByText(COPY.keys.none)).toBeTruthy();
    expect((rowBtn("claude", COPY.keys.test) as HTMLButtonElement).disabled).toBe(true);
    expect((rowBtn("gemini", COPY.keys.test) as HTMLButtonElement).disabled).toBe(false);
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
