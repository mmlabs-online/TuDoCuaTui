import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AiAdminError, type AiAdminClient, type AiConfigView } from "@/data/aiAdmin";
import { AiConfigSection } from "./AiConfigSection";
import { ADMIN_COPY as COPY, aiConfigErrorMessage } from "./copy";

afterEach(cleanup);

const C = COPY.aiConfig;
const VIEW: AiConfigView = {
  prices: { photo_fill: 5, suggest: 3, outfit_render: 13 },
  capMicroUsd: 20_000_000,
  capCeilingMicroUsd: 20_000_000,
  priceMax: 100,
  tryOnEnabled: true,
  updatedAt: "t",
  canRaiseCap: true,
};
const OWNER_ONLY = { ...VIEW, capMicroUsd: 10_000_000, canRaiseCap: false };

const fake = (o: Partial<AiAdminClient> = {}) =>
  ({
    getAiConfig: vi.fn(async () => ({ ...VIEW })),
    putAiConfig: vi.fn(async (i) => ({ ...VIEW, ...i, updatedAt: "t2" })),
    ...o,
  }) as unknown as AiAdminClient & {
    getAiConfig: ReturnType<typeof vi.fn>;
    putAiConfig: ReturnType<typeof vi.fn>;
  };

async function open(client: AiAdminClient) {
  render(<AiConfigSection client={client} />);
  await waitFor(() => expect(screen.queryByText(COPY.loading)).toBeNull());
}
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, v: string) => fireEvent.change(field(label), { target: { value: v } });
const save = () => screen.getByRole("button", { name: C.save }) as HTMLButtonElement;
const dlg = () => document.querySelector<HTMLElement>(".confirm-content");
const dBtn = (name: string) => within(dlg()!).getByRole("button", { name });
const statusText = () => document.querySelector(".admin-key-status")?.textContent;
const SUGGEST = C.priceLabels.suggest;
const RENDER = C.priceLabels.outfit_render;

