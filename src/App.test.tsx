import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import App from "@/App";
import { categoryNames } from "@/constants/wardrobe";
import { ADMIN_COPY } from "@/features/admin/copy";
import { API_ERROR_COPY, ApiError } from "@/data/apiErrors";
import { EDITOR_COPY } from "@/features/items/copy";
import type { WardrobeRepo } from "@/data/repo";
import { CSV_TEMPLATE } from "@/features/import-export/csv/template";
import { fixtureBackup, fixtureItems as starter, fixtureLocations } from "@/test/fixtures";
import { createMemoryRepo } from "@/test/memoryRepo";

vi.mock("@/data/photos", () => ({
  resizeImage: async () => ({ blob: new Blob(["jpeg"], { type: "image/jpeg" }) }),
  loadImage: async () => ({ width: 100, height: 100, source: {}, release() {} }),
  renderJpeg: async () => ({
    blob: new Blob(["jpeg"], { type: "image/jpeg" }),
    width: 100,
    height: 100,
  }),
  mainThreadDeps: {
    load: async () => ({ width: 100, height: 100, source: {}, release() {} }),
    render: async () => ({
      blob: new Blob(["jpeg"], { type: "image/jpeg" }),
      width: 100,
      height: 100,
    }),
  },
  urlToBlob: async () => new Blob(["raw"], { type: "image/jpeg" }),
}));

// Per-describe switch: UI describes run on the in-memory repo; the API describes use the real HTTP repo + fetch stubs.
const repoSwitch = vi.hoisted(() => ({ memory: null as (() => WardrobeRepo) | null }));
vi.mock("@/data/repo.http", async (orig) => {
  const actual = await orig<typeof import("@/data/repo.http")>();
  return {
    ...actual,
    createHttpRepo: (...a: Parameters<typeof actual.createHttpRepo>) =>
      repoSwitch.memory ? repoSwitch.memory() : actual.createHttpRepo(...a),
  };
});
const useMemoryRepo = () => {
  repoSwitch.memory = () => createMemoryRepo(starter, fixtureLocations);
};

afterEach(() => {
  cleanup();
  repoSwitch.memory = null;
  window.history.replaceState(null, "", "/");
});

const cards = () => Array.from(document.querySelectorAll<HTMLElement>(".item-card"));

// The grid shows 12 at a time (BUG-002); jsdom has no IntersectionObserver, so page in via "Xem thêm".
const showAll = () => {
  for (let b = screen.queryByRole("button", { name: "Xem thêm" }); b;) {
    fireEvent.click(b);
    b = screen.queryByRole("button", { name: "Xem thêm" });
  }
};

async function renderApp() {
  const view = render(<App />);
  await screen.findByRole("button", { name: "Xem thêm" });
  showAll();
  await waitFor(() => expect(cards()).toHaveLength(starter.length));
  return view;
}

const chip = (name: string) => {
  const chips = Array.from(document.querySelectorAll<HTMLElement>(".categories button"));
  const found = chips.find((b) => b.childNodes[1]?.textContent === name);
  if (!found) throw new Error(`No chip ${name}`);
  return found;
};

const selectWithLabel = (label: string) =>
  screen.getByRole("combobox", { name: label }) as HTMLSelectElement;
/** Import, Export and "Quản trị AI" live in the header's secondary menu. */
const openMenu = () => fireEvent.click(screen.getByRole("button", { name: "Thêm tuỳ chọn" }));
const menuItem = (name: string) => {
  openMenu();
  return screen.getByRole("menuitem", { name });
};

const statCard = (label: RegExp) => screen.getByRole("button", { name: label });

// BUG-006: full-app renders under coverage and parallel workers take 5–7 s on CI; give this file headroom.
vi.setConfig({ testTimeout: 20_000 });

