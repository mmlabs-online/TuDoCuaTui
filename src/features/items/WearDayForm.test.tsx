import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { EDITOR_COPY } from "./copy";
import { WearDayForm } from "./WearDayForm";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-04T17:30:00Z")); // 00:30 on 5 March in Vietnam
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const renderForm = (onSubmit = vi.fn(async (_d: string) => true)) => {
  render(<WearDayForm id="f" onSubmit={onSubmit} onClose={vi.fn()} />);
  const input = screen.getByLabelText(EDITOR_COPY.wear.dayLabel) as HTMLInputElement;
  const submit = () =>
    act(async () => {
      fireEvent.click(screen.getByRole("button"));
    });
  return { input, onSubmit, submit };
};

describe("WearDayForm", () => {
  test("prefills yesterday, max is today in Vietnam, input has focus", () => {
    const { input } = renderForm();
    expect(input.value).toBe("2026-03-04");
    expect(input.max).toBe("2026-03-05");
    expect(document.activeElement).toBe(input);
  });

  test("an empty or future day shows an error and does not submit", async () => {
    const { input, onSubmit, submit } = renderForm();
    fireEvent.change(input, { target: { value: "" } });
    await submit();
    expect(screen.getByRole("alert").textContent).toBe(EDITOR_COPY.wear.dayRequired);
    fireEvent.change(input, { target: { value: "2026-03-06" } });
    await submit();
    expect(screen.getByRole("alert").textContent).toBe(EDITOR_COPY.wear.dayFuture);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  test("changing the date alone does not submit", () => {
    const { input, onSubmit } = renderForm();
    fireEvent.change(input, { target: { value: "2026-03-01" } });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  test("two quick submits make one call; it can submit again after a failure", async () => {
    let finish!: (ok: boolean) => void;
    const onSubmit = vi.fn((_d: string) => new Promise<boolean>((r) => (finish = r)));
    const { submit } = renderForm(onSubmit);
    await submit();
    await submit();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith("2026-03-04");
    expect(screen.getByRole("button").textContent).toBe(EDITOR_COPY.wear.confirmingDay);
    await act(async () => finish(false));
    await submit();
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });
});
