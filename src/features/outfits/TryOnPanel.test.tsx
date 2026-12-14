import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreditView } from "@/data/aiCredits";
import type { AiRenderClient, RenderLookup, RenderResult } from "@/data/aiRender";
import { ApiError } from "@/data/apiErrors";
import { AiSettingsError } from "@/data/aiSettings";
import type { AiLoad } from "@/features/items/aiFill";
import { CREDITS_COPY } from "@/features/settings/copy";
import type { Item } from "@/types/item";
import { TRYON_COPY } from "./copy";
import { RENDER_OPS_KEY, renderFingerprint } from "./renderOpKeys";
import { TryOnPanel } from "./TryOnPanel";
import { AI_RENDER_NOTICE_KEY } from "./tryOnPrefs";
import { TRYON_SLOW_MS } from "./useTryOn";

const piece = (id: string, name: string, category = "Áo"): Item =>
  ({ id, name, category, photo: "" }) as Item;
const pieces = [piece("a", "Áo sơ mi"), piece("b", "Quần tây", "Quần"), piece("c", "", "Vòng cổ")];

const viewOf = (o: Partial<CreditView> = {}, total = 40): CreditView => ({
  balance: { period: "2026-12", monthly: total, lasting: 0, total },
  welcome: "approved",
  capReached: false,
  costs: { photo_fill: 1, suggest: 1, outfit_render: 13 },
  provider: "gemini",
  render: { provider: "openai", capReached: false, enabled: true },
  ...o,
});
const loaded = (o: Partial<CreditView> = {}, total?: number): AiLoad => ({
  state: "loaded",
  view: viewOf(o, total),
});
const lk = (o: Partial<RenderLookup> = {}): RenderLookup => ({
  renderId: null,
  stale: false,
  cost: 13,
  notShown: [],
  ...o,
});
const result = (o: Partial<RenderResult> = {}): RenderResult => ({
  renderId: "r1",
  cached: false,
  stale: false,
  notShown: [],
  ...o,
});
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const makeClient = () => ({
  characters: vi.fn<AiRenderClient["characters"]>(async () => []),
  lookup: vi.fn<AiRenderClient["lookup"]>(async () => lk()),
  render: vi.fn<AiRenderClient["render"]>(async () => result()),
  image: vi.fn<AiRenderClient["image"]>(async () => new Blob(["x"], { type: "image/webp" })),
});
type Client = ReturnType<typeof makeClient>;