describe("App (UI)", () => {
  beforeEach(useMemoryRepo);

  describe("AI fill", () => {
    const CREDITS = {
      balance: { period: "2026-12", monthly: 3, lasting: 2, total: 5 },
      welcome: "approved",
      capReached: false,
      costs: { photo_fill: 1, suggest: 1, outfit_render: 13 },
      provider: "gemini",
      render: { provider: "openai", capReached: false, enabled: true },
    };
    // Only /api/ai/credits is stubbed for availability; /api/ai-settings is the old-key row only.
    const stubCredits = (credits: unknown) => {
      const fetchStub = vi.fn(
        async (url: unknown) =>
          new Response(
            JSON.stringify(String(url).includes("/ai/credits") ? { credits } : { settings: null }),
            { headers: { "Content-Type": "application/json" } },
          ),
      );
      vi.stubGlobal("fetch", fetchStub);
      return fetchStub;
    };
    afterEach(() => vi.unstubAllGlobals());

    it("the editor shows the AI button", async () => {
      stubCredits(CREDITS);
      await renderApp();
      fireEvent.click(cards()[0]);
      expect(await screen.findByRole("button", { name: /Tự điền từ ảnh · 1 credit/ })).toBeTruthy();
      expect(await screen.findByText(/Ảnh sẽ được gửi tới Gemini/)).toBeTruthy();
    });

    it("no settings link in the editor; the header button opens the AI & credit panel", async () => {
      stubCredits({ ...CREDITS, capReached: true });
      await renderApp();
      fireEvent.click(cards()[0]);
      await screen.findByRole("alert");
      expect(screen.queryByRole("button", { name: "Mở cài đặt" })).toBeNull();
      fireEvent.click(screen.getByLabelText("Cài đặt"));
      expect(await screen.findByText("AI & credit")).toBeTruthy();
      expect(screen.queryByText("Dán API key")).toBeNull();
      expect(screen.getByText("CHI TIẾT MÓN ĐỒ")).toBeTruthy();
    });
  });

  describe("owner admin entry point", () => {
    const stubMe = (me: unknown) =>
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          const body = String(url).endsWith("/api/auth/me") ? me : { settings: null, keys: [] };
          return new Response(JSON.stringify(body), {
            headers: { "Content-Type": "application/json" },
          });
        }),
      );
    afterEach(() => vi.unstubAllGlobals());

    it("a non-owner sees no admin button", async () => {
      stubMe({ id: "u", email: null, role: "user" });
      await renderApp();
      await new Promise((r) => setTimeout(r, 20));
      openMenu();
      expect(screen.queryByRole("menuitem", { name: "Quản trị AI" })).toBeNull();
      expect(screen.getByRole("menuitem", { name: "Import" })).toBeTruthy();
    });

    it("an admin sees the button and the page with the admin eyebrow", async () => {
      stubMe({ id: "a", email: null, role: "admin" });
      await renderApp();
      openMenu();
      fireEvent.click(await screen.findByRole("menuitem", { name: "Quản trị AI" }));
      expect(await screen.findByText("QUẢN TRỊ VIÊN")).toBeTruthy();
      expect(screen.queryByText("CHỦ SỞ HỮU")).toBeNull();
    });
  });

  describe("admin page", () => {
    const stubMe = (me: unknown, calls: string[] = [], meGate?: Promise<unknown>) =>
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => {
          calls.push(String(url));
          const isMe = String(url).endsWith("/api/auth/me");
          if (isMe && meGate) await meGate;
          const body = isMe ? me : { settings: null, keys: [] };
          return new Response(JSON.stringify(body), {
            headers: { "Content-Type": "application/json" },
          });
        }),
      );
    const section = (id: string) => document.querySelector(`[aria-labelledby=${id}]`);
    afterEach(() => {
      vi.unstubAllGlobals();
      window.history.replaceState(null, "", "/");
    });

    it("gear navigates to /admin and hides the wardrobe", async () => {
      stubMe({ id: "o", email: null, role: "owner" });
      await renderApp();
      openMenu();
      fireEvent.click(await screen.findByRole("menuitem", { name: "Quản trị AI" }));
      expect(window.location.pathname).toBe("/admin");
      expect(await screen.findByText("CHỦ SỞ HỮU")).toBeTruthy();
      expect(document.querySelector(".wardrobe-panel")).toBeNull();
      expect(section("admin-spend-title")).toBeTruthy();
    });

    it("direct load of /admin as admin and as owner", async () => {
      for (const [role, eyebrow] of [
        ["admin", "QUẢN TRỊ VIÊN"],
        ["owner", "CHỦ SỞ HỮU"],
      ] as const) {
        stubMe({ id: "x", email: null, role });
        window.history.replaceState(null, "", "/admin");
        const view = render(<App />);
        expect(await screen.findByText(eyebrow)).toBeTruthy();
        view.unmount();
      }
    });

    it("popstate back and forward", async () => {
      stubMe({ id: "o", email: null, role: "owner" });
      await renderApp();
      openMenu();
      fireEvent.click(await screen.findByRole("menuitem", { name: "Quản trị AI" }));
      await screen.findByText("CHỦ SỞ HỮU");
      window.history.pushState(null, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
      await waitFor(() => expect(document.querySelector(".wardrobe-panel")).toBeTruthy());
      expect(screen.queryByText("CHỦ SỞ HỮU")).toBeNull();
      window.history.pushState(null, "", "/admin");
      window.dispatchEvent(new PopStateEvent("popstate"));
      expect(await screen.findByText("CHỦ SỞ HỮU")).toBeTruthy();
      expect(document.querySelector(".wardrobe-panel")).toBeNull();
    });

    it("a user sees no permission and no admin data call", async () => {
      const calls: string[] = [];
      stubMe({ id: "u", email: null, role: "user" }, calls);
      window.history.replaceState(null, "", "/admin");
      render(<App />);
      expect(await screen.findByText(ADMIN_COPY.noPermission.title)).toBeTruthy();
      expect(document.querySelector('a[href="/"]')).toBeTruthy();
      expect(document.querySelector("section[aria-labelledby]")).toBeNull();
      expect(calls.filter((u) => /\/api\/(ai\/)?admin/.test(u))).toEqual([]);
    });

    it("loading role shows loading, not no-permission", async () => {
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      stubMe({ id: "u", email: null, role: "user" }, [], gate);
      window.history.replaceState(null, "", "/admin");
      render(<App />);
      expect(screen.getByText(ADMIN_COPY.loading)).toBeTruthy();
      expect(screen.queryByText(ADMIN_COPY.noPermission.title)).toBeNull();
      release();
      expect(await screen.findByText(ADMIN_COPY.noPermission.title)).toBeTruthy();
    });

    it("back control returns to /", async () => {
      stubMe({ id: "o", email: null, role: "owner" });
      window.history.replaceState(null, "", "/admin");
      render(<App />);
      fireEvent.click(await screen.findByRole("link", { name: /Về tủ đồ/ }));
      expect(window.location.pathname).toBe("/");
      await waitFor(() => expect(document.querySelector(".wardrobe-panel")).toBeTruthy());
    });
  });

  it('shows "Phiên bản dev"', async () => {
    await renderApp();
    expect(screen.getByText("Phiên bản dev")).toBeTruthy();
  });

  it("renders the 16 fixture items", async () => {
    await renderApp();
    expect(cards()).toHaveLength(16);
    expect(screen.getByText("16 kết quả")).toBeTruthy();
    expect(screen.getByText("16 món")).toBeTruthy();
  });

  it('search narrows the grid and "Xoá bộ lọc" resets it', async () => {
    await renderApp();
    const box = screen.getByPlaceholderText(/Tìm theo tên/);
    fireEvent.change(box, { target: { value: "zzz" } });
    expect(screen.getByText("Không tìm thấy món đồ")).toBeTruthy();
    expect(cards()).toHaveLength(0);
    const noResults = document.querySelector<HTMLElement>(".no-results")!;
    fireEvent.click(within(noResults).getByRole("button", { name: "Xoá bộ lọc" }));
    showAll();
    expect(cards()).toHaveLength(16);

    fireEvent.change(box, { target: { value: "so mi linen" } });
    expect(cards().map((c) => c.querySelector("h3")?.textContent)).toContain(
      "Áo sơ mi linen trắng",
    );
  });

  it("category chip filters and shows its count", async () => {
    await renderApp();
    const quan = chip("Quần/váy");
    const shown = Number(quan.querySelector("span")!.textContent);
    expect(shown).toBe(starter.filter((i) => i.category === "Quần/váy").length);
    fireEvent.click(quan);
    expect(cards()).toHaveLength(shown);
    expect(chip("Quần/váy").className).toContain("active");
    fireEvent.click(chip("Tất cả"));
    showAll();
    expect(cards()).toHaveLength(16);
  });

  it('category chips are "Tất cả" + the 10 categories in order', async () => {
    await renderApp();
    const labels = Array.from(document.querySelectorAll<HTMLElement>(".categories button")).map(
      (b) => b.childNodes[1]?.textContent,
    );
    expect(labels).toEqual(["Tất cả", ...categoryNames]);
    expect(categoryNames).toHaveLength(10);
  });

  it("status select filters", async () => {
    await renderApp();
    fireEvent.change(selectWithLabel("Trạng thái"), { target: { value: "Cất kho" } });
    const expected = starter.filter((i) => i.status === "Cất kho").length;
    expect(cards()).toHaveLength(expected);
    for (const c of cards()) expect(c.querySelector(".badge")?.textContent).toBe("Cất kho");
  });

  it('sort "Tên A→Z" orders cards by Vietnamese name', async () => {
    await renderApp();
    fireEvent.change(selectWithLabel("Sắp xếp"), { target: { value: "Tên A→Z" } });
    showAll();
    expect(cards().map((c) => c.querySelector("h3")?.textContent)).toEqual(
      starter.map((n) => n.name).sort((a, b) => a.localeCompare(b, "vi")),
    );
  });

  it("stale and never stat cards toggle a filter", async () => {
    await renderApp();
    for (const label of [/≥ 90 ngày chưa mặc/, /Chưa mặc lần nào/]) {
      const card = statCard(label);
      const n = Number(card.querySelector("strong")!.textContent);
      fireEvent.click(card);
      expect(cards()).toHaveLength(n);
      expect(statCard(label).className).toContain("active");
      fireEvent.click(statCard(label));
      showAll();
      expect(cards()).toHaveLength(16);
    }
  });

  it("wear +1 and −1 from the editor", async () => {
    await renderApp();
    fireEvent.click(cards()[0]);
    const worn = () => Number(screen.getByText(/Đã mặc \d+ lần/).textContent!.match(/\d+/)![0]);
    const n = worn();
    fireEvent.click(screen.getByRole("button", { name: "Mặc hôm nay" }));
    await screen.findByText(`Đã mặc ${n + 1} lần`);
    await screen.findByText("Đã ghi nhận mặc hôm nay");
    fireEvent.click(screen.getByRole("button", { name: "−1" }));
    await screen.findByText(`Đã mặc ${n} lần`);
    await screen.findByText("Đã điều chỉnh số lần mặc");
  });

  it('Mặc hôm nay twice counts once and shows "Đã ghi nhận hôm nay rồi"', async () => {
    await renderApp();
    fireEvent.click(cards()[0]);
    const worn = () => Number(screen.getByText(/Đã mặc \d+ lần/).textContent!.match(/\d+/)![0]);
    const n = worn();
    fireEvent.click(screen.getByRole("button", { name: "Mặc hôm nay" }));
    await screen.findByText(`Đã mặc ${n + 1} lần`);
    fireEvent.click(screen.getByRole("button", { name: "Mặc hôm nay" }));
    await screen.findByText("Đã ghi nhận hôm nay rồi");
    expect(worn()).toBe(n + 1);
  });

  const openDayRow = async () => {
    await renderApp();
    fireEvent.click(cards()[0]);
    fireEvent.click(screen.getByRole("button", { name: EDITOR_COPY.wear.pickDay }));
    return screen.getByLabelText(EDITOR_COPY.wear.dayLabel);
  };
  const confirmDay = () =>
    fireEvent.click(screen.getByRole("button", { name: EDITOR_COPY.wear.confirmDay }));
  const wornCount = () => Number(screen.getByText(/Đã mặc \d+ lần/).textContent!.match(/\d+/)![0]);

  it("Chọn ngày records an earlier day, then refuses the same day again", async () => {
    const input = await openDayRow();
    fireEvent.click(screen.getByRole("button", { name: "Mặc hôm nay" }));
    await screen.findByText("Đã ghi nhận mặc hôm nay");
    const n = wornCount();
    const lastWorn = screen.getByText(/^Lần cuối/).textContent;
    fireEvent.change(input, { target: { value: "2020-01-15" } });
    confirmDay();
    await screen.findByText(EDITOR_COPY.wear.wornOn("15/01/2020"));
    expect(wornCount()).toBe(n + 1);
    expect(screen.getByText(/^Lần cuối/).textContent).toBe(lastWorn);

    fireEvent.click(screen.getByRole("button", { name: EDITOR_COPY.wear.pickDay }));
    fireEvent.change(screen.getByLabelText(EDITOR_COPY.wear.dayLabel), {
      target: { value: "2020-01-15" },
    });
    confirmDay();
    await screen.findByText("Đã ghi nhận ngày này rồi");
    expect(wornCount()).toBe(n + 1);
  });

  it.each([
    [
      "invalid_input shows the wear message",
      new ApiError(400, "invalid_input", "worn_on", "dateInvalid"),
      EDITOR_COPY.wear.dayRejected,
    ],
    ["a network error shows its own text", new ApiError(0, "network"), API_ERROR_COPY.network],
  ])("Chọn ngày failure: %s, the row stays open", async (_name, error, text) => {
    repoSwitch.memory = () => ({
      ...createMemoryRepo(starter, fixtureLocations),
      wearOn: async () => {
        throw error;
      },
    });
    await openDayRow();
    confirmDay();
    await screen.findByText(text);
    expect(screen.queryByText(EDITOR_COPY.errors.dateInvalid)).toBeNull();
    expect(screen.getByLabelText(EDITOR_COPY.wear.dayLabel)).toBeTruthy();
  });

  it("duplicate resets wear count and last worn", async () => {
    await renderApp();
    fireEvent.click(cards()[0]);
    fireEvent.click(screen.getByRole("button", { name: "Mặc hôm nay" }));
    await screen.findByText("Đã ghi nhận mặc hôm nay");
    fireEvent.click(screen.getByRole("button", { name: "Nhân bản" }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu món đồ" }));
    await screen.findByText("Đã thêm vào tủ");
    await waitFor(() => expect(cards()).toHaveLength(17));
    const copy = cards().find((c) => c.textContent?.includes("(bản sao)"))!;
    expect(copy.textContent).toContain("0×");
    expect(copy.textContent).not.toContain("hôm nay");
  });

  it("duplicate creates a new item on save", async () => {
    await renderApp();
    fireEvent.click(cards()[0]);
    fireEvent.click(screen.getByRole("button", { name: "Nhân bản" }));
    expect(screen.getByRole("heading", { name: "Món đồ mới" })).toBeTruthy();
    const name = screen.getByPlaceholderText("Ví dụ: Áo sơ mi linen trắng") as HTMLInputElement;
    expect(name.value.endsWith(" (bản sao)")).toBe(true);
    await screen.findByText("Đã tạo bản sao");
    fireEvent.click(screen.getByRole("button", { name: "Lưu món đồ" }));
    await screen.findByText("Đã thêm vào tủ");
    await waitFor(() => expect(cards()).toHaveLength(17));
  });

  it("delete asks for confirmation and removes the item", async () => {
    await renderApp();
    fireEvent.click(cards()[0]);
    fireEvent.click(screen.getByRole("button", { name: "Xoá" }));
    expect(screen.getByText("Xoá món đồ này?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Giữ lại" }));
    expect(screen.queryByText("Xoá món đồ này?")).toBeNull();
    expect(cards()).toHaveLength(16);
    fireEvent.click(screen.getByRole("button", { name: "Xoá" }));
    fireEvent.click(screen.getByRole("button", { name: "Xoá món đồ" }));
    await screen.findByText("Đã xoá món đồ");
    await waitFor(() => expect(cards()).toHaveLength(15));
    expect(screen.queryByText("CHI TIẾT MÓN ĐỒ")).toBeNull();
  });

  it("saving a new item without a name shows an inline error", async () => {
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Thêm món đồ" }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu món đồ" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Vui lòng nhập tên món đồ");
    expect(screen.getByRole("heading", { name: "Món đồ mới" })).toBeTruthy();
  });
});

