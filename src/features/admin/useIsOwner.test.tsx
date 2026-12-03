import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

import { AiAdminError, type AdminMe, type AiAdminClient } from "@/data/aiAdmin";
import { useIsOwner } from "./useIsOwner";

afterEach(cleanup);

const client = (me: () => Promise<AdminMe>) => ({ me }) as unknown as AiAdminClient;
const me = (role: "owner" | "user"): AdminMe => ({ id: "u", email: null, role });

describe("useIsOwner", () => {
  it("is false while pending and true for the owner", async () => {
    let resolve!: (m: AdminMe) => void;
    const c = client(() => new Promise((r) => (resolve = r)));
    const { result } = renderHook(() => useIsOwner(c));
    expect(result.current).toBe(false);
    await act(async () => resolve(me("owner")));
    expect(result.current).toBe(true);
  });
  it("is false for a user", async () => {
    const fn = vi.fn(async () => me("user"));
    const { result } = renderHook(() => useIsOwner(client(fn)));
    await waitFor(() => expect(fn).toHaveBeenCalled());
    expect(result.current).toBe(false);
  });
  it("is false when me() rejects", async () => {
    const fn = vi.fn(async () => {
      throw new AiAdminError(0, "network");
    });
    const { result } = renderHook(() => useIsOwner(client(fn)));
    await waitFor(() => expect(fn).toHaveBeenCalled());
    expect(result.current).toBe(false);
  });
  it("ignores an answer that arrives after unmount", async () => {
    let resolve!: (m: AdminMe) => void;
    const c = client(() => new Promise((r) => (resolve = r)));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result, unmount } = renderHook(() => useIsOwner(c));
    unmount();
    await act(async () => resolve(me("owner")));
    expect(result.current).toBe(false);
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });
});
