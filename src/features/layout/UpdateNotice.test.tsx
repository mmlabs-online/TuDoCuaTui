import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UpdateNotice } from "./UpdateNotice";

afterEach(cleanup);

describe("UpdateNotice", () => {
  it("shows the copy and two buttons that call their handlers", () => {
    const onReload = vi.fn();
    const onLater = vi.fn();
    render(<UpdateNotice onReload={onReload} onLater={onLater} />);
    expect(screen.getByText("Có bản mới")).toBeTruthy();
    expect(screen.getByText("Tải lại để cập nhật. Nội dung chưa lưu sẽ mất.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tải lại" }));
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onLater).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Để sau" }));
    expect(onLater).toHaveBeenCalledTimes(1);
  });
});
