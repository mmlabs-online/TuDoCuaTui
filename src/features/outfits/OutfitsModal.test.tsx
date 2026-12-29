import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AiSettingsError } from "@/data/aiSettings";
import type { CreditView } from "@/data/aiCredits";
import { CREDITS_COPY, aiErrorMessage } from "@/features/settings/copy";
import type { AiSuggestInput, AiSuggestResult } from "@/data/aiOutfits";
import { aiPoolSeed, candidatePool } from "./suggest";
import { OUTFITS_COPY } from "./copy";
import { OutfitsModal, WEATHER_WAIT_MS } from "./OutfitsModal";
import { WEATHER_PLACE_KEY } from "./weatherPlace";
import type { Weather, WeatherClient } from "@/data/weather";
import type { AiCharacter, AiRenderClient, RenderLookup } from "@/data/aiRender";
import { CHARACTER_KEY, AI_RENDER_NOTICE_KEY } from "./tryOnPrefs";
import { TRYON_COPY } from "./copy";
import { OCCASION_IDS, OCCASION_LABELS } from "@/constants/occasions";
import { OUTFIT_COLOR_IDS } from "@/constants/outfitColors";
import { COLOR_FROM_DB } from "@/data/mappers";
import type { Item } from "@/types/item";

const NOW = Date.UTC(2026, 6, 15, 5);
const NOV = Date.UTC(2026, 10, 20, 5);
let n = 0;
const mk = (category: string, over: Partial<Item> = {}): Item => ({
  id: `m${++n}`,
  name: `${category} số ${n}`,
  category,
  status: "Đang dùng",
  colors: [],
  seasons: [],
  brand: "",
  size: "",
  location: "",
  price: 0,
  purchaseDate: "",
  material: "",
  tags: [],
  notes: "",
  photo: "",
  wearCount: 5,
  lastWorn: "2026-03-01",
  createdAt: "2026-01-01",
  ...over,
});
const dresses = (k: number, over: Partial<Item> = {}) =>
  Array.from({ length: k }, () => mk("Đầm", over));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

/** Filters start folded into a summary once there are outfits; most tests work with them open. */
const openFilters = () => {
  const edit = screen.queryByRole("button", { name: OUTFITS_COPY.filters.edit });
  if (edit) fireEvent.click(edit);
};
const withFilters = <T,>(view: T): T => {
  openFilters();
  return view;
};
const shown = () =>
  [...document.querySelectorAll(".outfit-name")].map((e) => e.textContent).join("|");
const renderModal = (items: Item[], onOpenItem = vi.fn(), onClose = vi.fn()) =>
  withFilters(render(<OutfitsModal items={items} onClose={onClose} onOpenItem={onOpenItem} />));

test("shows 3 outfits", () => {
  renderModal([...dresses(6), mk("Giày/dép")]);
  expect(document.querySelectorAll(".outfit-card")).toHaveLength(3);
  expect(screen.getByRole("heading", { name: OUTFITS_COPY.title })).toBeTruthy();
});

test("shows reasons", () => {
  renderModal(dresses(1, { wearCount: 0, lastWorn: "", seasons: ["Hạ"] }));
  expect(screen.getByText(OUTFITS_COPY.reasons.season("Hạ"))).toBeTruthy();
  expect(screen.queryByText("Chưa mặc lần nào")).toBeNull();
  expect(screen.queryByText("Lâu chưa mặc")).toBeNull();
});

test("Đổi gợi ý shows a different set", () => {
  renderModal(dresses(6));
  const before = shown();
  fireEvent.click(screen.getByRole("button", { name: OUTFITS_COPY.shuffle }));
  expect(shown()).not.toBe(before);
});

test("clicking a piece calls onOpenItem with that item", () => {
  const item = mk("Đầm", { name: "Đầm hoa" });
  const onOpenItem = vi.fn();
  renderModal([item], onOpenItem);
  fireEvent.click(screen.getByRole("button", { name: OUTFITS_COPY.openItem("Đầm hoa") }));
  expect(onOpenItem).toHaveBeenCalledWith(item);
});

test("shows the empty state", () => {
  renderModal([mk("Áo")]);
  expect(screen.getByText(OUTFITS_COPY.empty.title)).toBeTruthy();
  expect(screen.getByText(OUTFITS_COPY.empty.body)).toBeTruthy();
  expect(screen.queryByRole("button", { name: OUTFITS_COPY.shuffle })).toBeNull();
});

test("close button calls onClose", () => {
  const onClose = vi.fn();
  renderModal([], vi.fn(), onClose);
  fireEvent.click(screen.getByRole("button", { name: OUTFITS_COPY.close }));
  expect(onClose).toHaveBeenCalled();
});

test("shows the category icon when an item has no photo", () => {
  renderModal(dresses(1));
  expect(document.querySelector(".outfit-thumb img")).toBeNull();
  expect(document.querySelector(".outfit-thumb")?.textContent).toBe("❀");
});

const W = (over: Partial<Weather> = {}): Weather => ({
  place: "da-lat",
  date: "2026-07-15",
  minC: 15,
  maxC: 20,
  rainChance: 70,
  ...over,
});
const client = (impl: () => Promise<Weather>) => {
  const today = vi.fn(impl);
  return { today, client: { today } as WeatherClient };
};
const renderW = (items: Item[], weather?: WeatherClient) =>
  withFilters(
    render(<OutfitsModal items={items} onClose={vi.fn()} onOpenItem={vi.fn()} weather={weather} />),
  );
const settle = () => act(async () => {});

test("no weather prop: picker hidden", () => {
  renderW(dresses(3));
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(document.querySelectorAll(".outfit-card")).toHaveLength(3);
});

test("off by default: no weather call", () => {
  const { today, client: c } = client(async () => W());
  renderW(dresses(3), c);
  expect(today).not.toHaveBeenCalled();
  expect(document.querySelectorAll(".outfit-card")).toHaveLength(3);
  expect((screen.getByRole("combobox") as HTMLSelectElement).selectedOptions[0].textContent).toBe(
    OUTFITS_COPY.weather.off,
  );
});

test("picking a place stores it and fetches weather", async () => {
  const { today, client: c } = client(async () => W());
  renderW(dresses(3), c);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "da-lat" } });
  await settle();
  expect(localStorage.getItem(WEATHER_PLACE_KEY)).toBe("da-lat");
  expect(today).toHaveBeenCalledTimes(1);
  expect(today).toHaveBeenCalledWith("da-lat");
});

test("shows the weather summary and credit", async () => {
  localStorage.setItem(WEATHER_PLACE_KEY, "da-lat");
  const { client: c } = client(async () => W());
  renderW(dresses(3), c);
  await settle();
  expect(screen.getByText(/Đà Lạt · 15–20°C · Mưa 70%/)).toBeTruthy();
  const link = screen.getByRole("link", { name: "Open-Meteo" });
  expect(link.getAttribute("href")).toBe("https://open-meteo.com/");
  expect(link.getAttribute("rel")).toContain("noopener");
});

test("cold weather adds Khoác in July", async () => {
  localStorage.setItem(WEATHER_PLACE_KEY, "da-lat");
  const { client: c } = client(async () => W({ maxC: 20 }));
  renderW([...dresses(3), mk("Khoác")], c);
  await settle();
  expect(screen.getAllByText("Khoác").length).toBeGreaterThan(0);
  // 3 chips plus the heading, which now also reads "Trời lạnh" (BUG-012).
  expect(screen.getAllByText(OUTFITS_COPY.reasons.cold).length).toBe(4);
});

