import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AiAdminError, type AdminDeletionPreview, type AiAdminClient } from "@/data/aiAdmin";
import { bytesLabel } from "./accounts";
import { ADMIN_COPY as COPY, adminErrorMessage } from "./copy";
import { DeleteAccountPanel } from "./DeleteAccountPanel";

afterEach(cleanup);

const D = COPY.deletion;
const UID = "11111111-1111-4111-8111-111111111111";
const PURGE = "2026-12-21T20:00:00.000Z";
const PURGE_LABEL = "22/12/2026 03:00";
const preview = (o: Partial<AdminDeletionPreview> = {}): AdminDeletionPreview => ({
  counts: { items: 3, photos: 4, renders: 2, renderBytes: 3 * 1024 * 1024 },
  protected: null,
  confirmIdentifier: "Me@Example.com",
  deletion: null,
  ...o,
});
const job = (state: "scheduled" | "purging" | "done" | "cancelled" = "scheduled") => ({
  state,
  scheduledAt: "2026-12-14T20:00:00.000Z",
  purgeAfter: PURGE,
  finishedAt: null,
});
const fake = (o: Partial<AiAdminClient> = {}) =>
  ({
    getDeletion: vi.fn(async () => preview()),
    scheduleDeletion: vi.fn(async () => ({ purgeAfter: PURGE, replay: false })),
    cancelDeletion: vi.fn(async () => ({ status: "cancelled" as const })),
    ...o,
  }) as unknown as AiAdminClient & {
    getDeletion: ReturnType<typeof vi.fn>;
    scheduleDeletion: ReturnType<typeof vi.fn>;
    cancelDeletion: ReturnType<typeof vi.fn>;
  };
const fail = (status: number, code: AiAdminError["code"], field?: string, reason?: string) =>
  vi.fn(async () => {
    throw new AiAdminError(status, code, undefined, field, reason);
  });
const mount = async (client: AiAdminClient, onChanged = vi.fn()) => {
  render(<DeleteAccountPanel client={client} userId={UID} onChanged={onChanged} />);
  await waitFor(() =>
    expect(
      (client as unknown as { getDeletion: ReturnType<typeof vi.fn> }).getDeletion,
    ).toHaveBeenCalled(),
  );
  return onChanged;
};
const openBtn = () => screen.queryByRole("button", { name: D.open });
const dlg = () => document.querySelector<HTMLElement>(".confirm-content");
const input = () => within(dlg()!).getByLabelText(D.dialog.inputLabel) as HTMLInputElement;
const submit = () =>
  within(dlg()!).getByRole("button", { name: D.dialog.confirm }) as HTMLButtonElement;
const openDialog = async () => {
  fireEvent.click(await screen.findByRole("button", { name: D.open }));
  await waitFor(() => expect(dlg()).not.toBeNull());
};

