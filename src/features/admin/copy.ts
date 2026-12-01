import { ADMIN_ERROR_CODES, type AdminErrorCode } from "@/data/aiAdmin";
import { aiErrorMessage } from "@/features/settings/copy";
import type { AdminKeyProvider } from "./adminProviders";

export const ADMIN_COPY = {
  open: "Quản trị AI",
  eyebrow: "CHỦ SỞ HỮU",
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
} as const;

export const PROVIDER_LABELS: Record<AdminKeyProvider, string> = {
  claude: "Claude",
  gemini: "Gemini",
  openai: "OpenAI",
};

export const ADMIN_ERRORS: Record<(typeof ADMIN_ERROR_CODES)[number], string> = {
  forbidden: "Chỉ chủ sở hữu mới dùng được trang này",
  not_found: "Không tìm thấy",
};

export function adminErrorMessage(code: AdminErrorCode | string, requestId?: string): string {
  return Object.prototype.hasOwnProperty.call(ADMIN_ERRORS, code)
    ? ADMIN_ERRORS[code as keyof typeof ADMIN_ERRORS]
    : aiErrorMessage(code, requestId);
}