test("failing weather client still shows outfits and a short note", async () => {
  localStorage.setItem(WEATHER_PLACE_KEY, "da-lat");
  const { client: c } = client(async () => {
    throw new Error("down");
  });
  renderW(dresses(3), c);
  await settle();
  expect(document.querySelectorAll(".outfit-card")).toHaveLength(3);
  expect(screen.getByText(OUTFITS_COPY.weather.unavailable)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("slow weather client: outfits appear after WEATHER_WAIT_MS", async () => {
  localStorage.setItem(WEATHER_PLACE_KEY, "da-lat");
  const { client: c } = client(() => new Promise<Weather>(() => {}));
  renderW(dresses(3), c);
  expect(screen.getByText(OUTFITS_COPY.weather.loading)).toBeTruthy();
  expect(document.querySelectorAll(".outfit-card")).toHaveLength(0);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(WEATHER_WAIT_MS);
  });
  expect(document.querySelectorAll(".outfit-card")).toHaveLength(3);
  expect(screen.getByText(OUTFITS_COPY.weather.unavailable)).toBeTruthy();
});

// ---- F-704.5: AI toggle ----
const viewOf = (o: Partial<CreditView> = {}, total = 5): CreditView => ({
  balance: { period: "2026-12", monthly: total, lasting: 0, total },
  welcome: "approved",
  capReached: false,
  costs: { photo_fill: 1, suggest: 1, outfit_render: 13 },
  provider: "gemini",
  render: { provider: "openai", capReached: false, enabled: true },
  ...o,
});
const viewReady = viewOf();
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const aiProps = (get: () => Promise<CreditView> = async () => viewReady) => ({
  credits: { get: vi.fn(get) },
  outfits: {
    suggest: vi.fn<(i: AiSuggestInput, s?: AbortSignal) => Promise<AiSuggestResult>>(),
  },
});
type AiP = ReturnType<typeof aiProps>;
const renderAi = (items: Item[], ai: AiP | undefined, weather?: WeatherClient) =>
  withFilters(
    render(
      <OutfitsModal
        items={items}
        onClose={vi.fn()}
        onOpenItem={vi.fn()}
        weather={weather}
        ai={ai}
      />,
    ),
  );
const sw = () =>
  screen.getByRole("switch", { name: new RegExp(OUTFITS_COPY.ai.toggle) }) as HTMLInputElement;
const aiItems = () => [...dresses(6), mk("Giày/dép")];
const ids = (items: Item[], weather?: Weather) =>
  candidatePool(items, { now: NOW, seed: aiPoolSeed(NOW, 0), weather }).map((i) => i.id);
const pick = (
  items: Item[],
  from: number,
  reason = "Hợp trời nóng",
): AiSuggestResult["outfits"][number] => ({
  itemIds: [ids(items)[from]],
  reason,
});
const three = (items: Item[], reason?: string): AiSuggestResult => ({
  outfits: [pick(items, 0, reason), pick(items, 1, reason), pick(items, 2, reason)],
});
const turnOn = async () => {
  fireEvent.click(sw());
  await settle();
};
const aiCards = () => [...document.querySelectorAll(".outfit-card")];
const hasChip = () => screen.queryAllByText(OUTFITS_COPY.ai.chip).length;

test.each([
  ["no ai prop", undefined],
  ["get pending", aiProps(() => new Promise<CreditView>(() => {}))],
])("toggle hidden while loading or without ai: %s", async (_n, ai) => {
  renderAi(aiItems(), ai);
  await settle();
  expect(screen.queryByRole("switch")).toBeNull();
});

test("load error: toggle disabled with the misconfigured reason", async () => {
  renderAi(
    aiItems(),
    aiProps(async () => {
      throw new AiSettingsError(503, "server_misconfigured");
    }),
  );
  await settle();
  expect(sw().disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toBe(aiErrorMessage("server_misconfigured"));
});

test("AI toggle enabled from credits alone, with the cost in its label", async () => {
  renderAi(aiItems(), aiProps());
  await settle();
  expect(sw().disabled).toBe(false);
  expect(sw().closest("label")!.textContent).toContain(CREDITS_COPY.cost(1));
});

test.each([
  ["cap reached", viewOf({ capReached: true }), CREDITS_COPY.states.capOff],
  ["welcome pending", viewOf({ welcome: "pending" }, 0), CREDITS_COPY.states.welcomePending],
  ["out of credit", viewOf({}, 0), CREDITS_COPY.states.outOfCredit],
])("%s: disabled toggle, the reason shown, suggester never called", async (_n, v, text) => {
  const ai = aiProps(async () => v);
  renderAi(aiItems(), ai);
  await settle();
  expect(sw().disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toBe(text);
  fireEvent.click(sw());
  await settle();
  expect(ai.outfits.suggest).not.toHaveBeenCalled();
});

test("shuffle and re-run labels carry the cost only while AI is on", async () => {
  const items = aiItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  renderAi(items, ai);
  await settle();
  expect(screen.getByRole("button", { name: OUTFITS_COPY.shuffle })).toBeTruthy();
  await turnOn();
  expect(
    screen.getByRole("button", { name: `${OUTFITS_COPY.shuffle} ${CREDITS_COPY.cost(1)}` }),
  ).toBeTruthy();
});

test("credits are refreshed after a settled suggest", async () => {
  const items = aiItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  renderAi(items, ai);
  await settle();
  expect(ai.credits.get).toHaveBeenCalledTimes(1);
  await turnOn();
  await settle();
  expect(ai.credits.get).toHaveBeenCalledTimes(2);
});

test("a credits_exhausted answer uses the credit text and flips the toggle state", async () => {
  let total = 1;
  const ai = aiProps(async () => viewOf({}, total));
  ai.outfits.suggest.mockImplementation(async () => {
    total = 0;
    throw new AiSettingsError(402, "credits_exhausted");
  });
  renderAi(aiItems(), ai);
  await settle();
  await turnOn();
  expect(screen.getByRole("status").textContent).toBe(OUTFITS_COPY.ai.note("credits_exhausted"));
  expect(OUTFITS_COPY.ai.note("credits_exhausted")).toContain("hết credit");
  await settle();
  expect(screen.getByRole("alert").textContent).toBe(CREDITS_COPY.states.outOfCredit);
});

async function renderSpent() {
  const items = aiItems();
  let total = 1;
  const ai = aiProps(async () => viewOf({}, total));
  ai.outfits.suggest.mockImplementation(async () => {
    total = 0;
    return three(items);
  });
  renderAi(items, ai);
  await settle();
  await turnOn();
  await settle();
  expect(hasChip()).toBeGreaterThan(0);
  return ai;
}

test("after the last credit is spent, shuffle shows the rule set and makes no AI call", async () => {
  const ai = await renderSpent();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${OUTFITS_COPY.shuffle}`) }));
  await settle();
  expect(aiCards().length).toBeGreaterThan(0);
  expect(hasChip()).toBe(0);
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
});

test("after the last credit is spent, changing the occasion shows rule cards and no stale text", async () => {
  await renderSpent();
  pickOcc(OCCASION_LABELS.hen_ho);
  await settle();
  expect(screen.queryByText(OUTFITS_COPY.ai.stale)).toBeNull();
  expect(aiCards().length).toBeGreaterThan(0);
  expect(hasChip()).toBe(0);
});

test("toggle hidden when the rule set is empty", async () => {
  renderAi([mk("Áo")], aiProps());
  await settle();
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.getByText(OUTFITS_COPY.empty.title)).toBeTruthy();
});

test("toggle is off on open and makes no call", async () => {
  const ai = aiProps();
  renderAi(aiItems(), ai);
  await settle();
  expect(sw().checked).toBe(false);
  expect(ai.outfits.suggest).not.toHaveBeenCalled();
});

test("AI on: sends pool ids, season DB id and weather flags", async () => {
  const items = aiItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  renderAi(items, ai);
  await settle();
  await turnOn();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  const [input, signal] = ai.outfits.suggest.mock.calls[0];
  expect(input.candidateIds).toEqual(ids(items));
  expect(input.season).toBe("summer");
  expect(input.weather).toEqual({ cold: false, hot: false, rain: false });
  expect(input.avoidIds).toEqual([]);
  expect(signal).toBeInstanceOf(AbortSignal);
});

test("AI on: shows AI outfits with chip and reason", async () => {
  const items = aiItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items, "Nhẹ và mát"));
  renderAi(items, ai);
  await settle();
  await turnOn();
  expect(aiCards()).toHaveLength(3);
  expect(hasChip()).toBe(3);
  expect(screen.getAllByText("Nhẹ và mát")).toHaveLength(3);
  expect(screen.queryByText("Lâu chưa mặc")).toBeNull();
  expect(screen.queryByText("Chưa mặc lần nào")).toBeNull();
});

test("loading: cards stay dimmed, shuffle disabled", async () => {
  const items = aiItems();
  const ai = aiProps();
  const d = deferred<AiSuggestResult>();
  ai.outfits.suggest.mockReturnValue(d.promise);
  renderAi(items, ai);
  await settle();
  await turnOn();
  const list = document.querySelector(".outfit-list")!;
  expect(aiCards()).toHaveLength(3);
  expect(list.getAttribute("aria-busy")).toBe("true");
  expect(screen.getByRole("status").textContent).toBe(OUTFITS_COPY.ai.loading);
  const btn = screen.getByRole("button", {
    name: new RegExp(`^${OUTFITS_COPY.shuffle}`),
  }) as HTMLButtonElement;
  expect(btn.disabled).toBe(true);
  await act(async () => d.resolve(three(items)));
  expect(list.getAttribute("aria-busy")).toBe("false");
  expect(btn.disabled).toBe(false);
});

test.each([
  ["rate_limited", 429],
  ["provider_rate_limited", 429],
  ["ai_busy", 503],
  ["not_configured", 409],
  ["credits_exhausted", 402],
  ["welcome_pending", 402],
  ["ai_cap_reached", 503],
  ["request_timeout", 408],
  ["provider_bad_response", 502],
  ["network", 0],
  ["internal", 500],
] as const)("AI error %s: rule cards plus note", async (code, status) => {
  const ai = aiProps();
  ai.outfits.suggest.mockRejectedValue(new AiSettingsError(status, code));
  renderAi(aiItems(), ai);
  await settle();
  await turnOn();
  expect(screen.getByRole("status").textContent).toBe(OUTFITS_COPY.ai.note(code));
  expect(aiCards()).toHaveLength(3);
  expect(hasChip()).toBe(0);
});

test("no settings link anywhere in the note", async () => {
  const ai = aiProps();
  ai.outfits.suggest.mockRejectedValue(new AiSettingsError(429, "rate_limited"));
  renderAi(aiItems(), ai);
  await settle();
  await turnOn();
  expect(screen.getByRole("status").textContent).toBe(OUTFITS_COPY.ai.note("rate_limited"));
  expect(screen.queryByText(/Mở cài đặt/)).toBeNull();
});

test("AI error: a plain Error maps to internal", async () => {
  const ai = aiProps();
  ai.outfits.suggest.mockRejectedValue(new Error("boom"));
  renderAi(aiItems(), ai);
  await settle();
  await turnOn();
  expect(screen.getByRole("status").textContent).toBe(OUTFITS_COPY.ai.note("internal"));
});

test.each([
  ["no outfits", () => ({ outfits: [] })],
  ["unknown id", () => ({ outfits: [{ itemIds: ["nope"], reason: "x" }] })],
])("empty AI result: rule cards, no note (%s)", async (_n, answer) => {
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(answer());
  renderAi(aiItems(), ai);
  await settle();
  await turnOn();
  expect(aiCards()).toHaveLength(3);
  expect(hasChip()).toBe(0);
  expect(screen.getByRole("status").textContent).toBe("");
});

test("shuffle with AI on: sends avoidIds and shows the new set", async () => {
  const items = aiItems();
  const ai = aiProps();
  const a: AiSuggestResult = { outfits: [pick(items, 0, "Bộ A")] };
  const b: AiSuggestResult = { outfits: [pick(items, 3, "Bộ B")] };
  ai.outfits.suggest.mockResolvedValueOnce(a).mockResolvedValueOnce(b);
  renderAi(items, ai);
  await settle();
  await turnOn();
  expect(screen.getByText("Bộ A")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${OUTFITS_COPY.shuffle}`) }));
  await settle();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(2);
  expect(ai.outfits.suggest.mock.calls[1][0].avoidIds).toEqual(a.outfits[0].itemIds);
  expect(screen.getByText("Bộ B")).toBeTruthy();
  expect(screen.queryByText("Bộ A")).toBeNull();
});

