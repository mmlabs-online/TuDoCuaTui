import { CHARACTER_REF_COST_MICRO_USD } from "@/constants/characters";
import { ADMIN_ERROR_CODES, type AdminErrorCode } from "@/data/aiAdmin";
import { aiErrorMessage } from "@/features/settings/copy";
import type { AdminKeyProvider } from "./adminProviders";
import { formatUsd } from "./format";

export const ADMIN_COPY = {
  open: "Quản trị AI",
  eyebrow: "CHỦ SỞ HỮU",
  eyebrowAdmin: "QUẢN TRỊ VIÊN",
  title: "Quản trị AI",
  back: "Về tủ đồ",
  noPermission: {
    title: "Bạn không có quyền vào trang này",
    body: "Trang quản trị AI chỉ dành cho chủ sở hữu và quản trị viên.",
    link: "Về tủ đồ",
  },
  loading: "Đang tải…",
  retry: "Thử lại",
  refresh: "Làm mới",
  spend: {
    title: "Chi tiêu tháng này (ước tính)",
    month: (label: string) => `Tháng ${label}`,
    amount: (spent: string, cap: string) => `${spent} / ${cap}`,
    percent: (n: number) => `${n}%`,
    none: "Chưa phát sinh chi phí tháng này",
    warn: "Sắp chạm trần chi tiêu của tháng",
    full: "AI tạm tắt đến hết tháng này",
    bar: "Mức chi tiêu so với trần tháng",
  },
  keys: {
    title: "Key AI dùng chung",
    saved: (hint: string) => `Đã lưu: ${hint}`,
    none: "Chưa có key",
    ownerOnly: "Chỉ chủ sở hữu mới đặt hoặc thay key.",
    set: "Đặt key",
    replace: "Thay key",
    test: "Kiểm tra",
    save: "Lưu",
    cancel: "Huỷ",
    placeholder: "Dán API key",
    inputLabel: (provider: string) => `API key ${provider}`,
    savedOk: "Đã lưu key",
    testOk: "Key hoạt động",
    testFailed: "Kiểm tra thất bại: ",
    confirm: {
      title: (provider: string) => `Thay key cho ${provider}?`,
      body: "Key cũ sẽ bị ghi đè.",
      confirm: "Ghi đè",
      cancel: "Giữ key cũ",
    },
  },
  pending: {
    title: "Chờ duyệt credit chào mừng",
    empty: "Không có tài khoản nào đang chờ duyệt",
    signedUp: (d: string) => `Đăng ký ${d}`,
    amount: (n: number) => `${n} credit`,
    approve: "Duyệt",
    addCredits: "Cộng credit",
    idLabel: "Mã tài khoản",
    confirm: {
      title: (id: string, n: number) => `Duyệt ${n} credit chào mừng cho ${id}?`,
      confirm: "Duyệt",
      cancel: "Chưa duyệt",
    },
    approved: (n: number) => `Đã duyệt ${n} credit`,
    notFound: "Tài khoản này không còn chờ duyệt",
  },
  credits: {
    title: "Cộng credit thủ công",
    userLabel: "Mã tài khoản (UUID)",
    userPlaceholder: "Dán mã tài khoản",
    mine: "Tài khoản của tôi",
    amountLabel: "Số credit",
    submit: "Cộng credit",
    badUser: "Mã tài khoản không hợp lệ",
    badAmount: "Nhập số nguyên từ 1 đến 100000",
    hint: "Credit cộng tay không hết hạn",
    confirm: {
      title: (n: number) => `Cộng ${n} credit?`,
      body: (id: string) => `Cho tài khoản ${id}. Không thể hoàn tác.`,
      confirm: "Cộng",
      cancel: "Huỷ",
    },
    done: (n: number) => `Đã cộng ${n} credit`,
    retryHint:
      "Chưa rõ đã cộng hay chưa. Bấm Cộng credit lần nữa để gửi lại cùng yêu cầu (không bị cộng hai lần).",
  },
  grants: {
    title: "Cài đặt tặng credit",
    welcome: "Credit chào mừng",
    monthly: "Credit hằng tháng",
    hint: "Chỉ áp dụng cho lần cấp sau",
    save: "Lưu",
    saved: "Đã lưu cài đặt",
  },
  aiConfig: {
    title: "Cài đặt AI",
    priceLabels: {
      photo_fill: "Giá chụp ảnh điền sẵn",
      suggest: "Giá gợi ý phối đồ",
      outfit_render: "Giá thử đồ",
    },
    priceUnit: "credit cho mỗi lần",
    capLabel: "Trần chi tiêu mỗi tháng (USD)",
    capHint: (ceiling: string) => `Tối đa ${ceiling}`,
    capLowerHint: "Hạ trần xuống dưới mức đã chi sẽ tắt AI ngay, không hoàn lại",
    capOwnerOnly:
      "Chỉ chủ sở hữu mới được nâng trần chi tiêu. Bạn vẫn có thể hạ trần hoặc đổi giá.",
    capInvalid: (ceiling: string) => `Trần chi tiêu phải từ $0 đến ${ceiling}`,
    priceInvalid: (label: string, max: number) => `${label} phải là số nguyên từ 0 đến ${max}`,
    tryOnLabel: "Cho phép thử đồ",
    tryOnOn: "Bật",
    tryOnOff: "Tắt",
    tryOnField: "Thử đồ",
    capField: "Trần",
    save: "Lưu",
    saved: "Đã lưu cài đặt AI",
    confirm: {
      title: "Lưu cài đặt AI?",
      line: (label: string, from: string, to: string) => `${label}: ${from} → ${to}`,
      join: "; ",
      confirm: "Lưu",
      cancel: "Huỷ",
    },
    zeroConfirm: {
      title: "Đặt giá bằng 0?",
      body: (labels: string) =>
        `${labels} = 0: người dùng dùng miễn phí, chỉ còn trần chi tiêu giới hạn. Không hoàn lại phần đã chi.`,
      join: ", ",
      confirm: "Vẫn đặt giá 0",
      cancel: "Quay lại",
    },
    errors: {
      invalidTryOn: "Cài đặt thử đồ không hợp lệ",
      invalidShape: "Cài đặt không hợp lệ. Tải lại trang rồi thử lại",
    },
  },
  characters: {
    title: "Nhân vật thử đồ",
    ready: "Đã có",
    missing: "Chưa tạo",
    version: (n: number) => `v${n}`,
    date: (d: string) => `Cập nhật ${d}`,
    noDate: "—",
    generate: "Tạo",
    regenerate: "Tạo lại",
    generateLabel: (name: string) => `Tạo ảnh gốc cho ${name}`,
    regenerateLabel: (name: string) => `Tạo lại ảnh gốc cho ${name}`,
    working: "Đang tạo…",
    done: (name: string) => `Đã tạo ảnh gốc cho ${name}`,
    confirm: {
      title: (name: string) => `Tạo ảnh gốc cho ${name}?`,
      cost: `Ước tính tối đa khoảng ${formatUsd(CHARACTER_REF_COST_MICRO_USD)} cho mỗi lần tạo.`,
      note: "Ảnh thử đồ đã tạo vẫn giữ nguyên cho đến khi người dùng vẽ lại.",
      confirm: "Tạo",
      cancel: "Huỷ",
    },
  },
  accounts: {
    title: "Tài khoản",
    empty: "Chưa có tài khoản nào",
    more: "Tải thêm",
    moreFailed: "Không tải thêm được. Thử lại",
    sortLabel: "Sắp xếp theo",
    sortHint: "Credit và dung lượng chỉ sắp xếp trong các tài khoản đã tải",
    sort: { lastActive: "Hoạt động gần nhất", credits: "Credit", storage: "Dung lượng" },
    lastActive: (d: string) => `Hoạt động ${d}`,
    neverActive: "Chưa hoạt động",
    credits: (n: number) => `${n} credit`,
    open: (who: string) => `Xem chi tiết ${who}`,
    back: "Về danh sách",
    notFound: "Không tìm thấy tài khoản này",
    fields: {
      id: "Mã tài khoản",
      email: "Email",
      firstSeen: "Tham gia",
      lastActive: "Hoạt động gần nhất",
      items: "Số món đồ",
      photos: "Số ảnh",
      renders: "Số ảnh thử đồ",
      storage: "Dung lượng render",
      monthly: "Credit tháng",
      lasting: "Credit không hết hạn",
      total: "Tổng credit",
      welcome: "Credit chào mừng",
      notice: "Đã đồng ý thông báo AI",
    },
    noEmail: "Chưa có email",
    photoCount: (n: number, cap: number | null) => (cap === null ? `${n}` : `${n} / ${cap}`),
    welcome: { approved: "Đã duyệt", pending: "Chờ duyệt", none: "Chưa có" },
    notice: { yes: "Đã đồng ý", no: "Chưa đồng ý", unknown: "Chưa rõ" },
    history: {
      title: "Lịch sử cấp credit",
      empty: "Chưa có lần cấp credit nào",
      capped: (n: number) => `Chỉ hiện ${n} lần cấp gần nhất`,
      bucket: { welcome: "Chào mừng", monthly: "Hằng tháng", manual: "Cộng tay" },
      pendingApproval: "Chờ duyệt",
      amount: (n: number) => `+${n}`,
    },
    actions: { approve: "Duyệt", addCredits: "Thêm credit" },
  },
  deletion: {
    title: "Xoá dữ liệu tài khoản",
    hint: "Chỉ xoá khi chính người dùng yêu cầu hoặc tài khoản đã bị bỏ hoang.",
    protected: {
      owner: "Đây là tài khoản chủ sở hữu, không thể xoá ở đây.",
      self: "Đây là tài khoản của bạn, không thể tự xoá ở đây.",
      admin: "Đây là tài khoản quản trị viên, không thể xoá ở đây.",
    },
    open: "Xoá dữ liệu tài khoản",
    dialog: {
      title: "Xoá toàn bộ dữ liệu tài khoản này?",
      counts: (items: number, photos: number, renders: number, bytes: string) =>
        `Sẽ xoá ${items} món đồ, ${photos} ảnh, ${renders} ảnh thử đồ (${bytes}) cùng toàn bộ lịch sử mặc, địa điểm, cài đặt và credit.`,
      irreversible: "Không thể hoàn tác sau khi xoá xong.",
      grace:
        "Dữ liệu bị xoá sau 7 ngày. Trong thời gian chờ, tài khoản chỉ xem được và bạn có thể huỷ.",
      identityUntouched: "Tài khoản mmlabs Identity không bị ảnh hưởng.",
      typePrompt: "Gõ định danh sau để xác nhận:",
      inputLabel: "Định danh tài khoản",
      confirm: "Lên lịch xoá",
      cancel: "Giữ lại",
    },
    scheduled: (when: string) =>
      `Đã lên lịch xoá dữ liệu lúc ${when} (UTC+7). Trong thời gian chờ tài khoản chỉ xem được.`,
    purging: "Đang xoá dữ liệu tài khoản. Không thể huỷ nữa.",
    cancel: {
      open: "Huỷ xoá",
      title: "Huỷ lịch xoá tài khoản?",
      body: "Tài khoản sẽ dùng bình thường trở lại.",
      confirm: "Huỷ xoá",
      keep: "Giữ lịch xoá",
    },
    cancelled: "Đã huỷ lịch xoá",
  },
  audit: {
    title: "Nhật ký quản trị",
    empty: "Chưa có hoạt động nào",
    more: "Xem thêm",
    moreFailed: "Không tải thêm được. Thử lại",
    actor: (id: string) => `bởi ${id}`,
    target: (id: string) => `cho ${id}`,
    unknown: (action: string) => action,
    actions: {
      "ai_key.replaced": (provider: string) => `Đã thay key ${provider}`,
      "ai_key.deleted": (provider: string) => `Đã xoá key ${provider}`,
      "credit_settings.updated": (o: string, n: string) =>
        `Đã đổi cài đặt tặng credit: ${o} → ${n}`,
      "welcome.approved": (amount: string) => `Đã duyệt tài khoản mới (${amount} credit)`,
      "credits.manual_added": (amount: string) => `Đã cộng ${amount} credit`,
      "character.generated": (character: string, version: string) =>
        `Đã tạo ảnh gốc ${character} (${version})`,
      "account.delete_scheduled": (when: string) => `Đã lên lịch xoá tài khoản (lúc ${when})`,
      "account.delete_cancelled": (when: string) => `Đã huỷ lịch xoá tài khoản (dự kiến ${when})`,
      "account.delete_completed": () => "Đã xoá xong dữ liệu tài khoản",
    },
    settings: (welcome: string, monthly: string) => `chào mừng ${welcome}, hằng tháng ${monthly}`,
    noValue: "?",
  },
} as const;

