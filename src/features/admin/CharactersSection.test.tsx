import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import {
  AiAdminError,
  type AdminCharacter,
  type AdminCharacterResult,
  type AiAdminClient,
} from "@/data/aiAdmin";
import { CharactersSection } from "./CharactersSection";
import { ADMIN_COPY as COPY, adminErrorMessage } from "./copy";

afterEach(cleanup);

const LIST: AdminCharacter[] = [
  { id: "nu", version: 3, ready: true, updatedAt: "2026-12-10T10:00:00Z" },
  { id: "nam", version: null, ready: false, updatedAt: null },
];
const RESULT: AdminCharacterResult = {
  id: "nam",
  version: 1,
  ready: true,
  updatedAt: "2026-12-13T03:00:00Z",
};
const C = COPY.characters;
const fake = (o: Partial<AiAdminClient> = {}) =>
  ({
    listCharacters: vi.fn(async () => LIST.map((c) => ({ ...c }))),
    generateCharacter: vi.fn(async () => RESULT),
    ...o,
  }) as unknown as AiAdminClient;
const row = (id: string) => document.querySelector<HTMLElement>(`[data-character-id="${id}"]`)!;
async function open(client: AiAdminClient) {
  render(<CharactersSection client={client} />);
  await waitFor(() => expect(screen.queryByText(COPY.loading)).toBeNull());
}
const dialog = () => document.querySelector<HTMLElement>(".confirm-content");

describe("CharactersSection", () => {
  it("lists both characters with state, version and date", async () => {
    await open(fake());
    expect(row("nu").textContent).toContain("Nhân vật nữ");
    expect(row("nu").textContent).toContain(C.ready);
    expect(row("nu").textContent).toContain("v3");
    expect(row("nu").textContent).toContain("10/12/2026");
    expect(row("nam").textContent).toContain(C.missing);
    expect(row("nam").textContent).not.toMatch(/v\d/);
    expect(row("nam").textContent).toContain(C.noDate);
  });

  it("button reads Tạo for a missing reference and Tạo lại for an existing one", async () => {
    await open(fake());
    expect(within(row("nu")).getByRole("button").textContent).toBe(C.regenerate);
    expect(within(row("nam")).getByRole("button").textContent).toBe(C.generate);
  });

  it("confirm shows the cost and the old-renders note; cancel sends nothing; confirm sends one call", async () => {
    const client = fake();
    await open(client);
    fireEvent.click(within(row("nam")).getByRole("button"));
    expect(dialog()!.textContent).toContain("$0.05");
    expect(dialog()!.textContent).toContain(C.confirm.note);
    expect(client.generateCharacter).not.toHaveBeenCalled();
    fireEvent.click(within(dialog()!).getByRole("button", { name: C.confirm.cancel }));
    expect(dialog()).toBeNull();
    expect(client.generateCharacter).not.toHaveBeenCalled();
    fireEvent.click(within(row("nam")).getByRole("button"));
    fireEvent.click(within(dialog()!).getByRole("button", { name: C.confirm.confirm }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(C.done("Nhân vật nam")),
    );
    expect(client.generateCharacter).toHaveBeenCalledTimes(1);
    expect(client.generateCharacter).toHaveBeenCalledWith("nam");
  });

  it("while generating both buttons are disabled; on success the row updates and the list reloads", async () => {
    let finish!: (r: AdminCharacterResult) => void;
    const after = LIST.map((c) => (c.id === "nam" ? { ...c, ...RESULT } : { ...c }));
    const client = fake({
      generateCharacter: vi.fn(() => new Promise<AdminCharacterResult>((r) => (finish = r))),
      listCharacters: vi
        .fn()
        .mockResolvedValueOnce(LIST.map((c) => ({ ...c })))
        .mockResolvedValue(after),
    });
    await open(client);
    fireEvent.click(within(row("nam")).getByRole("button"));
    fireEvent.click(within(dialog()!).getByRole("button", { name: C.confirm.confirm }));
    await waitFor(() => expect(within(row("nam")).getByRole("button").textContent).toBe(C.working));
    for (const id of ["nu", "nam"])
      expect((within(row(id)).getByRole("button") as HTMLButtonElement).disabled).toBe(true);
    finish(RESULT);
    await waitFor(() => expect(row("nam").textContent).toContain(C.ready));
    expect(row("nam").textContent).toContain("v1");
    expect(row("nam").textContent).toContain("13/12/2026");
    await waitFor(() => expect(client.listCharacters).toHaveBeenCalledTimes(2));
  });

  it("a failed generate shows the mapped message and keeps the old row", async () => {
    const client = fake({
      generateCharacter: vi.fn(async () => {
        throw new AiAdminError(409, "conflict");
      }),
    });
    await open(client);
    fireEvent.click(within(row("nam")).getByRole("button"));
    fireEvent.click(within(dialog()!).getByRole("button", { name: C.confirm.confirm }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(adminErrorMessage("conflict")),
    );
    expect(row("nam").textContent).toContain(C.missing);
    expect((within(row("nam")).getByRole("button") as HTMLButtonElement).disabled).toBe(false);
  });

  it("a failed load shows retry", async () => {
    const listCharacters = vi
      .fn()
      .mockRejectedValueOnce(new AiAdminError(500, "internal"))
      .mockResolvedValue(LIST);
    await open(fake({ listCharacters }));
    fireEvent.click(screen.getByRole("button", { name: COPY.retry }));
    await waitFor(() => expect(row("nu")).toBeTruthy());
  });

  it("renders no file input or upload control", async () => {
    await open(fake());
    expect(document.querySelector("input")).toBeNull();
    expect(screen.queryByText(/upload|tải lên/i)).toBeNull();
  });
});