test("shuffle after an AI error: avoidIds are the rule ids", async () => {
  const items = aiItems();
  const ai = aiProps();
  ai.outfits.suggest
    .mockRejectedValueOnce(new AiSettingsError(500, "internal"))
    .mockResolvedValueOnce({ outfits: [] });
  renderAi(items, ai);
  await settle();
  await turnOn();
  const onScreen = [...document.querySelectorAll(".outfit-name")].map((e) => e.textContent);
  const ruleIds = items
    .filter((i) => onScreen.includes(i.name) && i.category === "Đầm")
    .map((i) => i.id);
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${OUTFITS_COPY.shuffle}`) }));
  await settle();
  expect(ai.outfits.suggest.mock.calls[1][0].avoidIds).toEqual(expect.arrayContaining(ruleIds));
  expect(ai.outfits.suggest.mock.calls[1][0].avoidIds).toHaveLength(ruleIds.length);
});

test("late answer of an aborted call is ignored", async () => {
  const items = aiItems();
  const ai = aiProps();
  const first = deferred<AiSuggestResult>();
  ai.outfits.suggest
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ outfits: [pick(items, 3, "Bộ B")] });
  renderAi(items, ai);
  await settle();
  await turnOn();
  // Shuffle is disabled while loading, so the call is aborted by toggling off and on.
  fireEvent.click(sw());
  await settle();
  await turnOn();
  expect(ai.outfits.suggest.mock.calls[0][1]?.aborted).toBe(true);
  await act(async () => first.resolve({ outfits: [pick(items, 0, "Bộ A")] }));
  expect(screen.queryByText("Bộ A")).toBeNull();
  expect(screen.getByText("Bộ B")).toBeTruthy();
});

test("toggle off aborts, rule cards, no note", async () => {
  const items = aiItems();
  const ai = aiProps();
  const d = deferred<AiSuggestResult>();
  ai.outfits.suggest.mockReturnValue(d.promise);
  renderAi(items, ai);
  await settle();
  await turnOn();
  fireEvent.click(sw());
  await settle();
  expect(ai.outfits.suggest.mock.calls[0][1]?.aborted).toBe(true);
  expect(sw().checked).toBe(false);
  expect(aiCards()).toHaveLength(3);
  expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
  await act(async () => d.reject(new DOMException("aborted", "AbortError")));
  expect(screen.queryByRole("status")).toBeNull();
  expect(hasChip()).toBe(0);
});

test("close aborts the call", async () => {
  const ai = aiProps();
  ai.outfits.suggest.mockReturnValue(new Promise(() => {}));
  const { unmount } = renderAi(aiItems(), ai);
  await settle();
  await turnOn();
  unmount();
  expect(ai.outfits.suggest.mock.calls[0][1]?.aborted).toBe(true);
});

test("reopen: toggle off again, no new call", async () => {
  const items = aiItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  const first = renderAi(items, ai);
  await settle();
  await turnOn();
  first.unmount();
  renderAi(items, ai);
  await settle();
  expect(sw().checked).toBe(false);
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
});

test("toggle off then on: fresh call, old result not shown while loading", async () => {
  const items = aiItems();
  const ai = aiProps();
  const second = deferred<AiSuggestResult>();
  ai.outfits.suggest.mockResolvedValueOnce(three(items)).mockReturnValueOnce(second.promise);
  renderAi(items, ai);
  await settle();
  await turnOn();
  expect(hasChip()).toBe(3);
  fireEvent.click(sw());
  await settle();
  await turnOn();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(2);
  expect(hasChip()).toBe(0);
});

test("reason renders as plain text", async () => {
  const items = aiItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue({
    outfits: [pick(items, 0, "<b>x</b>\u202Eabc\u200B")],
  });
  const { container } = renderAi(items, ai);
  await settle();
  await turnOn();
  expect(screen.getByText("<b>x</b>abc")).toBeTruthy();
  expect(container.querySelector(".outfit-reason b")).toBeNull();
  expect(document.querySelector(".outfit-reason b")).toBeNull();
});

test("too few candidates: no call, no note", async () => {
  const ai = aiProps();
  renderAi([mk("Đầm")], ai);
  await settle();
  await turnOn();
  expect(ai.outfits.suggest).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toBe("");
  expect(document.querySelector('[aria-busy="true"]')).toBeNull();
});

test("weather: waits for weather, then one call with its flags", async () => {
  localStorage.setItem(WEATHER_PLACE_KEY, "da-lat");
  const items = aiItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue({ outfits: [] });
  const d = deferred<Weather>();
  const { client: c } = client(() => d.promise);
  renderAi(items, ai, c);
  await settle();
  await turnOn();
  expect(ai.outfits.suggest).not.toHaveBeenCalled();
  const w = W({ minC: 15, maxC: 20, rainChance: 80 });
  await act(async () => d.resolve(w));
  await settle();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  const [input] = ai.outfits.suggest.mock.calls[0];
  expect(input.weather).toEqual({ cold: true, hot: false, rain: true });
  expect(input.candidateIds).toEqual(ids(items, w));
});

test("AI answer shown: picking a place whose weather fails makes no second call", async () => {
  const items = aiItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  const { client: c } = client(() => Promise.reject(new Error("down")));
  renderAi(items, ai, c);
  await settle();
  await turnOn();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "da-lat" } });
  await settle();
  await settle();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  expect(hasChip()).toBe(3);
});

test("AI answer shown: switching between two places with the same flags makes no second call", async () => {
  const items = aiItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  const { client: c } = client(() => Promise.resolve(W({ minC: 22, maxC: 28, rainChance: 10 })));
  renderAi(items, ai, c);
  await settle();
  await turnOn();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  const select = screen.getByRole("combobox");
  fireEvent.change(select, { target: { value: "da-lat" } });
  await settle();
  await settle();
  fireEvent.change(select, { target: { value: "ha-noi" } });
  await settle();
  await settle();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  expect(hasChip()).toBe(3);
});

const baseTimers = () => {
  // jsdom's focus() (the Modal's mount focus) leaves a timer behind: spend it before measuring and clear after.
  renderAi(aiItems(), undefined).unmount();
  vi.clearAllTimers();
  const { unmount } = renderAi(aiItems(), undefined);
  const n = vi.getTimerCount();
  unmount();
  vi.clearAllTimers();
  return n;
};

test("weather timer cleared on close", async () => {
  localStorage.setItem(WEATHER_PLACE_KEY, "da-lat");
  const base = baseTimers();
  const { client: c } = client(() => new Promise<Weather>(() => {}));
  const { unmount } = renderAi(aiItems(), undefined, c);
  await settle();
  expect(vi.getTimerCount()).toBeGreaterThan(base);
  unmount();
  expect(vi.getTimerCount()).toBe(base);
});

test("weather timer cleared after the weather arrives", async () => {
  localStorage.setItem(WEATHER_PLACE_KEY, "da-lat");
  const base = baseTimers();
  const { client: c } = client(async () => W());
  renderAi(aiItems(), undefined, c);
  await settle();
  expect(vi.getTimerCount()).toBe(base);
});

// ---- BUG-012: heading follows the weather actually used ----
/** The temperature / season badge next to the weather line (was a standalone heading). */
const heading = () => document.querySelector(".outfit-weather-line .outfit-badge")?.textContent;
const rainBadge = () => document.querySelector(".outfit-badge--rain")?.textContent;
const novWeather = async (over: Partial<Weather>, items: Item[] = dresses(3)) => {
  vi.setSystemTime(NOV);
  localStorage.setItem(WEATHER_PLACE_KEY, "ho-chi-minh");
  const { client: c } = client(async () => W({ place: "ho-chi-minh", ...over }));
  renderW(items, c);
  await settle();
};

test("hot weather in November: heading is Trời nóng, not Mùa Đông", async () => {
  await novWeather({ minC: 25, maxC: 34, rainChance: 84 });
  expect(heading()).toBe(OUTFITS_COPY.reasons.hot);
});

test("cold weather: heading is Trời lạnh", async () => {
  await novWeather({ minC: 15, maxC: 20 });
  expect(heading()).toBe(OUTFITS_COPY.reasons.cold);
});

test("weather off in November: heading stays Mùa Đông", () => {
  vi.setSystemTime(NOV);
  renderW(dresses(3), client(async () => W()).client);
  expect(heading()).toBe("Mùa Đông");
});

test("weather failed in November: heading stays Mùa Đông", async () => {
  vi.setSystemTime(NOV);
  localStorage.setItem(WEATHER_PLACE_KEY, "ho-chi-minh");
  const { client: c } = client(async () => {
    throw new Error("down");
  });
  renderW(dresses(3), c);
  await settle();
  expect(heading()).toBe("Mùa Đông");
});

test("mild rainy day in November: heading stays Mùa Đông", async () => {
  await novWeather({ minC: 25, maxC: 30, rainChance: 84 });
  expect(heading()).toBe("Mùa Đông");
});

test("hot weather chip says Hợp mùa, never Hợp mùa Đông", async () => {
  await novWeather({ minC: 25, maxC: 34, rainChance: 84 }, dresses(3, { seasons: ["Hạ"] }));
  expect(screen.getAllByText(OUTFITS_COPY.reasons.seasonFit).length).toBe(3);
  expect(screen.queryByText("Hợp mùa Đông")).toBeNull();
});

test("AI on, hot in November: still sends the calendar season with hot=true", async () => {
  vi.setSystemTime(NOV);
  localStorage.setItem(WEATHER_PLACE_KEY, "ho-chi-minh");
  const { client: c } = client(async () => W({ place: "ho-chi-minh", minC: 25, maxC: 34 }));
  const items = aiItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  renderAi(items, ai, c);
  await settle();
  await turnOn();
  const [input] = ai.outfits.suggest.mock.calls[0];
  expect(input.season).toBe("winter");
  expect(input.weather.hot).toBe(true);
});

// ---- BUG-013: fallback note when no item fits the wanted seasons ----
test("cold weather with no cold items shows fallback note", async () => {
  await novWeather({ minC: 15, maxC: 20 }, dresses(3, { seasons: ["Hạ"] }));
  expect(document.querySelector(".outfit-fallback-note")?.textContent).toBe(
    OUTFITS_COPY.fallbackNote("Đông", { cold: true, hot: false }),
  );
});

test("cold weather with cold items does not show fallback note", async () => {
  await novWeather({ minC: 15, maxC: 20 }, dresses(3, { seasons: ["Đông"] }));
  expect(document.querySelector(".outfit-fallback-note")).toBeNull();
});

// ---- F-707.4: occasion picker, AI only on an explicit tap ----
const pickOcc = (label: string) => fireEvent.click(screen.getByRole("radio", { name: label }));
const occItems = () => [...dresses(6), mk("Giày/dép")];
const stalePlace = async () => {
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "da-lat" } });
  await settle();
  await settle();
};

test("occasion picker: Tất cả plus the five OCCASION_LABELS as radios, Tất cả checked on open", async () => {
  const ai = aiProps();
  const { client: c } = client(async () => W());
  renderAi(dresses(3), ai, c);
  await settle();
  const radios = screen.getAllByRole("radio") as HTMLInputElement[];
  expect(radios.map((r) => r.parentElement?.textContent)).toEqual([
    OUTFITS_COPY.occasion.any,
    ...OCCASION_IDS.map((id) => OCCASION_LABELS[id]),
  ]);
  expect(radios.map((r) => r.checked)).toEqual([true, false, false, false, false, false]);
});

test("picking Hẹn hò shows only items that fit it; Tất cả restores the full set", () => {
  const work = dresses(3, { tags: ["Đi làm"] });
  const date = dresses(3, { tags: ["Hẹn hò"] });
  renderModal([...work, ...date]);
  expect(document.querySelectorAll(".outfit-card")).toHaveLength(3);
  pickOcc(OCCASION_LABELS.hen_ho);
  const names = shown();
  expect(names).not.toBe("");
  for (const i of work) expect(names).not.toContain(i.name);
  expect(document.querySelectorAll(".outfit-card")).toHaveLength(3);
  pickOcc(OUTFITS_COPY.occasion.any);
  expect(document.querySelectorAll(".outfit-card")).toHaveLength(3);
  expect(shown().split("|").length).toBe(3);
});

test("picking an occasion makes no call (AI off and AI on)", async () => {
  const items = occItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  renderAi(items, ai);
  await settle();
  pickOcc(OCCASION_LABELS.di_lam);
  await settle();
  expect(ai.outfits.suggest).not.toHaveBeenCalled();
  await turnOn();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  pickOcc(OCCASION_LABELS.du_tiec);
  await settle();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
});

test("toggle-on tap: exactly 1 call carrying the selected occasion", async () => {
  const items = occItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue({ outfits: [] });
  renderAi(items, ai);
  await settle();
  pickOcc(OCCASION_LABELS.du_tiec);
  await turnOn();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  const [input] = ai.outfits.suggest.mock.calls[0];
  expect(input.occasion).toBe("du_tiec");
  expect(input.candidateIds).toEqual(
    candidatePool(items, { now: NOW, seed: aiPoolSeed(NOW, 0), occasion: "du_tiec" }).map(
      (i) => i.id,
    ),
  );
});

test("no occasion picked: the input has no occasion key", async () => {
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue({ outfits: [] });
  renderAi(occItems(), ai);
  await settle();
  await turnOn();
  expect("occasion" in ai.outfits.suggest.mock.calls[0][0]).toBe(false);
});

test("no call: AI on with a result, then place change to different weather flags: rule cards, stale note", async () => {
  const items = occItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  const { client: c } = client(async () => W({ minC: 15, maxC: 20, rainChance: 80 }));
  renderAi(items, ai, c);
  await settle();
  await turnOn();
  expect(hasChip()).toBe(3);
  await stalePlace();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  expect(hasChip()).toBe(0);
  expect(aiCards().length).toBeGreaterThan(0);
  expect(screen.getByRole("status").textContent).toBe(OUTFITS_COPY.ai.stale);
  expect(screen.getByRole("button", { name: new RegExp(`^${OUTFITS_COPY.ai.run}`) })).toBeTruthy();
});

test("no call: place change from off to a place while AI is on", async () => {
  const items = occItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue({ outfits: [] });
  const { client: c } = client(async () => W({ minC: 15, maxC: 20, rainChance: 80 }));
  renderAi(items, ai, c);
  await settle();
  await turnOn();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  await stalePlace();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
});

test("no call: occasion change while an AI result is shown: stale note, rule cards", async () => {
  const items = occItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  renderAi(items, ai);
  await settle();
  await turnOn();
  pickOcc(OCCASION_LABELS.hen_ho);
  await settle();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  expect(hasChip()).toBe(0);
  expect(screen.getByRole("status").textContent).toBe(OUTFITS_COPY.ai.stale);
});

test("no call after an AI error when weather changes", async () => {
  const items = occItems();
  const ai = aiProps();
  ai.outfits.suggest.mockRejectedValue(new AiSettingsError(500, "internal"));
  const { client: c } = client(async () => W({ minC: 15, maxC: 20, rainChance: 80 }));
  renderAi(items, ai, c);
  await settle();
  await turnOn();
  await stalePlace();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
});

test("stale: tapping Nhờ AI gợi ý makes 1 call without avoidIds and with the current weather flags and occasion", async () => {
  const items = occItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items, "Mới"));
  const { client: c } = client(async () => W({ minC: 15, maxC: 20, rainChance: 80 }));
  renderAi(items, ai, c);
  await settle();
  await turnOn();
  pickOcc(OCCASION_LABELS.hen_ho);
  await stalePlace();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${OUTFITS_COPY.ai.run}`) }));
  await settle();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(2);
  const [input] = ai.outfits.suggest.mock.calls[1];
  expect(input.avoidIds).toEqual([]);
  expect(input.occasion).toBe("hen_ho");
  expect(input.weather).toEqual({ cold: true, hot: false, rain: true });
  expect(hasChip()).toBe(3);
  expect(screen.queryByRole("button", { name: new RegExp(`^${OUTFITS_COPY.ai.run}`) })).toBeNull();
});