describe("DeleteAccountPanel", () => {
  it("no button for protected owner, self and admin; each shows its reason line", async () => {
    for (const reason of ["owner", "self", "admin"] as const) {
      cleanup();
      await mount(fake({ getDeletion: vi.fn(async () => preview({ protected: reason })) }));
      expect(await screen.findByText(D.protected[reason])).toBeTruthy();
      expect(openBtn()).toBeNull();
    }
  });

  it("no button while loading, and on a load error (retry shown, button still absent)", async () => {
    let resolve!: (v: AdminDeletionPreview) => void;
    const slow = fake({
      getDeletion: vi.fn(() => new Promise<AdminDeletionPreview>((r) => (resolve = r))),
    });
    await mount(slow);
    expect(openBtn()).toBeNull();
    resolve(preview());
    expect(await screen.findByRole("button", { name: D.open })).toBeTruthy();
    cleanup();
    const bad = fake({ getDeletion: fail(503, "internal") });
    await mount(bad);
    expect(await screen.findByRole("button", { name: COPY.retry })).toBeTruthy();
    expect(openBtn()).toBeNull();
    bad.getDeletion.mockResolvedValue(preview());
    fireEvent.click(screen.getByRole("button", { name: COPY.retry }));
    expect(await screen.findByRole("button", { name: D.open })).toBeTruthy();
  });

  it("dialog shows counts, render bytes, the irreversible, grace and Identity lines and the identifier in <code>", async () => {
    await mount(fake());
    await openDialog();
    const text = dlg()!.textContent!;
    expect(text).toContain(D.dialog.counts(3, 4, 2, bytesLabel(3 * 1024 * 1024)));
    expect(text).toContain("3 MB");
    expect(text).toContain(D.dialog.irreversible);
    expect(text).toContain(D.dialog.identityUntouched);
    expect(text).toContain(D.dialog.grace);
    expect(dlg()!.querySelector("code")!.textContent).toBe("Me@Example.com");
  });

  it("confirm is disabled until the typed text matches; Enter submits only then; called with the typed string", async () => {
    const client = fake();
    await mount(client);
    await openDialog();
    expect(document.activeElement).toBe(input());
    expect(submit().disabled).toBe(true);
    fireEvent.change(input(), { target: { value: "me@example.co" } });
    fireEvent.submit(input().closest("form")!);
    expect(client.scheduleDeletion).not.toHaveBeenCalled();
    fireEvent.change(input(), { target: { value: " ME@example.com " } });
    expect(submit().disabled).toBe(false);
    fireEvent.submit(input().closest("form")!);
    await waitFor(() => expect(client.scheduleDeletion).toHaveBeenCalledTimes(1));
    expect(client.scheduleDeletion).toHaveBeenCalledWith(UID, " ME@example.com ");
  });

  it("the input is empty again when the dialog is reopened", async () => {
    await mount(fake());
    await openDialog();
    fireEvent.change(input(), { target: { value: "abc" } });
    fireEvent.click(within(dlg()!).getByRole("button", { name: D.dialog.cancel }));
    await waitFor(() => expect(dlg()).toBeNull());
    await openDialog();
    expect(input().value).toBe("");
  });

  it("confirm_mismatch shows an alert inside the dialog and keeps it open", async () => {
    const client = fake({ scheduleDeletion: fail(400, "confirm_mismatch") });
    await mount(client);
    await openDialog();
    fireEvent.change(input(), { target: { value: "me@example.com" } });
    fireEvent.click(submit());
    const alert = await within(dlg()!).findByRole("alert");
    expect(alert.textContent).toBe(adminErrorMessage("confirm_mismatch"));
    expect(dlg()).not.toBeNull();
  });

  it("account_protected closes the dialog, reloads, shows the reason line and no button", async () => {
    const client = fake({ scheduleDeletion: fail(403, "account_protected", undefined, "admin") });
    await mount(client);
    await openDialog();
    client.getDeletion.mockResolvedValue(preview({ protected: "admin" }));
    fireEvent.change(input(), { target: { value: "me@example.com" } });
    fireEvent.click(submit());
    expect(await screen.findByText(D.protected.admin)).toBeTruthy();
    expect(dlg()).toBeNull();
    expect(openBtn()).toBeNull();
  });

  it("a double click calls scheduleDeletion once; success shows the UTC+7 purge time and fires onChanged", async () => {
    const client = fake();
    const onChanged = await mount(client);
    await openDialog();
    fireEvent.change(input(), { target: { value: "me@example.com" } });
    client.getDeletion.mockResolvedValue(preview({ deletion: job() }));
    fireEvent.click(submit());
    fireEvent.click(submit());
    expect(await screen.findByText(D.scheduled(PURGE_LABEL))).toBeTruthy();
    expect(client.scheduleDeletion).toHaveBeenCalledTimes(1);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(dlg()).toBeNull();
    expect(openBtn()).toBeNull();
  });

  it("a replay response is treated as success", async () => {
    const client = fake({
      scheduleDeletion: vi.fn(async () => ({ purgeAfter: PURGE, replay: true })),
    });
    await mount(client);
    await openDialog();
    client.getDeletion.mockResolvedValue(preview({ deletion: job() }));
    fireEvent.change(input(), { target: { value: "me@example.com" } });
    fireEvent.click(submit());
    expect(await screen.findByText(D.scheduled(PURGE_LABEL))).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("scheduled: Huỷ xoá opens a confirm; cancel is called once, the banner clears and onChanged fires", async () => {
    const client = fake({ getDeletion: vi.fn(async () => preview({ deletion: job() })) });
    const onChanged = await mount(client);
    expect(await screen.findByText(D.scheduled(PURGE_LABEL))).toBeTruthy();
    client.getDeletion.mockResolvedValue(preview());
    fireEvent.click(screen.getByRole("button", { name: D.cancel.open }));
    expect(client.cancelDeletion).not.toHaveBeenCalled();
    fireEvent.click(within(dlg()!).getByRole("button", { name: D.cancel.confirm }));
    expect(await screen.findByRole("button", { name: D.open })).toBeTruthy();
    expect(client.cancelDeletion).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(D.scheduled(PURGE_LABEL))).toBeNull();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("protected admin with a scheduled job: banner, reason line and a working cancel; self has no cancel", async () => {
    const client = fake({
      getDeletion: vi.fn(async () => preview({ protected: "admin", deletion: job() })),
    });
    const onChanged = await mount(client);
    expect(await screen.findByText(D.scheduled(PURGE_LABEL))).toBeTruthy();
    expect(screen.getByText(D.protected.admin)).toBeTruthy();
    expect(openBtn()).toBeNull();
    client.getDeletion.mockResolvedValue(preview({ protected: "admin" }));
    fireEvent.click(screen.getByRole("button", { name: D.cancel.open }));
    fireEvent.click(within(dlg()!).getByRole("button", { name: D.cancel.confirm }));
    await waitFor(() => expect(client.cancelDeletion).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText(D.scheduled(PURGE_LABEL))).toBeNull());
    expect(onChanged).toHaveBeenCalledTimes(1);
    cleanup();
    await mount(
      fake({ getDeletion: vi.fn(async () => preview({ protected: "self", deletion: job() })) }),
    );
    expect(await screen.findByText(D.scheduled(PURGE_LABEL))).toBeTruthy();
    expect(screen.queryByRole("button", { name: D.cancel.open })).toBeNull();
  });

  it("not_scheduled also clears the banner", async () => {
    const client = fake({
      getDeletion: vi.fn(async () => preview({ deletion: job() })),
      cancelDeletion: vi.fn(async () => ({ status: "not_scheduled" as const })),
    });
    await mount(client);
    await screen.findByText(D.scheduled(PURGE_LABEL));
    client.getDeletion.mockResolvedValue(preview({ deletion: job("cancelled") }));
    fireEvent.click(screen.getByRole("button", { name: D.cancel.open }));
    fireEvent.click(within(dlg()!).getByRole("button", { name: D.cancel.confirm }));
    expect(await screen.findByRole("button", { name: D.open })).toBeTruthy();
  });

  it("deletion_too_late shows the error and the purging banner; the purging state has no buttons", async () => {
    const client = fake({
      getDeletion: vi.fn(async () => preview({ deletion: job() })),
      cancelDeletion: fail(409, "deletion_too_late"),
    });
    await mount(client);
    await screen.findByText(D.scheduled(PURGE_LABEL));
    client.getDeletion.mockResolvedValue(preview({ deletion: job("purging") }));
    fireEvent.click(screen.getByRole("button", { name: D.cancel.open }));
    fireEvent.click(within(dlg()!).getByRole("button", { name: D.cancel.confirm }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      adminErrorMessage("deletion_too_late"),
    );
    expect(await screen.findByText(D.purging)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