describe("F-201 editor", () => {
  beforeEach(useMemoryRepo);

  const nameInput = () =>
    screen.getByPlaceholderText("Ví dụ: Áo sơ mi linen trắng") as HTMLInputElement;
  const priceInput = () => screen.getByPlaceholderText("0") as HTMLInputElement;
  const dateInput = () => document.querySelector<HTMLInputElement>('input[type="date"]')!;
  const openFirst = () => fireEvent.click(cards()[0]);
  const saveBtn = () => screen.getByRole("button", { name: /Lưu món đồ|Đang lưu…/ });
  const editorOpen = () => screen.queryByText("CHI TIẾT MÓN ĐỒ") !== null;
  const closePaths: Record<string, () => void> = {
    "X button": () =>
      fireEvent.click(document.querySelector<HTMLElement>(".editor-header .icon-btn")!),
    Huỷ: () => fireEvent.click(screen.getByRole("button", { name: "Huỷ" })),
    Escape: () => fireEvent.keyDown(window, { key: "Escape" }),
    "backdrop click": () => fireEvent.mouseDown(document.querySelector(".modal-backdrop")!),
  };

  it('double-clicking save adds one item and shows "Đang lưu…"', async () => {
    await renderApp();
    openFirst();
    fireEvent.click(screen.getByRole("button", { name: "Nhân bản" }));
    const btn = saveBtn();
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(saveBtn().textContent).toBe("Đang lưu…");
    expect((saveBtn() as HTMLButtonElement).disabled).toBe(true);
    await screen.findByText("Đã thêm vào tủ");
    await waitFor(() => expect(cards()).toHaveLength(17));
  });

  it("a failed save shows the repo error as a toast", async () => {
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Thêm món đồ" }));
    fireEvent.change(nameInput(), { target: { value: "Áo mới" } });
    // The local repo swallows storage errors, so fail the id generation inside App.save's try.
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
      throw new Error("Hết dung lượng");
    });
    fireEvent.click(saveBtn());
    await screen.findByText("Hết dung lượng");
    expect(screen.getByRole("heading", { name: "Món đồ mới" })).toBeTruthy();
    await waitFor(() => expect(saveBtn().textContent).toBe("Lưu món đồ"));
  });

  describe("unsaved-changes guard", () => {
    for (const [path, close] of Object.entries(closePaths)) {
      it(path, async () => {
        await renderApp();
        openFirst();
        const oldName = nameInput().value;
        fireEvent.change(nameInput(), { target: { value: "Tên khác" } });
        close();
        expect(screen.getByText("Bỏ thay đổi?")).toBeTruthy();
        if (path === "Escape") {
          fireEvent.keyDown(window, { key: "Escape" });
          expect(screen.queryByText("Bỏ thay đổi?")).toBeNull();
          expect(editorOpen()).toBe(true);
          close();
        }
        fireEvent.click(screen.getByRole("button", { name: "Tiếp tục sửa" }));
        expect(screen.queryByText("Bỏ thay đổi?")).toBeNull();
        expect(nameInput().value).toBe("Tên khác");
        close();
        fireEvent.click(screen.getByRole("button", { name: "Bỏ thay đổi" }));
        expect(editorOpen()).toBe(false);
        expect(cards()[0].querySelector("h3")?.textContent).toBe(oldName);
      });
    }
  });

  it("closes without asking when nothing changed", async () => {
    await renderApp();
    for (const close of Object.values(closePaths)) {
      openFirst();
      close();
      expect(screen.queryByText("Bỏ thay đổi?")).toBeNull();
      expect(editorOpen()).toBe(false);
    }
  });

  it("wear +1 alone does not count as an unsaved change", async () => {
    await renderApp();
    openFirst();
    fireEvent.click(screen.getByRole("button", { name: "Mặc hôm nay" }));
    await screen.findByText("Đã ghi nhận mặc hôm nay");
    closePaths.Huỷ();
    expect(screen.queryByText("Bỏ thay đổi?")).toBeNull();
    expect(editorOpen()).toBe(false);
  });

  it("a negative price shows an inline error and is not saved", async () => {
    await renderApp();
    openFirst();
    fireEvent.change(priceInput(), { target: { value: "-1" } });
    fireEvent.click(saveBtn());
    expect((await screen.findByRole("alert")).textContent).toBe("Giá không được âm");
    expect(screen.queryByText("Đã lưu thay đổi")).toBeNull();
    expect(editorOpen()).toBe(true);
    fireEvent.change(priceInput(), { target: { value: "0" } });
    fireEvent.click(saveBtn());
    await screen.findByText("Đã lưu thay đổi");
  });

  it("name and future-date errors are inline", async () => {
    await renderApp();
    openFirst();
    fireEvent.change(nameInput(), { target: { value: "a".repeat(121) } });
    const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    fireEvent.change(dateInput(), { target: { value: tomorrow } });
    fireEvent.click(saveBtn());
    await screen.findByText("Tên tối đa 120 ký tự");
    expect(screen.getByText("Ngày mua không được ở tương lai")).toBeTruthy();
    expect(screen.queryByText("Đã lưu thay đổi")).toBeNull();
  });

  it("Escape on the delete confirm closes only the confirm", async () => {
    await renderApp();
    openFirst();
    fireEvent.click(screen.getByRole("button", { name: "Xoá" }));
    expect(screen.getByText("Xoá món đồ này?")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("Xoá món đồ này?")).toBeNull();
    expect(editorOpen()).toBe(true);
  });
});

