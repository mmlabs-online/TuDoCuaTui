import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { OUTFITS_COPY, TRYON_COPY } from "@/features/outfits/copy";
import { AI_CLIENT_ERROR_CODES, AI_ERROR_STATUS } from "@/shared/ai/errors";

describe("OUTFITS_COPY", () => {
  it("outfit copy", () => {
    expect(OUTFITS_COPY.season("Đông")).toBe("Mùa Đông");
    expect(OUTFITS_COPY.outfitLabel(1)).toBe("Bộ 1");
    expect(OUTFITS_COPY.reasons.season("Hạ")).toBe("Hợp mùa Hạ");
    expect(OUTFITS_COPY.openItem("Áo dài lụa")).toBe("Mở Áo dài lụa");
  });

  it("reasons has no neverWorn / stale", () => {
    expect(Object.keys(OUTFITS_COPY.reasons).sort()).toEqual(
      ["cold", "color", "hot", "rain", "season", "seasonFit"].sort(),
    );
  });

  it("colour copy", () => {
    expect(OUTFITS_COPY.reasons.color).toBe("Có màu bạn chọn");
    expect(OUTFITS_COPY.colors).toEqual({
      label: "Màu chủ đạo",
      any: "Tự do",
      hint: "Chọn tối đa 3 màu",
      full: "Đã chọn 3/3 màu, bỏ bớt để chọn màu khác",
      noMatch: "Chưa có bộ nào có màu bạn chọn, đây là gợi ý gần nhất.",
    });
    expect(OUTFITS_COPY.ai.stale).toContain("màu");
  });

  it("weather summary", () => {
    expect(OUTFITS_COPY.weather.summary("Hà Nội", 18.4, 23.6, 70)).toBe(
      "Hà Nội · 18–24°C · Mưa 70%",
    );
    expect(OUTFITS_COPY.weather.summary("Hà Nội", 18.4, 23.6, null)).toBe("Hà Nội · 18–24°C");
    expect(OUTFITS_COPY.reasons.cold).toBe("Trời lạnh");
    expect(OUTFITS_COPY.reasons.hot).toBe("Trời nóng");
    expect(OUTFITS_COPY.reasons.rain).toBe("Có thể mưa");
  });
});

describe("OUTFITS_COPY.heading", () => {
  it("heading", () => {
    expect(OUTFITS_COPY.heading("Đông", { cold: false, hot: true })).toBe("Trời nóng");
    expect(OUTFITS_COPY.heading("Hạ", { cold: true, hot: false })).toBe("Trời lạnh");
    expect(OUTFITS_COPY.heading("Thu", { cold: false, hot: false })).toBe("Mùa Thu");
    expect(OUTFITS_COPY.reasons.seasonFit).toBe("Hợp mùa");
  });

  it("fallbackNote", () => {
    expect(OUTFITS_COPY.fallbackNote("Đông", { cold: false, hot: true })).toBe(
      "Tủ đồ chưa có đồ cho trời nóng — gợi ý có thể chưa phù hợp.",
    );
    expect(OUTFITS_COPY.fallbackNote("Hạ", { cold: true, hot: false })).toBe(
      "Tủ đồ chưa có đồ cho trời lạnh — gợi ý có thể chưa phù hợp.",
    );
    expect(OUTFITS_COPY.fallbackNote("Đông", { cold: false, hot: false })).toBe(
      "Tủ đồ chưa có đồ cho mùa Đông — gợi ý có thể chưa phù hợp.",
    );
  });
});

describe("OUTFITS_COPY.ai", () => {
  it("ai.note covers every AI error code", () => {
    for (const code of [...Object.keys(AI_ERROR_STATUS), ...AI_CLIENT_ERROR_CODES]) {
      expect(OUTFITS_COPY.ai.note(code).length).toBeGreaterThan(0);
    }
  });

  it("ai copy texts", () => {
    const ai = OUTFITS_COPY.ai;
    expect(ai.toggle).toBe("Gợi ý bằng AI");
    expect(ai.chip).toBe("AI");
    expect(ai.loading).toBe("Đang nhờ AI gợi ý…");
    expect(ai.note("rate_limited")).toBe("Hôm nay đã dùng hết lượt AI, đang dùng gợi ý thường.");
    expect(ai.note("provider_rate_limited")).toBe(
      "Nhà cung cấp AI đang giới hạn lượt gọi, thử lại sau ít phút.",
    );
    expect(ai.note("ai_busy")).toBe("AI đang bận, thử lại sau vài giây.");
    expect(ai.note("credits_exhausted")).toBe("Bạn đã hết credit AI, đang dùng gợi ý thường.");
    expect(ai.note("welcome_pending")).toContain("đang chờ duyệt");
    expect(ai.note("ai_cap_reached")).toContain("tạm tắt");
    expect(ai.note("invalid_key")).toBe("AI không khả dụng, đang dùng gợi ý thường.");
    expect(ai.note("request_timeout")).toBe("Chưa gọi được AI, thử lại sau.");
    expect(ai.note("network")).toBe("Chưa gọi được AI, thử lại sau.");
    expect(ai.note("provider_bad_response")).toBe("AI chưa đưa ra được bộ đồ hợp lệ.");
    expect(ai.note("internal")).toBe("AI không khả dụng, đang dùng gợi ý thường.");
  });
});

describe("TRYON_COPY", () => {
  it("notice body equals D59 (7) in work/decisions.md", () => {
    const text = readFileSync("work/decisions.md", "utf8");
    const m = /render flow: "(.+?)" A sentence on OpenAI/.exec(text);
    expect(m?.[1]).toBe(TRYON_COPY.notice.body);
  });

  it("notice names OpenAI and 13 tín dụng, with no training or retention sentence", () => {
    expect(TRYON_COPY.notice.body).toContain("OpenAI");
    expect(TRYON_COPY.notice.body).toContain("13 tín dụng");
    expect(TRYON_COPY.notice.body).not.toMatch(/huấn luyện|lưu giữ/);
  });

  it("cost labels and the not-shown line", () => {
    expect(TRYON_COPY.withCost(13)).toBe("Vẽ lên nhân vật · 13 credit");
    expect(TRYON_COPY.open).toBe("Vẽ lên nhân vật");
    expect(OUTFITS_COPY.details.open).toBe("Xem chi tiết");
    expect(TRYON_COPY.notice.accept(13)).toBe("Đồng ý và vẽ · 13 credit");
    expect(TRYON_COPY.redraw.label(13)).toBe("Vẽ lại · 13 credit");
    expect(TRYON_COPY.cached).toBe("Ảnh đã vẽ trước đó · 0 credit");
    expect(TRYON_COPY.notShown(["Vòng cổ", "Túi"])).toBe("Không hiển thị: Vòng cổ, Túi.");
  });
});
