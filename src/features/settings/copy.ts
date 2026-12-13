import type { AiErrorCode } from "@/shared/ai/errors";

export const SETTINGS_COPY = {
  open: "Cài đặt",
  close: "Đóng",
  eyebrow: "CÀI ĐẶT",
  loading: "Đang tải…",
  retry: "Thử lại",
  providerOptions: { claude: "Claude", gemini: "Gemini" },
} as const;

/** Credit-based AI: balance, prices, blocked states and the old-key row (F-706.7). */
export const CREDITS_COPY = {
  cost: (n: number) => `· ${n} credit`,
  balance: (total: number) => `Còn ${total} credit`,
  batch: (n: number, cost: number) => `${n} ảnh × ${cost} credit = ${n * cost} credit`,
  batchShort: (k: number) => `Số dư chỉ đủ cho ${k} ảnh, các ảnh còn lại sẽ không được gắn thẻ AI`,
  /** "2026-11" → "11/2026" by string split (no Date: no time-zone shift). */
  period: (p: string) => {
    const [y, m] = p.split("-");
    return y && m ? `${m}/${y}` : p;
  },
  states: {
    welcomePending:
      "Tài khoản của bạn đang chờ duyệt để nhận credit AI. Bạn vẫn dùng các chức năng khác bình thường.",
    outOfCredit: "Bạn đã hết credit AI. Credit hàng tháng được cộng lại vào đầu tháng sau.",
    capOff: "AI đang tạm tắt đến hết tháng này, các chức năng khác vẫn dùng bình thường",
  },
  panel: {
    title: "AI & credit",
    total: "Tổng credit",
    monthly: (period: string) => `Credit hàng tháng (${period})`,
    lasting: "Credit dài hạn",
    prices: "Giá mỗi lần dùng",
    photoFill: "Tự điền từ ảnh",
    suggest: "Gợi ý phối đồ bằng AI",
    provider: "Nhà cung cấp",
  },
  oldKey: {
    label: "Key API cũ vẫn còn lưu trên máy chủ",
    button: "Xoá key cũ",
    deleted: "Đã xoá key cũ",
    confirm: {
      title: "Xoá key cũ?",
      body: "Key sẽ bị xoá khỏi máy chủ. AI không còn dùng key này.",
      confirm: "Xoá key cũ",
      cancel: "Giữ lại",
    },
  },
} as const;

export const AI_ERRORS: Record<AiErrorCode, string> = {
  bad_request: "Dữ liệu không hợp lệ",
  unauthorized: "Phiên truy cập đã hết hạn — tải lại trang để đăng nhập lại",
  method_not_allowed: "Thao tác không được hỗ trợ",
  payload_too_large: "Dữ liệu quá lớn",
  invalid_json: "Dữ liệu không hợp lệ",
  unsupported_media_type: "Dữ liệu không hợp lệ",
  forbidden_origin: "Không có quyền thao tác",
  db_unavailable: "Máy chủ dữ liệu đang bận, thử lại sau",
  invalid_provider: "Nhà cung cấp không hợp lệ",
  invalid_model: "Model không hợp lệ, chọn model khác",
  invalid_key_format: "Key không đúng định dạng (20–256 ký tự, không có khoảng trắng)",
  key_required: "Đổi nhà cung cấp thì cần nhập key mới",
  not_configured: "Chưa có key — lưu key trước khi kiểm tra",
  key_unreadable: "Không đọc được key đã lưu — hãy nhập lại key",
  invalid_key: "Key không hợp lệ hoặc đã bị thu hồi",
  key_forbidden: "Key không có quyền dùng model này",
  model_unavailable: "Model này hiện không dùng được với key của bạn",
  provider_rate_limited: "Nhà cung cấp đang giới hạn lượt gọi, thử lại sau ít phút",
  provider_unavailable: "Nhà cung cấp AI đang gặp sự cố, thử lại sau",
  rate_limited: "Thao tác quá nhiều lần, thử lại sau ít phút",
  server_misconfigured: "AI chưa được cấu hình trên máy chủ",
  internal: "Lỗi máy chủ",
  invalid_photo: "Ảnh không hợp lệ — chỉ nhận ảnh JPEG",
  request_timeout: "Tải ảnh lên quá lâu, thử lại",
  provider_bad_response: "AI trả về kết quả không đọc được, thử lại",
  ai_busy: "AI đang bận, thử lại sau vài giây",
  ai_cap_reached: CREDITS_COPY.states.capOff,
  credits_exhausted: "Bạn đã hết credit AI",
  welcome_pending: "Credit chào mừng đang chờ duyệt",
  tryon_off: "Thử đồ trên nhân vật đang tạm tắt",
  not_available: "Tính năng AI chỉ có khi dùng máy chủ",
  network: "Không kết nối được máy chủ — kiểm tra mạng hoặc tải lại trang để đăng nhập lại",
};

export function aiErrorMessage(code: string, requestId?: string): string {
  const known = Object.prototype.hasOwnProperty.call(AI_ERRORS, code);
  const msg = known ? AI_ERRORS[code as AiErrorCode] : AI_ERRORS.internal;
  return requestId && (!known || code === "internal") ? `${msg} (mã ${requestId})` : msg;
}