describe("App import/export", () => {
  beforeEach(useMemoryRepo);

  const openImport = () => fireEvent.click(menuItem("Import"));
  const openExport = () => fireEvent.click(menuItem("Export"));
  const exportOption = (i: number) =>
    document.querySelectorAll<HTMLElement>(".export-options button")[i];
  const tabButton = (name: string) =>
    Array.from(document.querySelectorAll<HTMLElement>(".tabs button")).find(
      (b) => b.textContent === name,
    )!;

  it("import modal switches tabs and keeps pasted CSV across tabs", async () => {
    await renderApp();
    openImport();
    expect(screen.getByText("Kéo nhiều ảnh vào đây")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Nhập 0 ảnh" })).toBeTruthy();
    expect(tabButton("Ảnh hàng loạt").className).toContain("active");

    fireEvent.click(tabButton("CSV / Excel"));
    expect(tabButton("CSV / Excel").className).toContain("active");
    expect(tabButton("Ảnh hàng loạt").className).not.toContain("active");
    expect(screen.getByText("Nhập danh sách từ bảng tính")).toBeTruthy();
    expect(document.querySelector("pre")!.textContent).toBe(CSV_TEMPLATE);
    const area = () =>
      screen.getByPlaceholderText("Dán nội dung CSV tại đây…") as HTMLTextAreaElement;
    fireEvent.change(area(), { target: { value: "a\nb\nc" } });
    expect(screen.getByText("Bỏ qua 2 dòng lỗi")).toBeTruthy();

    fireEvent.click(tabButton("JSON (backup)"));
    expect(screen.getByText("Khôi phục từ bản sao lưu")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Kiểm tra & import" })).toBeTruthy();

    fireEvent.click(tabButton("CSV / Excel"));
    expect(area().value).toBe("a\nb\nc");

    fireEvent.click(screen.getByRole("button", { name: "Huỷ" }));
    expect(screen.queryByText("THÊM NHIỀU MÓN")).toBeNull();
  });

  it("CSV tab lists the allowed category labels", async () => {
    await renderApp();
    openImport();
    fireEvent.click(tabButton("CSV / Excel"));
    expect(screen.getByText(`Loại dùng được: ${categoryNames.join(", ")}`)).toBeTruthy();
  });

  it('"Copy mẫu" copies the CSV template', async () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await renderApp();
    openImport();
    fireEvent.click(tabButton("CSV / Excel"));
    fireEvent.click(screen.getByRole("button", { name: /Copy mẫu/ }));
    expect(writeText).toHaveBeenCalledWith(CSV_TEMPLATE);
  });

  const area = () =>
    screen.getByPlaceholderText("Dán nội dung CSV tại đây…") as HTMLTextAreaElement;
  const primary = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

  it("CSV tab imports the template: preview, progress, summary, item visible", async () => {
    await renderApp();
    openImport();
    fireEvent.click(tabButton("CSV / Excel"));
    fireEvent.change(area(), { target: { value: CSV_TEMPLATE } });
    expect(screen.getByText("Sẽ nhập 1 món")).toBeTruthy();
    fireEvent.click(primary("Nhập 1 món"));
    await screen.findByText("Đã nhập: 1");
    fireEvent.click(primary("Xong"));
    expect(screen.queryByText("THÊM NHIỀU MÓN")).toBeNull();
    await screen.findByText("Đã thêm 1 món vào tủ");
    await waitFor(() => expect(cards()).toHaveLength(17));
    expect(cards().some((c) => c.textContent?.includes("Áo sơ mi trắng"))).toBe(true);
  });

  it("CSV tab reports invalid rows and imports only the valid ones", async () => {
    await renderApp();
    openImport();
    fireEvent.click(tabButton("CSV / Excel"));
    fireEvent.change(area(), {
      target: { value: "name,category\nA1,Áo\n,Áo\nA3,Áo\nA4,Xyz\nA5,Áo" },
    });
    expect(screen.getByText("Sẽ nhập 3 món")).toBeTruthy();
    expect(screen.getByText("Bỏ qua 2 dòng lỗi")).toBeTruthy();
    expect(screen.getByText("Thiếu tên món đồ")).toBeTruthy();
    expect(screen.getByText("Loại không hợp lệ: Xyz")).toBeTruthy();
    fireEvent.click(primary("Nhập 3 món"));
    await screen.findByText("Đã nhập: 3");
    fireEvent.click(primary("Xong"));
    await waitFor(() => expect(cards()).toHaveLength(19));
  });

  it("CSV tab disables import for empty, header-only and broken CSV", async () => {
    await renderApp();
    openImport();
    fireEvent.click(tabButton("CSV / Excel"));
    expect(primary("Nhập 0 món").disabled).toBe(true);
    fireEvent.change(area(), { target: { value: "name,category" } });
    expect(screen.getByText("Không có dòng dữ liệu nào")).toBeTruthy();
    expect(primary("Nhập 0 món").disabled).toBe(true);
    fireEvent.change(area(), { target: { value: 'name\n"abc' } });
    expect(screen.getByText(/dấu ngoặc kép chưa đóng ở dòng 2/)).toBeTruthy();
    expect(primary("Nhập 0 món").disabled).toBe(true);
  });

  it("picking a .csv file fills the text and shows the preview", async () => {
    await renderApp();
    openImport();
    fireEvent.click(tabButton("CSV / Excel"));
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([CSV_TEMPLATE], "mau.csv", { type: "text/csv" });
    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByText("Sẽ nhập 1 món");
    expect(area().value).toBe(CSV_TEMPLATE);
  });

  it("Photos tab with no files is disabled and adds nothing; the JSON tab is live", async () => {
    await renderApp();
    openImport();
    expect(primary("Nhập 0 ảnh").disabled).toBe(true);
    fireEvent.click(tabButton("JSON (backup)"));
    expect(primary("Kiểm tra & import").disabled).toBe(true);
    expect(screen.queryByText("Sắp có — hiện chỉ nhập được bằng CSV.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Huỷ" }));
    expect(cards()).toHaveLength(16);
  });

  it("export JSON downloads the server backup (pretty JSON, version 1) and CSV is unchanged", async () => {
    const blobs: Blob[] = [];
    const createObjectURL = vi.fn((b: Blob) => {
      blobs.push(b);
      return "blob:x";
    });
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    const read = (b: Blob) =>
      new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () =>
          resolve(new TextDecoder("utf-8", { ignoreBOM: true }).decode(r.result as ArrayBuffer));
        r.readAsArrayBuffer(b);
      });

    await renderApp();
    openExport();
    fireEvent.click(exportOption(0));
    await screen.findByText("Đã xuất JSON");
    expect(names).toEqual(["tu-do-cua-toi.json"]);
    expect(blobs[0].type).toBe("application/json");
    const text = await read(blobs[0]);
    expect(JSON.parse(text)).toMatchObject({ version: 1, items: [], locations: [], wearLogs: [] });
    expect(text).toBe(JSON.stringify(JSON.parse(text), null, 2));

    fireEvent.click(exportOption(1));
    expect(names).toEqual(["tu-do-cua-toi.json", "tu-do-cua-toi.csv"]);
    expect(blobs[1].type).toBe("text/csv;charset=utf-8");
    expect(await read(blobs[1])).toMatch(/^\uFEFFname,/);
    await screen.findByText("Đã xuất CSV");
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(screen.getByText("SAO LƯU & CHIA SẺ")).toBeTruthy();
  });

  it("JSON tab restores a pasted backup, shows the summary and toast; a following JSON export has the restored rows", async () => {
    const blobs: Blob[] = [];
    Object.defineProperty(URL, "createObjectURL", {
      value: vi.fn((b: Blob) => {
        blobs.push(b);
        return "blob:x";
      }),
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    await renderApp();
    openImport();
    fireEvent.click(tabButton("JSON (backup)"));
    fireEvent.change(screen.getByPlaceholderText('{"version": 1, "items": [...], ...}'), {
      target: { value: JSON.stringify(fixtureBackup) },
    });
    fireEvent.click(primary("Kiểm tra & import"));
    fireEvent.click(primary("Khôi phục"));
    await screen.findByText("Món thêm mới: 3");
    expect(screen.getByText("1 món chưa có ảnh")).toBeTruthy();
    await screen.findByText("Đã khôi phục bản sao lưu");
    fireEvent.click(primary("Xong"));

    openExport();
    fireEvent.click(exportOption(0));
    await screen.findByText("Đã xuất JSON");
    const text = await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.readAsText(blobs[0]);
    });
    expect(JSON.parse(text).items.map((i: { name: string }) => i.name)).toEqual(
      fixtureBackup.items.map((i) => i.name),
    );
  });

  it("export JSON failure shows the API message as a toast and downloads nothing", async () => {
    repoSwitch.memory = () => ({
      ...createMemoryRepo(starter, fixtureLocations),
      exportAll: async () => {
        throw new ApiError(503, "db_unavailable");
      },
    });
    const createObjectURL = vi.fn(() => "blob:x");
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    await renderApp();
    openExport();
    fireEvent.click(exportOption(0));
    await screen.findByText(API_ERROR_COPY.db_unavailable);
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(screen.queryByText("Đã xuất JSON")).toBeNull();
  });

  it("Escape and the close button close the modals", async () => {
    await renderApp();
    openExport();
    expect(screen.getByText("SAO LƯU & CHIA SẺ")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("SAO LƯU & CHIA SẺ")).toBeNull();

    openImport();
    fireEvent.click(document.querySelector<HTMLElement>(".import-header .icon-btn")!);
    expect(screen.queryByText("THÊM NHIỀU MÓN")).toBeNull();
  });
});