test("stale, then back to the original weather: the AI cards show again with no call", async () => {
  const items = occItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  renderAi(items, ai);
  await settle();
  await turnOn();
  pickOcc(OCCASION_LABELS.hen_ho);
  await settle();
  expect(hasChip()).toBe(0);
  pickOcc(OUTFITS_COPY.occasion.any);
  await settle();
  expect(hasChip()).toBe(3);
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
});

test("shuffle with AI on: 1 call per tap with avoidIds", async () => {
  const items = occItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  renderAi(items, ai);
  await settle();
  await turnOn();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${OUTFITS_COPY.shuffle}`) }));
  await settle();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(2);
  expect(ai.outfits.suggest.mock.calls[1][0].avoidIds?.length).toBeGreaterThan(0);
});

test("shuffle with AI off: rule set changes, 0 calls", async () => {
  const items = occItems();
  const ai = aiProps();
  renderAi(items, ai);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${OUTFITS_COPY.shuffle}`) }));
  await settle();
  expect(ai.outfits.suggest).not.toHaveBeenCalled();
});

test("toggle-on while weather is loading: no call until the weather arrives, then 1 call; a later weather change makes no call", async () => {
  localStorage.setItem(WEATHER_PLACE_KEY, "da-lat");
  const items = occItems();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue({ outfits: [] });
  const d = deferred<Weather>();
  const { client: c } = client(() => d.promise);
  renderAi(items, ai, c);
  await settle();
  await turnOn();
  expect(ai.outfits.suggest).not.toHaveBeenCalled();
  await act(async () => d.resolve(W({ minC: 15, maxC: 20, rainChance: 80 })));
  await settle();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "" } });
  await settle();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
});

