import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

import { AiAdminError, type AdminMe, type AdminRole, type AiAdminClient } from "@/data/aiAdmin";
import { useAdminRole } from "./useAdminRole";

afterEach(cleanup);

const client = (me: () => Promise<AdminMe>) => ({ me }) as unknown as AiAdminClient;
const me = (role: AdminRole): AdminMe => ({ id: "u", email: null, role });
const NONE = { canAdmin: false, isOwner: false, ready: false };
const SETTLED_NONE = { canAdmin: false, isOwner: false, ready: true };

describe("useAdminRole", () => {
  it("is false/false while pending and owner -> both true", async () => {
    let resolve!: (m: AdminMe) => void;
    const c = client(() => new Promise((r) => (resolve = r)));
    const { result } = renderHook(() => useAdminRole(c));
    expect(result.current).toEqual(NONE);
    await act(async () => resolve(me("owner")));
    expect(result.current).toEqual({ canAdmin: true, isOwner: true, ready: true });
  });
  it("admin -> canAdmin only", async () => {
    const fn = vi.fn(async () => me("admin"));
    const { result } = renderHook(() => useAdminRole(client(fn)));
    await waitFor(() => expect(result.current.canAdmin).toBe(true));
    expect(result.current.isOwner).toBe(false);
  });
  it("user -> false/false", async () => {
    const fn = vi.fn(async () => me("user"));
    const { result } = renderHook(() => useAdminRole(client(fn)));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current).toEqual(SETTLED_NONE);
  });
  it("stays false when me() rejects", async () => {
    const fn = vi.fn(async () => {
      throw new AiAdminError(0, "network");
    });
    const { result } = renderHook(() => useAdminRole(client(fn)));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current).toEqual(SETTLED_NONE);
  });
  it("ready is false until me() settles", async () => {
    let resolve!: (m: AdminMe) => void;
    const c = client(() => new Promise((r) => (resolve = r)));
    const { result } = renderHook(() => useAdminRole(c));
    expect(result.current.ready).toBe(false);
    await act(async () => resolve(me("user")));
    expect(result.current.ready).toBe(true);
  });
  it("me() rejection: ready true, canAdmin false", async () => {
    const c = client(async () => {
      throw new AiAdminError(0, "network");
    });
    const { result } = renderHook(() => useAdminRole(c));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.canAdmin).toBe(false);
  });
  it("ignores an answer that arrives after unmount", async () => {
    let resolve!: (m: AdminMe) => void;
    const c = client(() => new Promise((r) => (resolve = r)));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result, unmount } = renderHook(() => useAdminRole(c));
    unmount();
    await act(async () => resolve(me("owner")));
    expect(result.current).toEqual(NONE);
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });
});
