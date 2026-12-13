import { ADMIN_ERROR_CODES, type AdminErrorCode } from "@/data/aiAdmin";
import { aiErrorMessage } from "@/features/settings/copy";
import type { AdminKeyProvider } from "./adminProviders";

export const ADMIN_COPY = {
  open: "Quản trị AI",
  eyebrow: "CHỦ SỞ HỮU",
  eyebrowAdmin: "QUẢN TRỊ VIÊN",
  title: "Quản trị AI",
  close: "Đóng",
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
  grant_key_mismatch: "Yêu cầu trước đó khác nội dung. Bấm Cộng credit lần nữa để gửi yêu cầu mới",
};

export function adminErrorMessage(code: AdminErrorCode | string, requestId?: string): string {
  return Object.prototype.hasOwnProperty.call(ADMIN_ERRORS, code)
    ? ADMIN_ERRORS[code as keyof typeof ADMIN_ERRORS]
    : aiErrorMessage(code, requestId);
}