let revoke: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.clear();
  revoke = vi.fn();
  Object.defineProperty(URL, "createObjectURL", {
    value: vi.fn(() => "blob:x"),
    configurable: true,
  });
  Object.defineProperty(URL, "revokeObjectURL", { value: revoke, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Extra = Partial<{
  load: AiLoad;
  characterId: string | null;
  onSpent: () => void;
  onBusy: (d: number) => void;
  onCreditsRetry: () => void;
}>;
const props = (client: Client, x: Extra = {}) => ({
  client: client as AiRenderClient,
  pieces,
  characterId: "nu" as string | null,
  characterName: "Nhân vật nữ",
  load: loaded(),
  onSpent: vi.fn(),
  onCreditsRetry: vi.fn(),
  onBusy: vi.fn(),
  ...x,
});
const mount = (client: Client, x: Extra = {}) => {
  const p = props(client, x);
  const view = render(<TryOnPanel {...p} />);
  return { ...view, p, again: (y: Extra) => view.rerender(<TryOnPanel {...p} {...y} />) };
};
const btn = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
/** The panel mounts on an expanded card and checks the cost at once (free); this lets that lookup settle. */
const openPanel = async () => {
  await act(async () => {});
};
const costBtn = (n = 13) => btn(TRYON_COPY.withCost(n));
const flush = () => act(async () => {});

describe("TryOnPanel: sending", () => {
  it("mounting (an expanded card) runs one free lookup and never renders or loads a picture", async () => {
    const c = makeClient();
    mount(c);
    await flush();
    expect(c.lookup).toHaveBeenCalledTimes(1);
    expect(c.render).not.toHaveBeenCalled();
    expect(c.image).not.toHaveBeenCalled();
  });

  it("no character yet: the draw button is shown disabled and nothing is sent; a character later runs the lookup", async () => {
    const c = makeClient();
    const m = mount(c, { characterId: null });
    await flush();
    expect(btn(TRYON_COPY.open).disabled).toBe(true);
    expect(c.lookup).not.toHaveBeenCalled();
    m.again({ characterId: "nu" });
    await flush();
    expect(c.lookup).toHaveBeenCalledTimes(1);
    expect(c.render).not.toHaveBeenCalled();
  });

  it("opening runs one lookup with the card's item ids and the character; checking label while pending", async () => {
    const c = makeClient();
    const d = deferred<RenderLookup>();
    c.lookup.mockReturnValue(d.promise);
    mount(c);
    expect(c.lookup).toHaveBeenCalledTimes(1);
    expect(c.lookup.mock.calls[0][0]).toEqual({ itemIds: ["a", "b", "c"], characterId: "nu" });
    const checking = btn(TRYON_COPY.checking);
    expect(checking.disabled).toBe(true);
    expect(screen.queryByText(/13/)).toBeNull();
    await act(async () => d.resolve(lk()));
    expect(costBtn()).toBeTruthy();
    expect(c.render).not.toHaveBeenCalled();
  });

  it("render is called only after the paid tap", async () => {
    localStorage.setItem(AI_RENDER_NOTICE_KEY, "1");
    const c = makeClient();
    const m = mount(c);
    await openPanel();
    m.again({ characterId: "nam" });
    await flush();
    m.again({ characterId: "nam", load: loaded({}, 99) });
    await flush();
    expect(c.render).not.toHaveBeenCalled();
    expect(c.lookup.mock.calls.at(-1)?.[0].characterId).toBe("nam");
    fireEvent.click(costBtn());
    await waitFor(() => expect(c.render).toHaveBeenCalledTimes(1));
  });
});

describe("TryOnPanel: cost and picture", () => {
  it("shows the lookup cost (13)", async () => {
    const c = makeClient();
    mount(c);
    await openPanel();
    expect(costBtn(13).textContent).toBe("Vẽ lên nhân vật · 13 credit");
  });

  it("shows the lookup cost, not the price table (9 vs 13)", async () => {
    const c = makeClient();
    c.lookup.mockResolvedValue(lk({ cost: 9 }));
    mount(c);
    await openPanel();
    expect(costBtn(9)).toBeTruthy();
    expect(screen.queryByText(/13 credit/)).toBeNull();
  });

  it("cost 0 shows the cached picture and 0 credit without render", async () => {
    const c = makeClient();
    c.lookup.mockResolvedValue(lk({ cost: 0, renderId: "r9" }));
    mount(c);
    await openPanel();
    const img = (await screen.findByRole("img")) as HTMLImageElement;
    expect(img.alt).toBe("Nhân vật nữ mặc bộ đồ");
    expect(c.image.mock.calls[0][0]).toBe("r9");
    expect(screen.getByText(TRYON_COPY.cached)).toBeTruthy();
    expect(c.render).not.toHaveBeenCalled();
  });

  it("lists not-shown ids by item name before the tap and after the render", async () => {
    localStorage.setItem(AI_RENDER_NOTICE_KEY, "1");
    const c = makeClient();
    c.lookup.mockResolvedValue(lk({ notShown: ["c", "zzz"] }));
    c.render.mockResolvedValue(result({ notShown: ["a", "c"] }));
    mount(c);
    await openPanel();
    expect(screen.getByText("Không hiển thị: Vòng cổ.")).toBeTruthy();
    fireEvent.click(costBtn());
    expect(await screen.findByText("Không hiển thị: Áo sơ mi, Vòng cổ.")).toBeTruthy();
  });

  it("stale cached render shows the hint and a redraw button", async () => {
    const c = makeClient();
    c.lookup.mockResolvedValue(lk({ cost: 0, renderId: "r9", stale: true }));
    mount(c);
    await openPanel();
    expect(screen.getByText(TRYON_COPY.stale)).toBeTruthy();
    expect(btn(TRYON_COPY.redraw.label(13))).toBeTruthy();
  });

  it("done after render shows the picture and refreshes credits once", async () => {
    localStorage.setItem(AI_RENDER_NOTICE_KEY, "1");
    const c = makeClient();
    const m = mount(c);
    await openPanel();
    fireEvent.click(costBtn());
    expect(await screen.findByRole("img")).toBeTruthy();
    expect(c.image.mock.calls[0][0]).toBe("r1");
    expect(m.p.onSpent).toHaveBeenCalledTimes(1);
  });

  it("unmount revokes the blob URL", async () => {
    const c = makeClient();
    c.lookup.mockResolvedValue(lk({ cost: 0, renderId: "r9" }));
    const m = mount(c);
    await openPanel();
    await screen.findByRole("img");
    m.unmount();
    expect(revoke).toHaveBeenCalledWith("blob:x");
  });

  it("image failure: message and retry calls image again, not render", async () => {
    const c = makeClient();
    c.lookup.mockResolvedValue(lk({ cost: 0, renderId: "r9" }));
    c.image.mockRejectedValueOnce(new ApiError(502, "unexpected"));
    mount(c);
    await openPanel();
    expect(await screen.findByText(TRYON_COPY.image.failed)).toBeTruthy();
    fireEvent.click(btn(TRYON_COPY.retry));
    expect(await screen.findByRole("img")).toBeTruthy();
    expect(c.image).toHaveBeenCalledTimes(2);
    expect(c.render).not.toHaveBeenCalled();
  });

  it("image 404 re-runs the lookup", async () => {
    const c = makeClient();
    c.lookup.mockResolvedValueOnce(lk({ cost: 0, renderId: "gone" }));
    c.image.mockRejectedValueOnce(new ApiError(404, "unexpected"));
    mount(c);
    await openPanel();
    await waitFor(() => expect(c.lookup).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(TRYON_COPY.withCost(13))).toBeTruthy();
    expect(c.render).not.toHaveBeenCalled();
  });
});

describe("TryOnPanel: notice", () => {
  it("shows before the first paid tap, sends nothing until accepted", async () => {
    const c = makeClient();
    mount(c);
    await openPanel();
    fireEvent.click(costBtn());
    expect(screen.getByRole("dialog").textContent).toContain(TRYON_COPY.notice.body);
    expect(c.render).not.toHaveBeenCalled();
    fireEvent.click(btn(TRYON_COPY.notice.accept(13)));
    await waitFor(() => expect(c.render).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem(AI_RENDER_NOTICE_KEY)).toBe("1");
    expect(c.render.mock.calls[0][0]).toEqual({
      itemIds: ["a", "b", "c"],
      characterId: "nu",
      redraw: false,
    });
    expect(c.render.mock.calls[0][1]).toBeTruthy();
  });

  it("Để sau sends nothing and the next paid tap shows the notice again", async () => {
    const c = makeClient();
    mount(c);
    await openPanel();
    fireEvent.click(costBtn());
    fireEvent.click(btn(TRYON_COPY.notice.later));
    expect(c.render).not.toHaveBeenCalled();
    expect(localStorage.getItem(AI_RENDER_NOTICE_KEY)).toBeNull();
    fireEvent.click(costBtn());
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("accepted once: the paid tap sends without the notice", async () => {
    localStorage.setItem(AI_RENDER_NOTICE_KEY, "1");
    const c = makeClient();
    mount(c);
    await openPanel();
    fireEvent.click(costBtn());
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(c.render).toHaveBeenCalledTimes(1));
  });
});

describe("TryOnPanel: generating and failures", () => {
  beforeEach(() => localStorage.setItem(AI_RENDER_NOTICE_KEY, "1"));

  it("generating: status, skeleton, disabled button; busy +1 then -1", async () => {
    const c = makeClient();
    const d = deferred<RenderResult>();
    c.render.mockReturnValue(d.promise);
    const m = mount(c);
    await openPanel();
    fireEvent.click(costBtn());
    const status = await screen.findByRole("status");
    expect(status.textContent).toBe(TRYON_COPY.generating);
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(document.querySelector(".outfit-render-skeleton")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Xem trên nhân vật/ })).toBeNull();
    expect(m.p.onBusy).toHaveBeenCalledWith(1);
    await act(async () => d.resolve(result()));
    await screen.findByRole("img");
    expect(m.p.onBusy).toHaveBeenLastCalledWith(-1);
  });

  it("generating longer than TRYON_SLOW_MS shows the slow note; still one render call", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const c = makeClient();
    c.render.mockReturnValue(new Promise(() => {}));
    mount(c);
    await openPanel();
    fireEvent.click(costBtn());
    await flush();
    expect(screen.queryByText(TRYON_COPY.slow)).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TRYON_SLOW_MS);
    });
    expect(screen.getByText(TRYON_COPY.slow)).toBeTruthy();
    expect(c.render).toHaveBeenCalledTimes(1);
  });

  it("failed definitively: copy, no charge, retry uses a new key", async () => {
    const c = makeClient();
    c.render.mockRejectedValueOnce(new AiSettingsError(502, "provider_unavailable"));
    mount(c);
    await openPanel();
    fireEvent.click(costBtn());
    expect(await screen.findByText(TRYON_COPY.noCharge)).toBeTruthy();
    expect(screen.getByText(new RegExp(TRYON_COPY.failed))).toBeTruthy();
    fireEvent.click(btn(TRYON_COPY.retry));
    await waitFor(() => expect(c.render).toHaveBeenCalledTimes(2));
    expect(c.render.mock.calls[1][1]).not.toBe(c.render.mock.calls[0][1]);
  });

  it("failed with an unknown outcome: retry is free and reuses the key", async () => {
    const c = makeClient();
    c.render.mockRejectedValueOnce(new AiSettingsError(0, "network"));
    mount(c);
    await openPanel();
    fireEvent.click(costBtn());
    expect(await screen.findByText(TRYON_COPY.retryFree)).toBeTruthy();
    expect(localStorage.getItem(RENDER_OPS_KEY)).toBeTruthy();
    fireEvent.click(btn(TRYON_COPY.retry));
    await waitFor(() => expect(c.render).toHaveBeenCalledTimes(2));
    expect(c.render.mock.calls[1][1]).toBe(c.render.mock.calls[0][1]);
  });

  it("402 from the server shows the out-of-credit note without a retry", async () => {
    const c = makeClient();
    c.render.mockRejectedValueOnce(new AiSettingsError(402, "credits_exhausted"));
    mount(c);
    await openPanel();
    fireEvent.click(costBtn());
    expect(await screen.findByText(CREDITS_COPY.states.outOfCredit)).toBeTruthy();
    expect(screen.queryByRole("button", { name: TRYON_COPY.retry })).toBeNull();
  });

  it("collapsing the card during generating does not abort; late result is ignored; reopening looks up again", async () => {
    const c = makeClient();
    const d = deferred<RenderResult>();
    c.render.mockReturnValue(d.promise);
    const m = mount(c);
    await openPanel();
    fireEvent.click(costBtn());
    await waitFor(() => expect(c.render).toHaveBeenCalled());
    expect(c.render.mock.calls[0][2]).toBeUndefined();
    m.unmount();
    await act(async () => d.resolve(result()));
    expect(screen.queryByRole("img")).toBeNull();
    mount(c);
    await openPanel();
    expect(c.lookup).toHaveBeenCalledTimes(2);
    expect(c.render).toHaveBeenCalledTimes(1);
  });

  it("redraw without enough credits: the redraw button is shown disabled with the reason", async () => {
    const c = makeClient();
    c.lookup.mockResolvedValue(lk({ cost: 0, renderId: "r9" }));
    mount(c, { load: loaded({}, 5) });
    await openPanel();
    await screen.findByRole("img");
    expect(btn(TRYON_COPY.redraw.label(13)).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe(TRYON_COPY.blocked.short(5, 13));
    expect(c.render).not.toHaveBeenCalled();
  });

  it("redraw: confirm line, cancel sends nothing, confirm sends redraw with a new key, old picture stays", async () => {
    const c = makeClient();
    c.lookup.mockResolvedValue(lk({ cost: 0, renderId: "r9", stale: true }));
    const d = deferred<RenderResult>();
    c.render.mockReturnValue(d.promise);
    mount(c);
    await openPanel();
    await screen.findByRole("img");
    fireEvent.click(btn(TRYON_COPY.redraw.label(13)));
    expect(screen.getByText(TRYON_COPY.redraw.confirm(13))).toBeTruthy();
    fireEvent.click(btn(TRYON_COPY.redraw.cancel));
    expect(c.render).not.toHaveBeenCalled();
    fireEvent.click(btn(TRYON_COPY.redraw.label(13)));
    fireEvent.click(btn(TRYON_COPY.redraw.label(13)));
    await waitFor(() => expect(c.render).toHaveBeenCalledTimes(1));
    expect(c.render.mock.calls[0][0].redraw).toBe(true);
    // The key belongs to the redraw intent's fingerprint, not to a normal render of the same outfit.
    const base = { itemIds: ["a", "b", "c"], characterId: "nu" };
    const normalFp = await renderFingerprint({ ...base, redraw: false });
    const redrawFp = await renderFingerprint({ ...base, redraw: true });
    const stored = JSON.parse(localStorage.getItem(RENDER_OPS_KEY) ?? "[]") as {
      fp: string;
      key: string;
    }[];
    expect(stored.find((e) => e.fp === normalFp)).toBeUndefined();
    expect(stored.find((e) => e.fp === redrawFp)?.key).toBe(c.render.mock.calls[0][1]);
    expect(document.querySelector(".outfit-render-frame--stale")).toBeTruthy();
    await act(async () => d.resolve(result({ renderId: "r10" })));
    await waitFor(() => expect(c.image).toHaveBeenLastCalledWith("r10", expect.anything()));
  });
});