describe("App (photos over the API)", () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  it("a failed photo step keeps the editor open and the retry PUTs the same item id", async () => {
    Object.defineProperty(URL, "createObjectURL", {
      value: () => "blob:photo",
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
    const calls: { method: string; url: string }[] = [];
    let photoAttempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        calls.push({ method, url });
        if (method === "GET")
          return json(url.endsWith("/items") ? { items: [] } : { locations: [] });
        const id = /\/items\/([^/]+)/.exec(url)![1];
        const row = {
          id,
          name: "Áo mới",
          category: "top",
          status: "active",
          colors: [],
          seasons: [],
          tags: [],
          created_at: "2026-01-01T00:00:00Z",
          wear_count: 0,
          last_worn: null,
        };
        if (!url.endsWith("/photo")) return json({ item: row });
        return ++photoAttempts === 1
          ? json({ error: { code: "photo_upload_failed" } }, 502)
          : json({ item: { ...row, primary_photo_id: "22222222-2222-4222-8222-222222222222" } });
      }),
    );
    try {
      render(<App />);
      await screen.findByText("0 kết quả");
      fireEvent.click(screen.getAllByRole("button", { name: "Thêm món đồ" })[0]);
      fireEvent.change(screen.getByPlaceholderText("Ví dụ: Áo sơ mi linen trắng"), {
        target: { value: "Áo mới" },
      });
      const input = document.querySelector<HTMLInputElement>("input[type=file]:not([capture])")!;
      fireEvent.change(input, {
        target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] },
      });
      await waitFor(() => expect(document.querySelector(".upload-zone img")).toBeTruthy());
      const save = () => screen.getByRole("button", { name: /Lưu món đồ/ });
      fireEvent.click(save());
      await screen.findByText(/Đã lưu món đồ nhưng chưa lưu được ảnh/);
      expect(screen.getByText("CHI TIẾT MÓN ĐỒ")).toBeTruthy();
      await waitFor(() => expect((save() as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(save());
      await screen.findByText("Đã lưu thay đổi");
      const itemPuts = calls.filter((c) => c.method === "PUT" && !c.url.endsWith("/photo"));
      expect(new Set(itemPuts.map((c) => c.url)).size).toBe(1);
      expect(calls.filter((c) => c.url.endsWith("/photo"))).toHaveLength(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("duplicate clears the photo", async () => {
    const PHOTO = "22222222-2222-4222-8222-222222222222";
    const row = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Áo có ảnh",
      category: "top",
      status: "active",
      colors: [],
      seasons: [],
      tags: [],
      created_at: "2026-01-01T00:00:00Z",
      wear_count: 1,
      last_worn: null,
      primary_photo_id: PHOTO,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        json(url.endsWith("/items") ? { items: [row] } : { locations: [] }),
      ),
    );
    try {
      render(<App />);
      fireEvent.click(await screen.findByRole("heading", { name: "Áo có ảnh" }));
      expect(document.querySelector(".upload-zone img")?.getAttribute("src")).toBe(
        `/api/photos/${PHOTO}`,
      );
      fireEvent.click(screen.getByRole("button", { name: "Nhân bản" }));
      expect(document.querySelector(".upload-zone img")).toBeNull();
      expect(screen.queryByRole("button", { name: "Bỏ ảnh" })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("App (no sign-in)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("items load from /api, no login field, no sign-out", async () => {
    const apiRow = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "Áo từ server",
      category: "top",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (url: string) =>
          new Response(
            JSON.stringify(url.endsWith("/locations") ? { locations: [] } : { items: [apiRow] }),
            { headers: { "Content-Type": "application/json" } },
          ),
      ),
    );
    render(<App />);
    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(screen.getAllByText("Áo từ server").length).toBeGreaterThan(0);
    expect(document.querySelector("input[type=email], input[type=password]")).toBeNull();
    expect(screen.queryByText("Đăng xuất")).toBeNull();
  });

  it("no sign-out without onSignOut", async () => {
    useMemoryRepo();
    await renderApp();
    expect(screen.queryByText("Đăng xuất")).toBeNull();
    expect(screen.queryByLabelText("Đăng xuất")).toBeNull();
  });

  it("settings button is always shown and opens the AI & credit panel", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (url: string) =>
          new Response(
            JSON.stringify(
              url.includes("/ai-settings")
                ? { settings: null }
                : url.includes("/ai/credits")
                  ? {
                      credits: {
                        balance: { period: "2026-12", monthly: 3, lasting: 2, total: 5 },
                        welcome: "approved",
                        capReached: false,
                        costs: { photo_fill: 1, suggest: 1, outfit_render: 13 },
                        provider: "gemini",
                        render: { provider: "openai", capReached: false, enabled: true },
                      },
                    }
                  : url.endsWith("/locations")
                    ? { locations: [] }
                    : { items: [] },
            ),
            { headers: { "Content-Type": "application/json" } },
          ),
      ),
    );
    render(<App />);
    fireEvent.click(await screen.findByLabelText("Cài đặt"));
    expect(await screen.findByText("AI & credit")).toBeTruthy();
    await screen.findByText("Tổng credit");
    expect(screen.queryByText("Dán API key")).toBeNull();
  });
});