describe("AiConfigSection", () => {
  it("loads values; loading and load-error with retry; 403 on load shows the message without a retry button", async () => {
    const c = fake();
    render(<AiConfigSection client={c} />);
    expect(screen.getByText(COPY.loading)).toBeTruthy();
    await waitFor(() => expect(field(SUGGEST).value).toBe("3"));
    expect(field(RENDER).value).toBe("13");
    expect(field(C.capLabel).value).toBe("20.00");
    expect((screen.getByLabelText(C.tryOnLabel) as HTMLInputElement).checked).toBe(true);
    cleanup();

    const err = fake({
      getAiConfig: vi
        .fn()
        .mockRejectedValueOnce(new AiAdminError(0, "network"))
        .mockResolvedValue({ ...VIEW }),
    });
    await open(err);
    fireEvent.click(screen.getByRole("button", { name: COPY.retry }));
    await waitFor(() => expect(field(SUGGEST).value).toBe("3"));
    cleanup();

    await open(
      fake({ getAiConfig: vi.fn().mockRejectedValue(new AiAdminError(403, "forbidden")) }),
    );
    expect(screen.getByRole("alert").textContent).toContain("Chỉ chủ sở hữu");
    expect(screen.queryByRole("button", { name: COPY.retry })).toBeNull();
  });

  it("Save disabled when nothing changed or any field invalid", async () => {
    await open(fake());
    expect(save().disabled).toBe(true);
    type(SUGGEST, "4");
    expect(save().disabled).toBe(false);
    type(SUGGEST, "101");
    expect(save().disabled).toBe(true);
    type(SUGGEST, "3");
    type(C.capLabel, "20.01");
    expect(save().disabled).toBe(true);
    type(C.capLabel, "abc");
    expect(save().disabled).toBe(true);
  });

  it("Save opens the confirmation with old -> new for changed fields only; Cancel keeps input and sends nothing; Confirm sends once", async () => {
    const c = fake();
    await open(c);
    type(RENDER, "5");
    type(C.capLabel, "10,5");
    fireEvent.click(save());
    const body = dlg()!.textContent!;
    expect(body).toContain(`${RENDER}: 13 → 5`);
    expect(body).toContain(`${C.capField}: $20.00 → $10.50`);
    expect(body).not.toContain(SUGGEST);
    fireEvent.click(dBtn(C.confirm.cancel));
    expect(dlg()).toBeNull();
    expect(c.putAiConfig).not.toHaveBeenCalled();
    expect(field(RENDER).value).toBe("5");
    fireEvent.click(save());
    const ok = dBtn(C.confirm.confirm);
    fireEvent.click(ok);
    fireEvent.click(ok);
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(C.saved));
    expect(c.putAiConfig).toHaveBeenCalledTimes(1);
    expect(c.putAiConfig).toHaveBeenCalledWith({
      prices: { photo_fill: 5, suggest: 3, outfit_render: 5 },
      capMicroUsd: 10_500_000,
      tryOnEnabled: true,
    });
  });

  it("price 0: second confirmation names the action; cancel sends nothing; confirming both sends", async () => {
    const c = fake();
    await open(c);
    type(SUGGEST, "0");
    fireEvent.click(save());
    fireEvent.click(dBtn(C.confirm.confirm));
    expect(dlg()!.textContent).toContain(C.zeroConfirm.title);
    expect(dlg()!.textContent).toContain(SUGGEST);
    fireEvent.click(dBtn(C.zeroConfirm.cancel));
    expect(dlg()).toBeNull();
    expect(c.putAiConfig).not.toHaveBeenCalled();
    expect(field(SUGGEST).value).toBe("0");
    fireEvent.click(save());
    fireEvent.click(dBtn(C.confirm.confirm));
    fireEvent.click(dBtn(C.zeroConfirm.confirm));
    await waitFor(() => expect(c.putAiConfig).toHaveBeenCalledTimes(1));
    expect(c.putAiConfig.mock.calls[0][0].prices.suggest).toBe(0);
  });

  it("try-on switch off is included in the confirmation (Bật -> Tắt) and sent", async () => {
    const c = fake();
    await open(c);
    fireEvent.click(screen.getByLabelText(C.tryOnLabel));
    fireEvent.click(save());
    expect(dlg()!.textContent).toContain(`${C.tryOnField}: ${C.tryOnOn} → ${C.tryOnOff}`);
    fireEvent.click(dBtn(C.confirm.confirm));
    await waitFor(() => expect(c.putAiConfig).toHaveBeenCalledTimes(1));
    expect(c.putAiConfig.mock.calls[0][0].tryOnEnabled).toBe(false);
  });

  it("canRaiseCap false: raising shows owner-only message, Save disabled; lowering saves; canRaiseCap true allows up to the ceiling and not above", async () => {
    const c = fake({ getAiConfig: vi.fn(async () => ({ ...OWNER_ONLY })) });
    await open(c);
    type(C.capLabel, "10.01");
    expect(screen.getByText(C.capOwnerOnly)).toBeTruthy();
    expect(save().disabled).toBe(true);
    type(C.capLabel, "5");
    expect(screen.queryByText(C.capOwnerOnly)).toBeNull();
    expect(screen.getByText(C.capLowerHint)).toBeTruthy();
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    fireEvent.click(dBtn(C.confirm.confirm));
    await waitFor(() => expect(c.putAiConfig).toHaveBeenCalledTimes(1));
    cleanup();

    await open(fake({ getAiConfig: vi.fn(async () => ({ ...VIEW, capMicroUsd: 1_000_000 })) }));
    type(C.capLabel, "20");
    expect(save().disabled).toBe(false);
    type(C.capLabel, "20.01");
    expect(save().disabled).toBe(true);
  });

  it("400 invalid_input and 403 forbidden on save: Vietnamese message, typed values unchanged; after a 403 the view is reloaded and canRaiseCap updates", async () => {
    const bounds = { priceMax: 100, capCeilingMicroUsd: 20_000_000 };
    const c = fake({
      putAiConfig: vi
        .fn()
        .mockRejectedValueOnce(
          new AiAdminError(400, "invalid_input", undefined, "prices.suggest", "priceInvalid"),
        )
        .mockRejectedValueOnce(new AiAdminError(403, "forbidden")),
    });
    await open(c);
    type(SUGGEST, "7");
    type(RENDER, "9");
    fireEvent.click(save());
    fireEvent.click(dBtn(C.confirm.confirm));
    await waitFor(() =>
      expect(statusText()).toBe(
        aiConfigErrorMessage("invalid_input", "prices.suggest", "priceInvalid", bounds),
      ),
    );
    expect(field(SUGGEST).value).toBe("7");
    expect(field(RENDER).value).toBe("9");
    expect(c.getAiConfig).toHaveBeenCalledTimes(2);

    c.getAiConfig.mockResolvedValue({ ...OWNER_ONLY });
    fireEvent.click(save());
    fireEvent.click(dBtn(C.confirm.confirm));
    await waitFor(() => expect(statusText()).toBe(C.capOwnerOnly));
    expect(field(SUGGEST).value).toBe("7");
    await waitFor(() => expect(c.getAiConfig).toHaveBeenCalledTimes(3));
    type(C.capLabel, "15");
    expect(save().disabled).toBe(true);
  });

  it("after a successful save fields show the returned view", async () => {
    const c = fake({
      putAiConfig: vi.fn(async () => ({ ...VIEW, prices: { ...VIEW.prices, suggest: 8 } })),
    });
    await open(c);
    type(SUGGEST, "7");
    fireEvent.click(save());
    fireEvent.click(dBtn(C.confirm.confirm));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(C.saved));
    expect(field(SUGGEST).value).toBe("8");
    expect(save().disabled).toBe(true);
  });
});