export const PROVIDER_LABELS: Record<AdminKeyProvider, string> = {
  claude: "Claude",
  gemini: "Gemini",
  openai: "OpenAI",
};

export const ADMIN_ERRORS: Record<(typeof ADMIN_ERROR_CODES)[number], string> = {
  forbidden: "Chỉ chủ sở hữu mới dùng được trang này",
  not_found: "Không tìm thấy",
  invalid_input: "Dữ liệu không hợp lệ, kiểm tra lại mã tài khoản và số credit",
  unknown_user: "Tài khoản này chưa có sổ credit (chưa từng đăng nhập) hoặc mã bị sai",
  conflict: "Nhân vật đang được cập nhật ở nơi khác. Làm mới rồi thử lại",
  photos_unavailable: "Kho ảnh chưa sẵn sàng, chưa tạo được nhân vật",
  character_store_failed: "Không lưu được ảnh nhân vật. Ảnh cũ vẫn giữ nguyên, thử lại sau",
  account_protected: "Tài khoản này được bảo vệ, không thể xoá ở đây",
  confirm_mismatch: "Định danh chưa khớp. Kiểm tra lại rồi gõ lại",
  deletion_too_late: "Đang xoá dữ liệu nên không huỷ được nữa",
  grant_key_mismatch: "Yêu cầu trước đó khác nội dung. Bấm Cộng credit lần nữa để gửi yêu cầu mới",
};

