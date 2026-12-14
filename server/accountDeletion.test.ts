// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  confirmationMatches,
  confirmIdentifier,
  createAccountDeletion,
  DRIVE_MAX_FAILED_RUNS,
  GRACE_HOURS,
  isOwnFile,
  LEASE_MINUTES,
  protectedReason,
  purgeCounts,
  startAccountDeletionTimer,
  toDeletionStatus,
} from "./accountDeletion.js";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "abcdefab-abcd-4abc-8abc-abcdefabcdef";

describe("pure helpers", () => {
  it("constants", () => {
    expect([GRACE_HOURS, LEASE_MINUTES, DRIVE_MAX_FAILED_RUNS]).toEqual([168, 15, 5]);
  });

  it("confirmIdentifier: email when set, userId when email null", () => {
    expect(confirmIdentifier("a@b.co", A)).toBe("a@b.co");
    expect(confirmIdentifier(null, A)).toBe(A);
  });

  it("confirmationMatches: case and surrounding spaces ignored; NFD equals NFC; empty, null, number, whitespace -> false; userId exact when email is null", () => {
    const nfc = "nguyễn@example.com";
    const nfd = nfc.normalize("NFD");
    expect(nfd).not.toBe(nfc);
    expect(confirmationMatches(`  ${nfd.toUpperCase()} `, nfc, A)).toBe(true);
    expect(confirmationMatches(" Me@Example.com ", "me@example.com", A)).toBe(true);
    for (const bad of ["", "   ", null, undefined, 5, {}]) {
      expect(confirmationMatches(bad, "me@example.com", A)).toBe(false);
      expect(confirmationMatches(bad, null, A)).toBe(false);
    }
    expect(confirmationMatches("other@example.com", "me@example.com", A)).toBe(false);
    expect(confirmationMatches(C, null, C)).toBe(true);
    expect(confirmationMatches(C.toUpperCase(), null, C)).toBe(false);
    expect(confirmationMatches("me@example.com", null, A)).toBe(false);
  });

  it("protectedReason: owner beats self beats admin; ownerSub null -> no owner protection; origin self with actor != target throws", () => {
    const base = {
      userId: A,
      actorUserId: A,
      origin: "admin" as const,
      ownerSub: A,
      adminRole: true,
    };
    expect(protectedReason(base)).toBe("owner");
    expect(protectedReason({ ...base, ownerSub: null })).toBe("self");
    expect(protectedReason({ ...base, ownerSub: null, actorUserId: B })).toBe("admin");
    expect(protectedReason({ ...base, ownerSub: null, actorUserId: B, adminRole: false })).toBe(
      null,
    );
    expect(protectedReason({ ...base, ownerSub: B, origin: "self", adminRole: false })).toBe(null);
    expect(() => protectedReason({ ...base, origin: "self", actorUserId: B })).toThrow();
  });

  it("toDeletionStatus: ISO strings, null finishedAt/counts, drops id, requested_by, cancelled_by and lease fields", () => {
    const out = toDeletionStatus({
      id: "7",
      user_id: A,
      state: "scheduled",
      requested_by: B,
      cancelled_by: null,
      scheduled_at: new Date("2026-12-14T20:00:00Z"),
      purge_after: "2026-12-21T20:00:00Z",
      finished_at: null,
      counts: null,
      attempts: 2,
      lease_expires_at: new Date(),
      drive_failures: 1,
    });
    expect(out).toEqual({
      state: "scheduled",
      scheduledAt: "2026-12-14T20:00:00.000Z",
      purgeAfter: "2026-12-21T20:00:00.000Z",
      finishedAt: null,
      counts: null,
    });
  });

  it("isOwnFile: only app tudo / tudo-render with the user's tag", () => {
    expect(isOwnFile({ appProperties: { app: "tudo", userId: A } }, A)).toBe(true);
    expect(isOwnFile({ appProperties: { app: "tudo-render", userId: A } }, A)).toBe(true);
    expect(isOwnFile({ appProperties: { app: "tudo-folder", userId: A } }, A)).toBe(false);
    expect(isOwnFile({ appProperties: { app: "tudo", userId: B } }, A)).toBe(false);
    expect(isOwnFile({ appProperties: { app: "tudo" } }, A)).toBe(false);
    expect(isOwnFile({}, A)).toBe(false);
  });

  it("purgeCounts: fixed integer key set under 1024 bytes", () => {
    const c = purgeCounts({
      items: 3,
      photos: -1,
      wearLogs: 1.5,
      extra: 9,
      accounts: "1" as never,
    });
    expect(Object.keys(c)).toHaveLength(12);
    expect(Object.values(c).every((v) => Number.isInteger(v) && v >= 0)).toBe(true);
    expect(c.items).toBe(3);
    expect(c.photos + c.wearLogs + c.accounts).toBe(0);
    expect("extra" in c).toBe(false);
    expect(Buffer.byteLength(JSON.stringify(c))).toBeLessThan(1024);
  });
});

