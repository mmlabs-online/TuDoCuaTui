import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { CreditView } from "@/data/aiCredits";
import { AiSettingsError } from "@/data/aiSettings";
import type { AiSettingsView } from "@/shared/ai/catalog";
import { AiCreditsPanel } from "./AiCreditsPanel";
import { CREDITS_COPY, SETTINGS_COPY } from "./copy";

afterEach(cleanup);

const credits = (o: Partial<CreditView> = {}): CreditView => ({
  balance: { period: "2026-11", monthly: 3, lasting: 2, total: 5 },
  welcome: "approved",
  capReached: false,
  costs: { photo_fill: 1, suggest: 2, outfit_render: 13 },
  provider: "gemini",
  render: { provider: "openai", capReached: false, enabled: true },
  ...o,
});
const KEY: AiSettingsView = {
  provider: "claude",
  model: "m",
  keyHint: "••••SECRET",
  hasKey: true,
  modelSupported: true,
  updatedAt: "x",
};
const mount = (
  c: () => Promise<CreditView> = async () => credits(),
  s: Partial<{ get: () => Promise<AiSettingsView | null>; deleteKey: () => Promise<null> }> = {},
) => {
  const client = { get: vi.fn(c) };
  const settings = {
    get: vi.fn(s.get ?? (async () => null)),
    deleteKey: vi.fn(s.deleteKey ?? (async () => null)),
  };
  const onClose = vi.fn();
  render(<AiCreditsPanel credits={client} settings={settings} onClose={onClose} />);
  return { client, settings, onClose };
};
const oldKeyBtn = () => screen.queryByRole("button", { name: CREDITS_COPY.oldKey.button });

describe("AiCreditsPanel", () => {
  it("shows total, monthly with period, lasting, the price list and the provider", async () => {
    mount();
    await screen.findByText("Tổng credit");
    expect(screen.getByText(CREDITS_COPY.panel.monthly("11/2026"))).toBeTruthy();
    const rows = document.querySelector(".credit-rows")!.textContent!;
    expect(rows).toContain("5");
    expect(rows).toContain("3");
    expect(rows).toContain("2");
    expect(screen.getByText(CREDITS_COPY.panel.photoFill).nextElementSibling!.textContent).toBe(
      "· 1 credit",
    );
    expect(screen.getByText(CREDITS_COPY.panel.suggest).nextElementSibling!.textContent).toBe(
      "· 2 credit",
    );
    expect(screen.getByText("Gemini")).toBeTruthy();
  });

  it("shows a banner for a blocked state", async () => {
    mount(async () => credits({ capReached: true }));
    expect((await screen.findByRole("alert")).textContent).toBe(CREDITS_COPY.states.capOff);
  });

  it("load error: retry reloads", async () => {
    let fail = true;
    const { client } = mount(async () => {
      if (fail) throw new AiSettingsError(0, "network");
      return credits();
    });
    fail = false;
    fireEvent.click(await screen.findByRole("button", { name: SETTINGS_COPY.retry }));
    await screen.findByText("Tổng credit");
    expect(client.get).toHaveBeenCalledTimes(2);
  });

  it("renders no input, select or password field", async () => {
    mount(undefined, { get: async () => KEY });
    await screen.findByText("Tổng credit");
    await screen.findByRole("button", { name: CREDITS_COPY.oldKey.button });
    expect(document.querySelector("input, select, textarea, [type=password]")).toBeNull();
  });

  it.each([
    ["hasKey false", async () => ({ ...KEY, hasKey: false })],
    ["null", async () => null],
    [
      "a settings.get error",
      async (): Promise<AiSettingsView | null> => {
        throw new AiSettingsError(0, "network");
      },
    ],
  ])("old-key row hidden for %s", async (_n, get) => {
    const { settings } = mount(undefined, { get });
    await screen.findByText("Tổng credit");
    await waitFor(() => expect(settings.get).toHaveBeenCalled());
    expect(oldKeyBtn()).toBeNull();
    expect(screen.queryByText(CREDITS_COPY.oldKey.label)).toBeNull();
  });

  it("old-key row shown for hasKey and never shows keyHint", async () => {
    mount(undefined, { get: async () => KEY });
    await screen.findByRole("button", { name: CREDITS_COPY.oldKey.button });
    expect(document.body.textContent).not.toContain("SECRET");
  });

  it("confirm deletes once, the row goes and a status shows", async () => {
    const { settings } = mount(undefined, { get: async () => KEY });
    fireEvent.click(await screen.findByRole("button", { name: CREDITS_COPY.oldKey.button }));
    fireEvent.click(
      screen.getAllByRole("button", { name: CREDITS_COPY.oldKey.confirm.confirm }).at(-1)!,
    );
    await screen.findByText(CREDITS_COPY.oldKey.deleted);
    expect(settings.deleteKey).toHaveBeenCalledTimes(1);
    expect(oldKeyBtn()).toBeNull();
  });

  it("cancel makes no call", async () => {
    const { settings } = mount(undefined, { get: async () => KEY });
    fireEvent.click(await screen.findByRole("button", { name: CREDITS_COPY.oldKey.button }));
    fireEvent.click(screen.getByRole("button", { name: CREDITS_COPY.oldKey.confirm.cancel }));
    expect(settings.deleteKey).not.toHaveBeenCalled();
    expect(oldKeyBtn()).toBeTruthy();
  });

  it("a failed delete keeps the row and shows an error", async () => {
    mount(undefined, {
      get: async () => KEY,
      deleteKey: async () => {
        throw new AiSettingsError(500, "db_unavailable");
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: CREDITS_COPY.oldKey.button }));
    fireEvent.click(
      screen.getAllByRole("button", { name: CREDITS_COPY.oldKey.confirm.confirm }).at(-1)!,
    );
    await screen.findByRole("alert");
    expect(oldKeyBtn()).toBeTruthy();
  });
});