test("toggle-on with too few candidates: no call, and adding items later fires nothing", async () => {
  const ai = aiProps();
  const { rerender } = renderAi([mk("Đầm")], ai);
  await settle();
  await turnOn();
  expect(ai.outfits.suggest).not.toHaveBeenCalled();
  rerender(<OutfitsModal items={occItems()} onClose={vi.fn()} onOpenItem={vi.fn()} ai={ai} />);
  await settle();
  expect(ai.outfits.suggest).not.toHaveBeenCalled();
});

// ---- F-711.6.3: try-on ----
const CHARS: AiCharacter[] = [
  { id: "nu", version: 1, ready: true },
  { id: "nam", version: 1, ready: true },
];
const lookupOf = (o: Partial<RenderLookup> = {}): RenderLookup => ({
  renderId: null,
  stale: false,
  cost: 13,
  notShown: [],
  ...o,
});
const fakeRender = (chars: () => Promise<AiCharacter[]> = async () => CHARS) => ({
  characters: vi.fn<AiRenderClient["characters"]>(chars),
  lookup: vi.fn<AiRenderClient["lookup"]>(async () => lookupOf()),
  render: vi.fn<AiRenderClient["render"]>(async () => ({
    renderId: "r1",
    cached: false,
    stale: false,
    notShown: [],
  })),
  image: vi.fn<AiRenderClient["image"]>(async () => new Blob(["x"], { type: "image/webp" })),
});
const withRender = (r: ReturnType<typeof fakeRender>) => {
  const ai = aiProps(async () => viewOf({}, 40));
  ai.outfits.suggest.mockImplementation(async () => three(aiItems()));
  return { ...ai, render: r };
};
/** "Xem chi tiết": expands a card (free); the render panel lives in the expanded card. */
const toggles = () => screen.queryAllByRole("button", { name: OUTFITS_COPY.details.open });
const panels = () => document.querySelectorAll(".outfit-render");
const stubUrls = () => {
  Object.defineProperty(URL, "createObjectURL", {
    value: vi.fn(() => "blob:x"),
    configurable: true,
  });
  Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
};

test("try-on: viewing outfits sends no lookup, render or image", async () => {
  const r = fakeRender();
  renderAi(aiItems(), withRender(r));
  await settle();
  await turnOn();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(OUTFITS_COPY.shuffle) }));
  await settle();
  expect(r.lookup).not.toHaveBeenCalled();
  expect(r.render).not.toHaveBeenCalled();
  expect(r.image).not.toHaveBeenCalled();
  expect(r.characters).toHaveBeenCalledTimes(1);
});

