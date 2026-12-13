import { CREDITS_COPY, aiErrorMessage } from "@/features/settings/copy";

const COLD = "Trời lạnh";
const HOT = "Trời nóng";

export const OUTFITS_COPY = {
  entry: "Hôm nay mặc gì?",
  eyebrow: "GỢI Ý HÔM NAY",
  title: "Hôm nay mặc gì?",
  season: (s: string) => `Mùa ${s}`,
  heading: (s: string, w: { cold: boolean; hot: boolean }) =>
    w.hot ? HOT : w.cold ? COLD : `Mùa ${s}`,
  fallbackNote: (s: string, w: { cold: boolean; hot: boolean }) =>
    w.hot
      ? "Tủ đồ chưa có đồ cho trời nóng — gợi ý có thể chưa phù hợp."
      : w.cold
        ? "Tủ đồ chưa có đồ cho trời lạnh — gợi ý có thể chưa phù hợp."
        : `Tủ đồ chưa có đồ cho mùa ${s} — gợi ý có thể chưa phù hợp.`,
  outfitLabel: (n: number) => `Bộ ${n}`,
  reasons: {
    season: (s: string) => `Hợp mùa ${s}`,
    seasonFit: "Hợp mùa",
    cold: COLD,
    hot: HOT,
    rain: "Có thể mưa",
    color: "Có màu bạn chọn",
  },
  weather: {
    label: "Thời tiết",
    off: "Tắt",
    loading: "Đang xem thời tiết…",
    unavailable: "Chưa lấy được thời tiết, gợi ý theo mùa.",
    summary: (name: string, minC: number, maxC: number, rain: number | null) =>
      `${name} · ${Math.round(minC)}–${Math.round(maxC)}°C` +
      (rain === null ? "" : ` · Mưa ${Math.round(rain)}%`),
    credit: "Open-Meteo",
    creditUrl: "https://open-meteo.com/",
  },
  occasion: { label: "Dịp", any: "Tất cả" },
  colors: {
    label: "Màu chủ đạo",
    any: "Tự do",
    hint: "Chọn tối đa 3 màu",
    full: "Đã chọn 3/3 màu, bỏ bớt để chọn màu khác",
    noMatch: "Chưa có bộ nào có màu bạn chọn, đây là gợi ý gần nhất.",
  },
  ai: {
    icon: "✨",
    toggle: "Gợi ý bằng AI",
    chip: "AI",
    loading: "Đang nhờ AI gợi ý…",
    run: "Nhờ AI gợi ý",
    stale: "Thời tiết, dịp hoặc màu đã đổi. Bấm “Nhờ AI gợi ý” để AI gợi ý lại.",
    note: (code: string): string => {
      if (code === "rate_limited") return "Hôm nay đã dùng hết lượt AI, đang dùng gợi ý thường.";
      if (code === "provider_rate_limited")
        return "Nhà cung cấp AI đang giới hạn lượt gọi, thử lại sau ít phút.";
      if (code === "ai_busy") return "AI đang bận, thử lại sau vài giây.";
      if (code === "credits_exhausted" || code === "welcome_pending" || code === "ai_cap_reached")
        return `${aiErrorMessage(code)}, đang dùng gợi ý thường.`;
      if (code === "request_timeout" || code === "provider_unavailable" || code === "network")
        return "Chưa gọi được AI, thử lại sau.";
      if (code === "provider_bad_response") return "AI chưa đưa ra được bộ đồ hợp lệ.";
      return "AI không khả dụng, đang dùng gợi ý thường.";
    },
  },
  shuffle: "Đổi gợi ý",
  close: "Đóng",
  empty: {
    title: "Chưa đủ đồ để phối",
    body: "Cần ít nhất một áo và một quần/váy, hoặc một đầm, set đồ hay áo dài đang dùng.",
  },
  openItem: (name: string) => `Mở ${name}`,
} as const;

/** "Xem trên nhân vật" (F-711.6.3). The notice body is D59 (7) word for word. */
export const TRYON_COPY = {
  open: "Xem trên nhân vật",
  withCost: (n: number) => `Xem trên nhân vật ${CREDITS_COPY.cost(n)}`,
  checking: "Đang kiểm tra…",
  collapse: "Thu gọn",
  retry: "Thử lại",
  picker: {
    legend: "Chọn nhân vật",
    none: "Nhân vật chưa sẵn sàng.",
    failed: "Chưa tải được danh sách nhân vật.",
  },
  notice: {
    title: "Trước khi vẽ",
    body: 'Khi bạn bấm "Xem trên nhân vật", ảnh chính của từng món trong bộ đồ được gửi tới OpenAI để vẽ một nhân vật 3D mặc bộ đồ đó. Nếu ảnh có người hoặc khuôn mặt, ảnh vẫn được gửi. Ảnh vẽ được lưu trong Google Drive của bạn. Mỗi lần vẽ tốn 13 tín dụng.',
    accept: (n: number) => `Đồng ý và vẽ ${CREDITS_COPY.cost(n)}`,
    later: "Để sau",
  },
  redraw: {
    label: (n: number) => `Vẽ lại ${CREDITS_COPY.cost(n)}`,
    confirm: (n: number) => `Vẽ lại sẽ tốn ${n} credit và thay ảnh hiện tại.`,
    cancel: "Huỷ",
  },
  generating: "Đang vẽ… thường mất khoảng 1–2 phút. Bạn có thể đóng cửa sổ này.",
  slow: "Lâu hơn dự kiến, bạn chờ thêm chút nhé.",
  failed: "Chưa vẽ được lần này.",
  noCharge: "Bạn không bị trừ credit.",
  retryFree: "Thử lại sẽ không bị trừ credit lần nữa.",
  lookupFailed: "Chưa kiểm tra được chi phí.",
  creditsFailed: "Chưa tải được số credit.",
  cached: `Ảnh đã vẽ trước đó ${CREDITS_COPY.cost(0)}`,
  stale: "Ảnh vẽ theo phiên bản cũ của nhân vật.",
  notShown: (names: string[]) => `Không hiển thị: ${names.join(", ")}.`,
  blocked: {
    aiOff: "Tính năng này chưa sẵn sàng.",
    notConfigured: "Nhân vật chưa sẵn sàng, thử lại sau.",
    nothingToDraw: "Bộ đồ này chưa có ảnh để vẽ.",
    tryOnOff: "Thử đồ trên nhân vật đang tạm tắt.",
    short: (total: number, cost: number) => `Còn ${total} credit, chưa đủ ${cost} credit để vẽ.`,
  },
  image: {
    alt: (name: string) => `${name} mặc bộ đồ`,
    failed: "Không tải được ảnh.",
  },
} as const;
