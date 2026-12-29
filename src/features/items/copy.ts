export const EDITOR_COPY = {
  save: "Lưu món đồ",
  close: "Đóng",
  duplicate: "Nhân bản",
  saving: "Đang lưu…",
  photo: {
    takePhoto: "Chụp ảnh",
    pickFromLibrary: "Chọn từ thư viện",
    loadFailed: "Không tải được ảnh",
    loadFailedHint: "Nhấp để chọn ảnh khác",
    hint: "JPG, PNG, WebP, HEIC · tối đa 10 MB",
    preparing: "Đang xử lý ảnh…",
    uploading: "Đang tải ảnh lên…",
    errors: {
      tooLarge: "Ảnh lớn hơn 10 MB — hãy chọn ảnh nhỏ hơn",
      unsupportedType: "Chỉ nhận ảnh JPG, PNG, WebP hoặc HEIC",
      heicUnsupported:
        "Trình duyệt này chưa đọc được ảnh HEIC — hãy chọn ảnh JPG/PNG hoặc dùng Safari",
      unreadable: "Không đọc được ảnh này — thử ảnh khác nhé",
      tooLargeAfterResize: "Ảnh vẫn quá lớn sau khi nén — thử ảnh khác nhé",
      tooManyPixels: "Ảnh có độ phân giải quá lớn (tối đa khoảng 50 MP) — hãy chọn ảnh nhỏ hơn",
    },
  },
  ai: {
    button: "Tự điền từ ảnh",
    busy: "Đang phân tích ảnh…",
    disclosure: (provider: string) => `Ảnh sẽ được gửi tới ${provider} để AI phân tích`,
    undo: "Hoàn tác",
    filled: (n: number) => `Đã điền ${n} mục`,
    nothing: "AI không có gì để điền thêm",
    noPhoto: "Thêm ảnh để dùng tự điền",
    loadFailed: "Không tải được thông tin credit AI",
    retry: "Thử lại",
    rateLimited: "Đã hết lượt dùng AI, thử lại sau",
  },
  errors: {
    nameRequired: "Vui lòng nhập tên món đồ",
    nameTooLong: (max: number) => `Tên tối đa ${max} ký tự`,
    priceNegative: "Giá không được âm",
    priceInvalid: "Giá không hợp lệ",
    dateInvalid: "Ngày mua không hợp lệ",
    dateFuture: "Ngày mua không được ở tương lai",
  },
  wear: {
    neverWorn: "chưa mặc",
    today: "hôm nay",
    overYear: "hơn 1 năm",
    days: (n: number) => `${n} ngày`,
    lastWorn: (label: string) => `Lần cuối ${label}`,
    noHistory: "Chưa có lịch sử",
    worn: "Đã ghi nhận mặc hôm nay",
    alreadyWorn: "Đã ghi nhận hôm nay rồi",
    adjusted: "Đã điều chỉnh số lần mặc",
    pickDay: "Chọn ngày",
    dayLabel: "Ngày đã mặc",
    confirmDay: "Ghi nhận",
    confirmingDay: "Đang ghi…",
    wornOn: (day: string) => `Đã ghi nhận mặc ngày ${day}`,
    alreadyWornOn: "Đã ghi nhận ngày này rồi",
    dayRequired: "Vui lòng chọn ngày hợp lệ",
    dayFuture: "Ngày mặc không được ở tương lai",
    dayRejected: "Chưa ghi được ngày này — tải lại trang rồi thử lại",
  },
  discard: {
    title: "Bỏ thay đổi?",
    body: "Các thay đổi chưa lưu sẽ bị mất.",
    cancel: "Tiếp tục sửa",
    confirm: "Bỏ thay đổi",
  },
} as const;

export const GRID_COPY = { loadMore: "Xem thêm" } as const;

/** Stats tiles: a figure only when there is data behind it, otherwise an invitation that leads to where it is entered. */
export const STATS_COPY = {
  total: "Tổng món đồ",
  locations: (n: number) => `${n} vị trí lưu trữ`,
  addLocation: "Thêm vị trí lưu trữ",
  value: "Tổng giá trị",
  valueHint: "Giá mua ban đầu",
  addPrice: "Thêm giá mua để xem tổng giá trị",
  mostWorn: "Mặc nhiều nhất",
  wears: (n: number) => `${n} lần mặc`,
  noWears: "Chưa có lần mặc nào",
  recordWear: "Ghi lại bộ mặc hôm nay",
} as const;

export function lastWornLabel(lastWorn: string, days: number): string {
  if (lastWorn === "") return EDITOR_COPY.wear.neverWorn;
  if (days > 365) return EDITOR_COPY.wear.overYear;
  if (days === 0) return EDITOR_COPY.wear.today;
  return EDITOR_COPY.wear.days(days);
}