test("try-on: a panel on every rule-based card and every AI card; none without ai.render", async () => {
  const items = aiItems();
  const ai = withRender(fakeRender());
  ai.outfits.suggest.mockResolvedValue(three(items));
  renderAi(items, ai);
  await settle();
  expect(toggles()).toHaveLength(3);
  expect(panels()).toHaveLength(0);
  for (const b of toggles()) fireEvent.click(b);
  await settle();
  expect(panels()).toHaveLength(3);
  await turnOn();
  expect(hasChip()).toBe(3);
  for (const b of toggles()) fireEvent.click(b);
  await settle();
  expect(panels()).toHaveLength(3);
  cleanup();
  renderAi(items, aiProps());
  await settle();
  for (const b of toggles()) fireEvent.click(b);
  await settle();
  expect(document.querySelectorAll(".outfit-card--open")).toHaveLength(3);
  expect(panels()).toHaveLength(0);
});

test("try-on: opening a panel runs one lookup with that card's item ids and no render", async () => {
  const r = fakeRender();
  renderAi(aiItems(), withRender(r));
  await settle();
  const card = aiCards()[1];
  const expected = [...card.querySelectorAll(".outfit-piece")].length;
  fireEvent.click(toggles()[1]);
  await settle();
  expect(r.lookup).toHaveBeenCalledTimes(1);
  expect(r.lookup.mock.calls[0][0].itemIds).toHaveLength(expected);
  expect(r.lookup.mock.calls[0][0].characterId).toBe("nu");
  expect(r.render).not.toHaveBeenCalled();
});

test("try-on: picker offers ready characters, keeps the stored one, saves the choice, re-checks an open panel", async () => {
  localStorage.setItem(CHARACTER_KEY, "nam");
  const r = fakeRender(async () => [
    { id: "nu", version: 1, ready: true },
    { id: "nam", version: 1, ready: true },
    { id: "bé", version: 1, ready: true },
    { id: "khac", version: 1, ready: false },
  ]);
  renderAi(aiItems(), withRender(r));
  await settle();
  // The choice sits next to the render action, inside the expanded card.
  expect(screen.queryAllByRole("radio", { name: /Nhân vật/ })).toHaveLength(0);
  fireEvent.click(toggles()[0]);
  await settle();
  const radios = screen.getAllByRole("radio", { name: /Nhân vật/ }) as HTMLInputElement[];
  expect(radios.map((x) => x.value)).toEqual(["nu", "nam"]);
  expect(radios.find((x) => x.checked)?.value).toBe("nam");
  expect(radios[0].closest(".outfit-split-render")).toBeTruthy();
  expect(r.lookup.mock.calls[0][0].characterId).toBe("nam");
  fireEvent.click(radios[0]);
  await settle();
  expect(localStorage.getItem(CHARACTER_KEY)).toBe("nu");
  expect(r.lookup).toHaveBeenCalledTimes(2);
  expect(r.lookup.mock.calls[1][0].characterId).toBe("nu");
  expect(r.render).not.toHaveBeenCalled();
});

test("try-on: an unknown stored character falls back to the first offered", async () => {
  localStorage.setItem(CHARACTER_KEY, "nope");
  renderAi(aiItems(), withRender(fakeRender()));
  await settle();
  fireEvent.click(toggles()[0]);
  await settle();
  const radios = screen.getAllByRole("radio", { name: /Nhân vật/ }) as HTMLInputElement[];
  expect(radios.find((x) => x.checked)?.value).toBe("nu");
});

test("try-on: picker disabled while a panel is generating", async () => {
  stubUrls();
  localStorage.setItem(AI_RENDER_NOTICE_KEY, "1");
  const r = fakeRender();
  r.render.mockReturnValue(new Promise(() => {}));
  renderAi(aiItems(), withRender(r));
  await settle();
  fireEvent.click(toggles()[0]);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: TRYON_COPY.withCost(13) }));
  await settle();
  expect(document.querySelector<HTMLFieldSetElement>(".outfit-character")?.disabled).toBe(true);
});

test("try-on: no ready character shows a note and disables the toggles; a failure offers retry", async () => {
  const none = fakeRender(async () => [{ id: "nu", version: 1, ready: false }]);
  renderAi(aiItems(), withRender(none));
  await settle();
  fireEvent.click(toggles()[0]);
  await settle();
  expect(screen.getByText(TRYON_COPY.picker.none)).toBeTruthy();
  expect(none.lookup).not.toHaveBeenCalled();
  expect(
    (screen.getByRole("button", { name: TRYON_COPY.open }) as HTMLButtonElement).disabled,
  ).toBe(true);
  cleanup();
  const bad = fakeRender();
  bad.characters.mockRejectedValueOnce(new AiSettingsError(500, "internal"));
  renderAi(aiItems(), withRender(bad));
  await settle();
  fireEvent.click(toggles()[0]);
  await settle();
  expect(screen.getByText(TRYON_COPY.picker.failed, { exact: false })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: TRYON_COPY.retry }));
  await settle();
  expect(bad.characters).toHaveBeenCalledTimes(2);
  expect(screen.getAllByRole("radio", { name: /Nhân vật/ })).toHaveLength(2);
});

test("try-on: the notice accepted on one card is not shown on another", async () => {
  stubUrls();
  const r = fakeRender();
  renderAi(aiItems(), withRender(r));
  await settle();
  fireEvent.click(toggles()[0]);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: TRYON_COPY.withCost(13) }));
  fireEvent.click(screen.getByRole("button", { name: TRYON_COPY.notice.accept(13) }));
  await settle();
  expect(r.render).toHaveBeenCalledTimes(1);
  fireEvent.click(toggles()[0]);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: TRYON_COPY.withCost(13) }));
  expect(document.querySelector(".outfit-render-notice")).toBeNull();
  await settle();
  expect(r.render).toHaveBeenCalledTimes(2);
});

// ---- F-712.3: dominant colour picker ----
const pickColor = (label: string) => fireEvent.click(screen.getByRole("checkbox", { name: label }));
const colorBox = (label: string) =>
  screen.getByRole("checkbox", { name: label }) as HTMLInputElement;
const colorFieldset = () => document.querySelector(".outfit-color") as HTMLElement | null;
const colored = () => [
  ...dresses(2, { colors: ["Navy"] }),
  ...dresses(2, { colors: ["Trắng"] }),
  ...dresses(2, { colors: ["Đỏ"] }),
  ...dresses(2, { colors: ["Đen"] }),
  ...dresses(1, { colors: ["Hoạ tiết"] }),
  mk("Giày/dép"),
];
const colorLabels = () =>
  [...(colorFieldset()?.querySelectorAll("input") ?? [])].map(
    (i) => (i.parentElement as HTMLElement).textContent,
  );

test("colour picker: Tự do + only present colours as checkboxes, Hoạ tiết never shown, Tự do checked on open", () => {
  renderModal(colored());
  expect(colorFieldset()?.querySelector("legend")?.textContent).toBe(OUTFITS_COPY.colors.label);
  const present = new Set(["Đen", "Trắng", "Đỏ", "Navy"]);
  expect(colorLabels()).toEqual([
    OUTFITS_COPY.colors.any,
    ...OUTFIT_COLOR_IDS.map((id) => COLOR_FROM_DB[id]).filter((l) => present.has(l)),
  ]);
  expect(colorLabels()).not.toContain("Hoạ tiết");
  expect(colorBox(OUTFITS_COPY.colors.any).checked).toBe(true);
  expect(colorBox("Navy").checked).toBe(false);
  expect(screen.getByText(OUTFITS_COPY.colors.hint)).toBeTruthy();
});

test("colour picker hidden when no eligible item has a pickable colour", () => {
  renderModal([...dresses(3), ...dresses(1, { colors: ["Hoạ tiết"] })]);
  expect(colorFieldset()).toBeNull();
  expect(document.querySelectorAll(".outfit-card").length).toBeGreaterThan(0);
});

