import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { AiAvailability } from "@/features/items/aiFill";
import { AiStateNote } from "./AiStateNote";
import { CREDITS_COPY } from "./copy";

afterEach(cleanup);

const ready: AiAvailability = { kind: "ready", total: 7, cost: 1, provider: "gemini" };

describe("AiStateNote", () => {
  it("ready shows balance and provider", () => {
    render(<AiStateNote availability={ready} />);
    const el = screen.getByRole("status");
    expect(el.textContent).toContain("Còn 7 credit");
    expect(el.textContent).toContain("Gemini");
  });
  it("no_photo also shows balance and provider", () => {
    render(<AiStateNote availability={{ ...ready, kind: "no_photo" }} />);
    expect(screen.getByRole("status").textContent).toContain("Còn 7 credit");
  });
  it("three blocked states render three different messages in alerts", () => {
    const seen = new Set<string>();
    for (const kind of ["cap_off", "welcome_pending", "out_of_credit"] as const) {
      const { unmount } = render(<AiStateNote availability={{ kind }} />);
      const text = screen.getByRole("alert").textContent!;
      expect(text.length).toBeGreaterThan(0);
      seen.add(text);
      unmount();
    }
    expect(seen.size).toBe(3);
    expect(seen.has(CREDITS_COPY.states.capOff)).toBe(true);
  });
  it("misconfigured is an alert without a retry", () => {
    render(<AiStateNote availability={{ kind: "misconfigured" }} onRetry={vi.fn()} />);
    expect(screen.getByRole("alert").textContent).toContain("chưa được cấu hình");
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("load_error offers a retry that calls onRetry", () => {
    const onRetry = vi.fn();
    render(<AiStateNote availability={{ kind: "load_error" }} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
  it("loading renders nothing", () => {
    const { container } = render(<AiStateNote availability={{ kind: "loading" }} />);
    expect(container.innerHTML).toBe("");
  });
  it("uses a custom disclosure when given", () => {
    render(<AiStateNote availability={ready} disclosure={(p) => `X ${p}`} />);
    expect(screen.getByRole("status").textContent).toContain("X Gemini");
  });
});
