// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { OWNER_A, OWNER_B } from "../test/auth.js";
import {
  ADMIN_AUDIT_ACTIONS,
  AUDITED_ADMIN_ROUTES,
  AUDIT_EXEMPT_ADMIN_ROUTES,
  recordAudit,
} from "./adminAudit.js";

const serverDir = path.resolve(import.meta.dirname, "..");

function fakeClient() {
  const calls: { sql: string; params: unknown[] | undefined }[] = [];
  return {
    calls,
    client: {
      query: async (sql: string, params?: unknown[]) => {
        calls.push({ sql, params });
        return { rows: [], rowCount: 1 };
      },
    },
  };
}

const ok = { actorUserId: OWNER_A, action: ADMIN_AUDIT_ACTIONS.AI_KEY_REPLACED };

describe("recordAudit", () => {
  it("rejects bad actor, unknown action, bad target, non-flat or oversize values and secret-looking keys before any query", async () => {
    const big = { note: "x".repeat(2100) };
    const bad: Record<string, unknown>[] = [
      { ...ok, actorUserId: "nope" },
      { ...ok, actorUserId: ` ${OWNER_A}` },
      { ...ok, action: "ai_key.hacked" },
      { ...ok, targetUserId: "nope" },
      { ...ok, newValue: [1] },
      { ...ok, newValue: "str" },
      { ...ok, newValue: { nested: { a: 1 } } },
      { ...ok, newValue: { list: [1] } },
      { ...ok, oldValue: big },
      { ...ok, newValue: { apiKey: "x" } },
      { ...ok, newValue: { key: "x" } },
      { ...ok, newValue: { keyHint: "x" } },
      { ...ok, newValue: { hint: "x" } },
      { ...ok, newValue: { ciphertext: "x" } },
      { ...ok, newValue: { Token: "x" } },
    ];
    for (const entry of bad) {
      const { client, calls } = fakeClient();
      await expect(recordAudit(client, entry as any), JSON.stringify(entry)).rejects.toThrow();
      expect(calls).toEqual([]);
    }
  });

  it("issues one insert on the given client, parameters only, no returning", async () => {
    const { client, calls } = fakeClient();
    await recordAudit(client, {
      ...ok,
      targetUserId: OWNER_B,
      oldValue: null,
      newValue: { provider: "claude" },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toMatch(/^\s*insert into admin_audit/);
    expect(calls[0].sql).not.toMatch(/returning/i);
    expect(calls[0].params).toEqual([
      OWNER_A,
      "ai_key.replaced",
      OWNER_B,
      null,
      '{"provider":"claude"}',
    ]);
  });
});

describe("admin route coverage", () => {
  it("every non-GET /api/admin route in api.js is audited or explicitly exempt; every audited value is a known action", () => {
    const src = readFileSync(path.join(serverDir, "api.js"), "utf8");
    const found: string[] = [];
    for (const m of src.matchAll(/route:\s*"(\/api\/admin[^"]*)",\s*allow:\s*"([^"]*)"/g)) {
      for (const method of m[2].split(", ")) {
        if (method !== "GET") found.push(`${method} ${m[1]}`);
      }
    }
    expect(found.length).toBeGreaterThanOrEqual(7);
    const known = new Set([...Object.keys(AUDITED_ADMIN_ROUTES), ...AUDIT_EXEMPT_ADMIN_ROUTES]);
    expect(found.filter((r) => !known.has(r))).toEqual([]);
    expect([...known].filter((r) => !found.includes(r))).toEqual([]);
    const actions = Object.values(ADMIN_AUDIT_ACTIONS);
    for (const a of Object.values(AUDITED_ADMIN_ROUTES)) expect(actions).toContain(a);
  });
});

describe("append-only source rule", () => {
  it("only adminAudit.js (and db.js) query admin_audit or mention withAdminAudit; no non-test source updates, deletes or truncates it", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(js|ts)$/.test(e.name) && !/\.test\.ts$/.test(e.name)) files.push(p);
      }
    };
    walk(serverDir);
    const mentioning: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      expect(text, f).not.toMatch(/(update|delete\s+from|truncate)\s+admin_audit/i);
      if (/(from|into|join)\s+admin_audit|withAdminAudit/i.test(text))
        mentioning.push(path.relative(serverDir, f));
    }
    expect(mentioning.sort()).toEqual(["ai/adminAudit.js", "db.js"]);
  });
});