test("after 3 colours the other chips are disabled and the hint says full; deselecting re-enables; Tự do clears all", () => {
  renderModal(colored());
  pickColor("Navy");
  expect(colorBox(OUTFITS_COPY.colors.any).checked).toBe(false);
  pickColor("Trắng");
  pickColor("Đỏ");
  expect(colorBox("Navy").checked).toBe(true);
  expect(colorBox("Đen").disabled).toBe(true);
  expect(colorBox("Navy").disabled).toBe(false);
  expect(screen.getByText(OUTFITS_COPY.colors.full)).toBeTruthy();
  pickColor("Đỏ");
  expect(colorBox("Đen").disabled).toBe(false);
  expect(screen.getByText(OUTFITS_COPY.colors.hint)).toBeTruthy();
  pickColor(OUTFITS_COPY.colors.any);
  expect(colorBox(OUTFITS_COPY.colors.any).checked).toBe(true);
  expect(colorBox("Navy").checked).toBe(false);
  expect(colorBox("Trắng").checked).toBe(false);
});

test("picking colours makes no AI call (AI off and on)", async () => {
  const items = colored();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  renderAi(items, ai);
  await settle();
  pickColor("Navy");
  await settle();
  expect(ai.outfits.suggest).not.toHaveBeenCalled();
  await turnOn();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  pickColor("Trắng");
  await settle();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
});

test("toggle-on call carries sorted colors and the colour-ordered pool; no colors key when none picked", async () => {
  const items = colored();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue({ outfits: [] });
  renderAi(items, ai);
  await settle();
  pickColor("Trắng");
  pickColor("Navy");
  await turnOn();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  const [input] = ai.outfits.suggest.mock.calls[0];
  expect(input.colors).toEqual(["navy", "trang"]);
  expect(input.candidateIds).toEqual(
    candidatePool(items, {
      now: NOW,
      seed: aiPoolSeed(NOW, 0),
      colors: ["navy", "trang"],
    }).map((i) => i.id),
  );
  cleanup();
  const ai2 = aiProps();
  ai2.outfits.suggest.mockResolvedValue({ outfits: [] });
  renderAi(items, ai2);
  await settle();
  await turnOn();
  expect("colors" in ai2.outfits.suggest.mock.calls[0][0]).toBe(false);
});

test("colour change while an AI result is shown: stale note, rule cards, no call; occasion change keeps the colour selection", async () => {
  const items = colored();
  const ai = aiProps();
  ai.outfits.suggest.mockResolvedValue(three(items));
  renderAi(items, ai);
  await settle();
  await turnOn();
  expect(hasChip()).toBe(3);
  pickColor("Navy");
  await settle();
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
  expect(hasChip()).toBe(0);
  expect(screen.getByRole("status").textContent).toBe(OUTFITS_COPY.ai.stale);
  pickOcc(OCCASION_LABELS.hen_ho);
  await settle();
  expect(colorBox("Navy").checked).toBe(true);
  expect(ai.outfits.suggest).toHaveBeenCalledTimes(1);
});

test("rule cards: color chip on matching outfits; no-match note when none matches", () => {
  const items = [
    ...dresses(3, { colors: ["Navy"] }),
    ...dresses(3, { colors: ["Đen"] }),
    mk("Giày/dép", { colors: ["Trắng"] }),
  ];
  renderModal(items);
  pickColor("Navy");
  expect(screen.getAllByText(OUTFITS_COPY.reasons.color).length).toBeGreaterThan(0);
  expect(screen.queryByText(OUTFITS_COPY.colors.noMatch)).toBeNull();
  pickColor("Navy");
  expect(screen.queryByText(OUTFITS_COPY.reasons.color)).toBeNull();
  // Only a pair in the shoes: the colour is offered (present) but no main piece has it.
  cleanup();
  renderModal(items);
  pickColor("Trắng");
  expect(screen.queryByText(OUTFITS_COPY.reasons.color)).toBeNull();
  expect(screen.getByText(OUTFITS_COPY.colors.noMatch)).toBeTruthy();
  pickColor(OUTFITS_COPY.colors.any);
  expect(screen.queryByText(OUTFITS_COPY.colors.noMatch)).toBeNull();
});

// ---- UX review: commit to an outfit, separate free/paid, balance, folded filters, sticky footer ----
const wearFn = (impl?: (item: Item, delta: 1 | -1) => Promise<boolean>) =>
  vi.fn(async (item: Item, delta: 1 | -1) => ({
    wearCount: 1,
    lastWorn: "2026-07-15",
    already: impl ? await impl(item, delta) : false,
  }));
const firstCard = () => document.querySelector(".outfit-card") as HTMLElement;
const inCard = (card: HTMLElement, name: string | RegExp) =>
  [...card.querySelectorAll("button")].find((b) =>
    typeof name === "string" ? b.textContent === name : name.test(b.textContent ?? ""),
  ) as HTMLButtonElement | undefined;

test("Mặc bộ này hôm nay: one +1 wear per piece of that outfit, a confirmation, then undo sends -1 for each", async () => {
  const items = [...dresses(3), mk("Giày/dép")];
  const wear = wearFn();
  render(<OutfitsModal items={items} onClose={vi.fn()} onOpenItem={vi.fn()} wear={wear} />);
  const card = firstCard();
  const pieceCount = card.querySelectorAll(".outfit-piece").length;
  fireEvent.click(inCard(card, OUTFITS_COPY.wear.action)!);
  await settle();
  expect(wear).toHaveBeenCalledTimes(pieceCount);
  expect(wear.mock.calls.every(([, d]) => d === 1)).toBe(true);
  expect(card.querySelector('[role="status"]')?.textContent).toBe(
    OUTFITS_COPY.wear.recorded(pieceCount),
  );
  expect(inCard(card, OUTFITS_COPY.wear.done)?.disabled).toBe(true);
  fireEvent.click(inCard(card, OUTFITS_COPY.wear.undo)!);
  await settle();
  expect(wear).toHaveBeenCalledTimes(pieceCount * 2);
  expect(wear.mock.calls.slice(pieceCount).every(([, d]) => d === -1)).toBe(true);
  expect(card.querySelector('[role="status"]')?.textContent).toBe(OUTFITS_COPY.wear.undone);
  expect(inCard(card, OUTFITS_COPY.wear.action)?.disabled).toBe(false);
});

test("Mặc bộ này hôm nay: pieces already worn today are not undone", async () => {
  const items = [mk("Áo", { name: "Áo A" }), mk("Quần/váy", { name: "Quần B" })];
  const wear = wearFn(async (item) => item.name === "Áo A");
  render(<OutfitsModal items={items} onClose={vi.fn()} onOpenItem={vi.fn()} wear={wear} />);
  const card = firstCard();
  fireEvent.click(inCard(card, OUTFITS_COPY.wear.action)!);
  await settle();
  expect(card.querySelector('[role="status"]')?.textContent).toBe(
    `${OUTFITS_COPY.wear.recorded(1)} ${OUTFITS_COPY.wear.already(1)}`,
  );
  fireEvent.click(inCard(card, OUTFITS_COPY.wear.undo)!);
  await settle();
  const undone = wear.mock.calls.filter(([, d]) => d === -1).map(([i]) => i.name);
  expect(undone).toEqual(["Quần B"]);
});

test("Mặc bộ này hôm nay: a failure shows the error and offers no undo when nothing was recorded", async () => {
  const wear = vi.fn(async () => {
    throw new Error("Mất kết nối");
  });
  render(<OutfitsModal items={dresses(1)} onClose={vi.fn()} onOpenItem={vi.fn()} wear={wear} />);
  const card = firstCard();
  fireEvent.click(inCard(card, OUTFITS_COPY.wear.action)!);
  await settle();
  expect(card.querySelector('[role="status"]')?.textContent).toBe(
    OUTFITS_COPY.wear.failed("Mất kết nối"),
  );
  expect(inCard(card, OUTFITS_COPY.wear.undo)).toBeUndefined();
});

test("no wear prop: no Mặc bộ này hôm nay button", () => {
  render(<OutfitsModal items={dresses(3)} onClose={vi.fn()} onOpenItem={vi.fn()} />);
  expect(screen.queryByRole("button", { name: OUTFITS_COPY.wear.action })).toBeNull();
});

