export const LAYOUT_COPY = {
  addItem: "Thêm món đồ",
  more: "Thêm tuỳ chọn",
  import: "Import",
  export: "Export",
  stale: {
    some: (n: number) => `Hôm nay có ${n} món lâu chưa mặc — thử một món nhé?`,
    none: "Không có món nào bị bỏ quên quá 90 ngày.",
    noData:
      "Chưa có lần mặc nào được ghi lại. Chọn một bộ trong “Hôm nay mặc gì?” rồi bấm “Mặc bộ này hôm nay” để bắt đầu.",
  },
  collage: "Một vài món đồ trong bộ sưu tập",
  signOut: "Đăng xuất",
  update: {
    title: "Có bản mới",
    body: "Tải lại để cập nhật. Nội dung chưa lưu sẽ mất.",
    reload: "Tải lại",
    later: "Để sau",
  },
  version: (v: string) => `Phiên bản ${v}`,
  serverUnavailable: {
    title: "Không kết nối được máy chủ",
    body: "Ứng dụng cần máy chủ để tải tủ đồ. Kiểm tra kết nối rồi thử lại.",
    retry: "Thử lại",
    retrying: "Đang thử lại…",
    devHint:
      "Dev: chạy server Node (pnpm start) và làm mới token theo mục Development trong README.",
  },
} as const;