describe("TryOnPanel: pieces change while generating", () => {
  it("re-runs the free lookup for the new pieces when the render finishes; never renders again", async () => {
    localStorage.setItem(AI_RENDER_NOTICE_KEY, "1");
    const c = makeClient();
    const d = deferred<RenderResult>();
    c.render.mockReturnValue(d.promise);
    const m = mount(c);
    await openPanel();
    fireEvent.click(costBtn());
    await waitFor(() => expect(c.render).toHaveBeenCalledTimes(1));
    expect(c.lookup).toHaveBeenCalledTimes(1);
    // A shuffle swaps one piece while the card (and the panel) stay mounted.
    const swapped = [pieces[0], pieces[1], piece("d", "Vòng tay", "Vòng tay")];
    m.rerender(<TryOnPanel {...m.p} pieces={swapped} />);
    await flush();
    expect(c.lookup).toHaveBeenCalledTimes(1);
    await act(async () => d.resolve(result({ renderId: "r1" })));
    await waitFor(() => expect(c.lookup).toHaveBeenCalledTimes(2));
    expect(c.lookup.mock.calls[1][0]).toEqual({ itemIds: ["a", "b", "d"], characterId: "nu" });
    expect(c.render).toHaveBeenCalledTimes(1);
  });
});

describe("TryOnPanel: blocked states", () => {
  const blockedCase = async (load: AiLoad, c = makeClient()) => {
    const m = mount(c, { load });
    await openPanel();
    expect(btn(TRYON_COPY.open).disabled).toBe(true);
    expect(c.render).not.toHaveBeenCalled();
    return m;
  };

  it("total below the cost shows how many credits are left", async () => {
    await blockedCase(loaded({}, 5));
    expect(screen.getByText("Còn 5 credit, chưa đủ 13 credit để vẽ.")).toBeTruthy();
  });

  it("no credits shows the out-of-credit copy", async () => {
    await blockedCase(loaded({}, 0));
    expect(screen.getByText(CREDITS_COPY.states.outOfCredit)).toBeTruthy();
  });

  it("welcome pending", async () => {
    await blockedCase(loaded({ welcome: "pending" }, 0));
    expect(screen.getByText(CREDITS_COPY.states.welcomePending)).toBeTruthy();
  });

  it("AI off: message, button visible and disabled; a cached picture still shows", async () => {
    await blockedCase(loaded({ render: { provider: null, capReached: false, enabled: true } }));
    expect(screen.getByText(TRYON_COPY.blocked.aiOff)).toBeTruthy();
    cleanup();
    const c = makeClient();
    c.lookup.mockResolvedValue(lk({ cost: 0, renderId: "r9" }));
    mount(c, { load: loaded({ render: { provider: null, capReached: false, enabled: true } }) });
    await openPanel();
    expect(await screen.findByRole("img")).toBeTruthy();
  });

  const OFF = { provider: "openai", capReached: false, enabled: false } as const;

  it("try-on off: message replaces the draw button", async () => {
    const c = makeClient();
    mount(c, { load: loaded({ render: OFF }) });
    await openPanel();
    expect(screen.queryByRole("button", { name: /Xem trên nhân vật/ })).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe(TRYON_COPY.blocked.tryOnOff);
    expect(c.render).not.toHaveBeenCalled();
  });

  it("try-on off: a cached picture still shows", async () => {
    const c = makeClient();
    c.lookup.mockResolvedValue(lk({ cost: 0, renderId: "r9" }));
    mount(c, { load: loaded({ render: OFF }) });
    await openPanel();
    expect(await screen.findByRole("img")).toBeTruthy();
    expect(screen.queryByText(TRYON_COPY.blocked.tryOnOff)).toBeNull();
    expect(screen.queryByRole("button", { name: /vẽ lại/i })).toBeNull();
  });

  it("409 tryon_off from the render call shows the off state", async () => {
    const c = makeClient();
    localStorage.setItem(AI_RENDER_NOTICE_KEY, "1");
    c.render.mockRejectedValueOnce(new AiSettingsError(409, "tryon_off"));
    mount(c);
    await openPanel();
    fireEvent.click(costBtn());
    expect(await screen.findByText(TRYON_COPY.blocked.tryOnOff)).toBeTruthy();
    expect(screen.queryByRole("button", { name: TRYON_COPY.retry })).toBeNull();
  });

  it("cap reached", async () => {
    await blockedCase(loaded({ render: { provider: "openai", capReached: true, enabled: true } }));
    expect(screen.getByText(CREDITS_COPY.states.capOff)).toBeTruthy();
  });

  it("credits load error: note and retry", async () => {
    const m = await blockedCase({ state: "error", code: "internal" });
    expect(screen.getByText(TRYON_COPY.creditsFailed)).toBeTruthy();
    fireEvent.click(btn(TRYON_COPY.retry));
    expect(m.p.onCreditsRetry).toHaveBeenCalledTimes(1);
  });

  it("lookup 409 not_configured", async () => {
    const c = makeClient();
    c.lookup.mockRejectedValue(new AiSettingsError(409, "not_configured"));
    mount(c);
    await openPanel();
    expect(await screen.findByText(TRYON_COPY.blocked.notConfigured)).toBeTruthy();
  });

  it("cost 0 with no render: nothing to draw, no button", async () => {
    const c = makeClient();
    c.lookup.mockResolvedValue(lk({ cost: 0, renderId: null }));
    mount(c);
    await openPanel();
    expect(await screen.findByText(TRYON_COPY.blocked.nothingToDraw)).toBeTruthy();
    expect(screen.queryByRole("button", { name: TRYON_COPY.open })).toBeNull();
  });

  it("lookup failure: note and retry runs the lookup again, not render", async () => {
    const c = makeClient();
    c.lookup.mockRejectedValueOnce(new AiSettingsError(500, "internal"));
    mount(c);
    await openPanel();
    expect(await screen.findByText(TRYON_COPY.lookupFailed)).toBeTruthy();
    fireEvent.click(btn(TRYON_COPY.retry));
    expect(await screen.findByText(TRYON_COPY.withCost(13))).toBeTruthy();
    expect(c.lookup).toHaveBeenCalledTimes(2);
    expect(c.render).not.toHaveBeenCalled();
  });

  it("no character: the toggle is disabled", () => {
    mount(makeClient(), { characterId: null });
    expect(btn(TRYON_COPY.open).disabled).toBe(true);
  });
});