test("Xem chi tiết only expands the card (free): full names, category and colours; Thu gọn folds it", () => {
  const long = "Đầm lụa xoè dáng dài màu xanh ngọc có thắt lưng";
  render(
    <OutfitsModal
      items={[mk("Đầm", { name: long, colors: ["Xanh lá"] })]}
      onClose={vi.fn()}
      onOpenItem={vi.fn()}
    />,
  );
  const expand = screen.getByRole("button", { name: OUTFITS_COPY.details.open });
  expect(expand.getAttribute("aria-expanded")).toBe("false");
  expect(expand.textContent).not.toMatch(/credit/);
  fireEvent.click(expand);
  expect(document.querySelector(".outfit-piece-name")?.textContent).toBe(long);
  expect(screen.getByText("Đầm · Xanh lá")).toBeTruthy();
  const collapse = screen.getByRole("button", { name: OUTFITS_COPY.details.close });
  expect(collapse.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(collapse);
  expect(document.querySelector(".outfit-piece-list")).toBeNull();
});

test("filters fold into a one-line summary while there are outfits; Sửa bộ lọc opens them, Xong folds them", () => {
  localStorage.setItem(WEATHER_PLACE_KEY, "ho-chi-minh");
  const { client: c } = client(() => new Promise<Weather>(() => {}));
  render(<OutfitsModal items={dresses(3)} onClose={vi.fn()} onOpenItem={vi.fn()} weather={c} />);
  expect(screen.queryByRole("radio")).toBeNull();
  const summary = document.querySelector(".outfit-filter-summary")!;
  expect(summary.textContent).toContain("Mọi dịp · Tự do · TP. Hồ Chí Minh");
  fireEvent.click(screen.getByRole("button", { name: OUTFITS_COPY.filters.edit }));
  fireEvent.click(screen.getByRole("radio", { name: OCCASION_LABELS[OCCASION_IDS[0]] }));
  // Still open after a change (and while the weather loads): only Xong folds it.
  expect(screen.getAllByRole("radio").length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button", { name: OUTFITS_COPY.filters.done }));
  expect(document.querySelector(".outfit-filter-summary")!.textContent).toContain(
    `${OCCASION_LABELS[OCCASION_IDS[0]]} · Tự do`,
  );
});

test("filters stay open when there is nothing to show", () => {
  render(<OutfitsModal items={[mk("Áo")]} onClose={vi.fn()} onOpenItem={vi.fn()} />);
  expect(document.querySelector(".outfit-filter-summary")).toBeNull();
  expect(screen.getAllByRole("radio").length).toBeGreaterThan(0);
});

test("credit balance in the header, refreshed after a paid suggest", async () => {
  const items = aiItems();
  let total = 10;
  const ai = aiProps(async () => viewOf({}, total));
  ai.outfits.suggest.mockImplementation(async () => {
    total = 9;
    return three(items);
  });
  renderAi(items, ai);
  await settle();
  const balance = () => document.querySelector(".modal-header .outfit-balance")?.textContent;
  expect(balance()).toBe(OUTFITS_COPY.credits.balance(10));
  await turnOn();
  await settle();
  expect(balance()).toBe(OUTFITS_COPY.credits.balance(9));
});

test("Đổi gợi ý sits in the sticky modal footer, outside the scrolling list", () => {
  render(<OutfitsModal items={dresses(6)} onClose={vi.fn()} onOpenItem={vi.fn()} />);
  const btn = screen.getByRole("button", { name: OUTFITS_COPY.shuffle });
  expect(btn.closest(".modal-footer")).toBeTruthy();
  expect(btn.closest(".outfit-body")).toBeNull();
});

test("AI on without enough credit: the footer says Đổi gợi ý is the free rule shuffle", async () => {
  const items = aiItems();
  let total = 1;
  const ai = aiProps(async () => viewOf({}, total));
  ai.outfits.suggest.mockImplementation(async () => {
    total = 0;
    return three(items);
  });
  renderAi(items, ai);
  await settle();
  await turnOn();
  await settle();
  expect(screen.getByText(OUTFITS_COPY.credits.shortForAi)).toBeTruthy();
  expect(screen.getByRole("button", { name: OUTFITS_COPY.shuffle }).textContent).toBe(
    OUTFITS_COPY.shuffle,
  );
});

// ---- UX review part 2 ----
test("weather: the temperature badge sits on the weather line, with a rain badge only when rain is likely", async () => {
  await novWeather({ minC: 25, maxC: 34, rainChance: 84 });
  const line = document.querySelector(".outfit-weather-line")!;
  expect(heading()).toBe(OUTFITS_COPY.reasons.hot);
  expect(rainBadge()).toBe(OUTFITS_COPY.reasons.rain);
  expect(line.textContent).toContain("Mưa 84%");
  expect(document.querySelector(".outfit-season")).toBeNull();
  cleanup();
  await novWeather({ minC: 25, maxC: 34, rainChance: 20 });
  expect(rainBadge()).toBeUndefined();
});

test("rainy day: rule outfits skip high heels while another pair of shoes fits", async () => {
  const heels = mk("Giày/dép", { name: "Giày cao gót" });
  const flats = mk("Giày/dép", { name: "Giày bệt" });
  await novWeather({ minC: 24, maxC: 28, rainChance: 90 }, [...dresses(3), heels, flats]);
  expect(shown()).not.toContain("Giày cao gót");
  expect(shown()).toContain("Giày bệt");
});

test("actions carry a matching icon and no external-link arrow", () => {
  render(
    <OutfitsModal items={dresses(3)} onClose={vi.fn()} onOpenItem={vi.fn()} wear={wearFn()} />,
  );
  const shuffleBtn = screen.getByRole("button", { name: OUTFITS_COPY.shuffle });
  expect(shuffleBtn.classList.contains("btn-plain")).toBe(true);
  expect(shuffleBtn.querySelector('[data-icon="refresh"]')).toBeTruthy();
  const wearBtn = screen.getAllByRole("button", { name: OUTFITS_COPY.wear.action })[0];
  expect(wearBtn.classList.contains("btn-plain")).toBe(true);
  expect(wearBtn.querySelector('[data-icon="check"]')).toBeTruthy();
});

test("city select and AI toggle use the shared pill / chip styles", async () => {
  renderAi(aiItems(), aiProps(), client(async () => W()).client);
  await settle();
  expect(screen.getByRole("combobox").closest(".filter-select")).toBeTruthy();
  expect(sw().closest(".outfit-occasion-chip")).toBeTruthy();
});

// ---- F-710: collage ----
const viewButton = (name: string) => screen.getByRole("button", { name });
const pressed = (name: string) => viewButton(name).getAttribute("aria-pressed");
const board = () => screen.queryByRole("group", { name: OUTFITS_COPY.collage.boardLabel });

test("collage: the switch swaps the list and the board on an expanded card", () => {
  render(<OutfitsModal items={dresses(1)} onClose={vi.fn()} onOpenItem={vi.fn()} />);
  const { list, view } = OUTFITS_COPY.collage;
  expect(screen.queryByRole("button", { name: view })).toBeNull();
  fireEvent.click(toggles()[0]);
  expect(pressed(list)).toBe("true");
  expect(pressed(view)).toBe("false");
  expect(board()).toBeNull();
  fireEvent.click(viewButton(view));
  expect(pressed(view)).toBe("true");
  expect(pressed(list)).toBe("false");
  expect(board()).toBeTruthy();
  expect(document.querySelector(".outfit-piece-list")).toBeNull();
  fireEvent.click(viewButton(list));
  expect(board()).toBeNull();
  expect(document.querySelector(".outfit-piece-list")).toBeTruthy();
});

test("collage: switching views makes no AI call and keeps the try-on panel", async () => {
  const r = fakeRender();
  const ai = withRender(r);
  renderAi(aiItems(), ai);
  await settle();
  fireEvent.click(toggles()[0]);
  await settle();
  const panel = panels()[0];
  fireEvent.click(viewButton(OUTFITS_COPY.collage.view));
  await settle();
  expect(board()).toBeTruthy();
  expect(panels()[0]).toBe(panel);
  fireEvent.click(viewButton(OUTFITS_COPY.collage.list));
  await settle();
  expect(panels()[0]).toBe(panel);
  expect(ai.outfits.suggest).not.toHaveBeenCalled();
  expect(r.render).not.toHaveBeenCalled();
  expect(r.image).not.toHaveBeenCalled();
  expect(r.lookup).toHaveBeenCalledTimes(1);
});