/** Vietnamese message for a failed AI config save; the server's field/reason pick the sentence, never its text. */
export function aiConfigErrorMessage(
  code: AdminErrorCode | string,
  field: string | undefined,
  reason: string | undefined,
  bounds: { priceMax: number; capCeilingMicroUsd: number },
  requestId?: string,
): string {
  const C = ADMIN_COPY.aiConfig;
  if (code === "forbidden") return C.capOwnerOnly;
  if (code !== "invalid_input") return adminErrorMessage(code, requestId);
  if (field === "capMicroUsd" && reason === "capInvalid")
    return C.capInvalid(formatUsd(bounds.capCeilingMicroUsd));
  if (field === "tryOnEnabled" && reason === "flagInvalid") return C.errors.invalidTryOn;
  const price = /^prices\.(photo_fill|suggest|outfit_render)$/.exec(field ?? "");
  if (price && reason === "priceInvalid")
    return C.priceInvalid(C.priceLabels[price[1] as keyof typeof C.priceLabels], bounds.priceMax);
  return C.errors.invalidShape;
}

export function adminErrorMessage(code: AdminErrorCode | string, requestId?: string): string {
  return Object.prototype.hasOwnProperty.call(ADMIN_ERRORS, code)
    ? ADMIN_ERRORS[code as keyof typeof ADMIN_ERRORS]
    : aiErrorMessage(code, requestId);
}