describe("engine validation (before any connection)", () => {
  it("non-uuid or uppercase ids, a bad actor, a bad origin and a bad limit throw before pool.connect", async () => {
    const connect = vi.fn(async () => {
      throw new Error("no");
    });
    const e = createAccountDeletion({ pool: { connect }, drive: null, accountStore: null });
    for (const bad of ["nope", C.toUpperCase(), ""]) {
      await expect(e.status(bad)).rejects.toThrow();
      await expect(e.isWriteBlocked(bad)).rejects.toThrow();
      await expect(e.cancel(bad, { actorUserId: A })).rejects.toThrow();
      await expect(
        e.schedule(bad, { actorUserId: A, origin: "admin", confirm: "x" }),
      ).rejects.toThrow();
    }
    await expect(e.cancel(A, { actorUserId: "x" })).rejects.toThrow();
    await expect(
      e.schedule(A, { actorUserId: B, origin: "nope" as never, confirm: "x" }),
    ).rejects.toThrow();
    for (const limit of [0, 21, 1.5, NaN]) await expect(e.runDue({ limit })).rejects.toThrow();
    expect(connect).not.toHaveBeenCalled();
  });
});

describe("timer", () => {
  function fakeTimers() {
    const pending: { fn: () => void; ms: number; unref: ReturnType<typeof vi.fn> }[] = [];
    return {
      pending,
      setTimeout: ((fn: () => void, ms: number) => {
        const t = { fn, ms, unref: vi.fn() };
        pending.push(t);
        return t;
      }) as never,
      clearTimeout: ((t: (typeof pending)[number]) => {
        const i = pending.indexOf(t);
        if (i >= 0) pending.splice(i, 1);
      }) as never,
    };
  }
  const fire = (t: ReturnType<typeof fakeTimers>) => t.pending.shift()?.fn();
  const flush = () => new Promise((r) => setImmediate(r));

  it("first run after firstDelayMs, then every intervalMs; timers are unref'd; a throw logs a code only and the timer continues", async () => {
    const t = fakeTimers();
    const logs: Record<string, unknown>[] = [];
    const runDue = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("secret"), { code: "57P01" }))
      .mockResolvedValue({ done: 1, deferred: 0, failed: 0 });
    const stop = startAccountDeletionTimer({
      engine: { runDue },
      log: (e) => logs.push(e),
      setTimeout: t.setTimeout,
      clearTimeout: t.clearTimeout,
    });
    expect(logs).toEqual([{ event: "account_deletion_runner", code: "started" }]);
    expect(t.pending.map((p) => p.ms)).toEqual([60_000]);
    expect(t.pending[0].unref).toHaveBeenCalled();
    fire(t);
    await flush();
    expect(logs.at(-1)).toEqual({ event: "account_deletion_runner", code: "57P01" });
    expect(t.pending.map((p) => p.ms)).toEqual([600_000]);
    fire(t);
    await flush();
    expect(runDue).toHaveBeenCalledTimes(2);
    expect(logs.at(-1)).toMatchObject({ code: "ran", done: 1 });
    expect(JSON.stringify(logs)).not.toContain("secret");
    await stop();
    expect(t.pending).toEqual([]);
  });

  it("a tick while a run is in progress is skipped; stop() clears the timer and awaits the run", async () => {
    const t = fakeTimers();
    let release!: () => void;
    const runDue = vi.fn(
      () =>
        new Promise<{ done: number; deferred: number; failed: number }>((r) => {
          release = () => r({ done: 0, deferred: 0, failed: 0 });
        }),
    );
    const stop = startAccountDeletionTimer({
      engine: { runDue },
      log: () => {},
      setTimeout: t.setTimeout,
      clearTimeout: t.clearTimeout,
    });
    fire(t);
    await flush();
    expect(runDue).toHaveBeenCalledTimes(1);
    let stopped = false;
    const p = stop().then(() => {
      stopped = true;
    });
    await flush();
    expect(stopped).toBe(false);
    release();
    await p;
    expect(stopped).toBe(true);
    expect(t.pending).toEqual([]);
    expect(runDue).toHaveBeenCalledTimes(1);
  });
});

describe("boundary guard", () => {
  const server = path.dirname(new URL(import.meta.url).pathname);
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)],
    );
  const files = walk(server).filter(
    (f) => /\.js$/.test(f) && !/\.test\.js$/.test(f) && !f.includes(`${path.sep}test${path.sep}`),
  );
  const mentioning = (re: RegExp) =>
    files
      .filter((f) => re.test(readFileSync(f, "utf8")))
      .map((f) => path.basename(f))
      .sort();

  it("only accountDeletion.js (besides db.js) mentions withAccountDeletion / withAccountPurge", () => {
    expect(mentioning(/withAccountDeletion|withAccountPurge/)).toEqual([
      "accountDeletion.js",
      "db.js",
    ]);
  });

  it("only accountDeletion.js queries account_deletions (the CLI and db.js only name the module and policy)", () => {
    expect(mentioning(/(from|into|update|join)\s+account_deletions/)).toEqual([
      "accountDeletion.js",
    ]);
  });
});
