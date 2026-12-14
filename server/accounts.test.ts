// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMIN_ACCOUNT_FIELDS,
  ADMIN_GRANT_FIELDS,
  decodeCursor,
  encodeCursor,
  normalizeEmail,
  toAdminAccount,
  toAdminGrant,
  welcomeState,
} from "./accounts.js";

const U = "11111111-1111-4111-8111-111111111111";

describe("normalizeEmail", () => {
  it("trims; null for non-string, empty, too short/long, control chars; keeps unicode", () => {
    expect(normalizeEmail("  me@example.com ")).toBe("me@example.com");
    expect(normalizeEmail(undefined)).toBeNull();
    expect(normalizeEmail(5)).toBeNull();
    expect(normalizeEmail("")).toBeNull();
    expect(normalizeEmail("  ")).toBeNull();
    expect(normalizeEmail("ab")).toBeNull();
    expect(normalizeEmail("a".repeat(321))).toBeNull();
    expect(normalizeEmail("a".repeat(320))).toHaveLength(320);
    expect(normalizeEmail("a\nb@example.com")).toBeNull();
    expect(normalizeEmail("a\u0000b@example.com")).toBeNull();
    expect(normalizeEmail("nguyễn.văn@example.com")).toBe("nguyễn.văn@example.com");
  });
});

describe("cursor", () => {
  it("round-trips, including a null lastActiveOn", () => {
    expect(decodeCursor(encodeCursor("2026-12-14", U))).toEqual({
      lastActiveOn: "2026-12-14",
      userId: U,
    });
    expect(decodeCursor(encodeCursor(null, U))).toEqual({ lastActiveOn: null, userId: U });
  });

  it("rejects bad base64, missing '|', bad date, bad uuid, extra parts", () => {
    const b = (t: string) => Buffer.from(t).toString("base64url");
    for (const bad of [
      "",
      "***",
      `${encodeCursor("2026-12-14", U)}=`,
      b(`2026-12-14${U}`),
      b(`2026-02-30|${U}`),
      b("2026-12-14|nope"),
      b(`2026-12-14|${U}|x`),
      b("2026-12-14|AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"),
    ]) {
      expect(decodeCursor(bad)).toBeNull();
    }
    expect(decodeCursor(undefined)).toBeNull();
  });
});

describe("toAdminAccount", () => {
  const stats = {
    itemCount: 1,
    photoCount: 2,
    renderCount: 3,
    renderBytes: 4,
    credits: { monthly: 5, lasting: 6, total: 11 },
    welcome: "approved" as const,
  };

  it("keys deep-equal ADMIN_ACCOUNT_FIELDS (top level and credits); extra columns are dropped; aiNoticeAccepted null", () => {
    const row = {
      user_id: U,
      email: null,
      first_seen_on: "2026-12-01",
      last_active_on: null,
      name: "áo",
      drive_file_id: "d1",
      item_id: "i1",
      extra: { more: 1 },
    };
    const out = toAdminAccount(row, { ...stats, name: "x", driveFileId: "y" } as never, 500);
    expect(Object.keys(out)).toEqual([...ADMIN_ACCOUNT_FIELDS.top]);
    expect(Object.keys(out.credits)).toEqual([...ADMIN_ACCOUNT_FIELDS.credits]);
    expect(out.aiNoticeAccepted).toBeNull();
    expect(out.photoCap).toBe(500);
  });

  it("welcome state: no row -> none, approved_at null -> pending, set -> approved", () => {
    expect(welcomeState(undefined)).toBe("none");
    expect(welcomeState({ approved_at: null })).toBe("pending");
    expect(welcomeState({ approved_at: "2026-12-01T00:00:00Z" })).toBe("approved");
  });
});

describe("toAdminGrant", () => {
  it("keys deep-equal ADMIN_GRANT_FIELDS; extra columns (id, user_id) dropped; Date -> ISO", () => {
    const out = toAdminGrant({
      id: "g1",
      user_id: U,
      bucket: "monthly",
      amount: 60,
      period: "2026-12",
      approved_at: new Date("2026-12-01T00:00:00Z"),
      created_at: new Date("2026-12-01T00:00:00Z"),
    } as never);
    expect(Object.keys(out)).toEqual([...ADMIN_GRANT_FIELDS]);
    expect(out).toEqual({
      bucket: "monthly",
      amount: 60,
      period: "2026-12",
      approvedAt: "2026-12-01T00:00:00.000Z",
      createdAt: "2026-12-01T00:00:00.000Z",
    });
  });

  it("pending welcome grant: approvedAt null, period null", () => {
    const out = toAdminGrant({
      bucket: "welcome",
      amount: 300,
      period: null,
      approved_at: null,
      created_at: new Date("2026-12-02T00:00:00Z"),
    });
    expect(out.approvedAt).toBeNull();
    expect(out.period).toBeNull();
  });
});

describe("module boundary", () => {
  it("only server/accounts.js imports withAccountTouch / withAccountAdmin (non-test js)", () => {
    const server = import.meta.dirname;
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => {
        if (n === "node_modules") return [];
        const p = path.join(dir, n);
        return statSync(p).isDirectory() ? walk(p) : [p];
      });
    const users = walk(server)
      .filter((f) => f.endsWith(".js") && !/\.test\./.test(f))
      .filter((f) => /withAccount(Touch|Admin)/.test(readFileSync(f, "utf8")))
      .map((f) => path.relative(server, f))
      .sort();
    expect(users).toEqual(["accounts.js", "db.js"]);
  });
});
