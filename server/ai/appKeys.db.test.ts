// @vitest-environment node
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPool, withUser } from "../db.js";
import { runMigrations } from "../migrator.js";
import { OWNER_A } from "../test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "../test/pg.js";
import { createAppKeyStore } from "./appKeys.js";
import { importKek, openAppKey } from "./crypto.js";
import { GEMINI_BASE } from "./gemini.js";
import { SHARED_TEXT } from "./shared.js";

const b64 = (n: number) => randomBytes(n).toString("base64");
const migrationsDir = path.resolve(__dirname, "../../db/migrations");

describe.skipIf(!dbAvailable)("ai_app_keys (real Postgres)", () => {
  let db: TestDb;
  let pool: any;
  let admin: any;
  let kek: any;

  beforeAll(async () => {
    db = await createTestDb({ owner: true });
    await runMigrations({ connectionString: db.url, dir: migrationsDir });
    pool = createPool(db.url);
    admin = createPool(db.adminUrl);
    kek = await importKek(b64(32));
  });

  afterAll(async () => {
    await pool?.end();
    await admin?.end();
    await db?.drop();
  });

  beforeEach(async () => {
    // Truncate ai_app_keys between tests
    await admin.query("truncate ai_app_keys");
  });

  it("CRUD: put, list, update on conflict, and delete", async () => {
    const store = createAppKeyStore(pool, kek);

    // Initial list is empty
    expect(await store.list()).toEqual([]);

    // Put Claude key
    const claudeKey = "sk-ant-test-claude-key-0123456789";
    const putRes = await store.put("claude", claudeKey, OWNER_A);
    expect(putRes).toEqual({ ok: true, keyHint: "••••6789" });

    // Verify row in DB via raw query
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('tudo.maintenance', 'app-keys', true)");
      const res = await c.query("select provider, key_ciphertext, key_hint from ai_app_keys");
      expect(res.rows).toHaveLength(1);
      expect(res.rows[0].provider).toBe("claude");
      expect(res.rows[0].key_hint).toBe("6789");
      expect(res.rows[0].key_ciphertext).toMatch(/^app-v1:/);
      expect(res.rows[0].key_ciphertext).not.toContain(claudeKey);
      expect(await openAppKey(kek, "claude", res.rows[0].key_ciphertext)).toBe(claudeKey);
      await c.query("commit");
    } finally {
      c.release();
    }

    // List returns the entry
    const list = await store.list();
    expect(list).toHaveLength(1);
    expect(list[0].provider).toBe("claude");
    expect(list[0].keyHint).toBe("••••6789");
    expect(list[0].updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    // Put Gemini key
    const geminiKey = "AIzaSy-test-gemini-key-0123456789";
    await store.put("gemini", geminiKey, OWNER_A);
    const list2 = await store.list();
    expect(list2).toHaveLength(2);
    expect(list2.map((k) => k.provider)).toEqual(["claude", "gemini"]);

    // Update Claude key on conflict
    const updatedClaudeKey = "sk-ant-test-new-claude-key-abcdefgh";
    const updateRes = await store.put("claude", updatedClaudeKey, OWNER_A);
    expect(updateRes).toEqual({ ok: true, keyHint: "••••efgh" });

    const list3 = await store.list();
    expect(list3).toHaveLength(2);
    const claudeEntry = list3.find((k) => k.provider === "claude")!;
    expect(claudeEntry.keyHint).toBe("••••efgh");

    // Delete Claude key
    expect(await store.delete("claude", OWNER_A)).toEqual({ ok: true });
    const list4 = await store.list();
    expect(list4).toHaveLength(1);
    expect(list4[0].provider).toBe("gemini");

    // Delete again is idempotent
    expect(await store.delete("claude", OWNER_A)).toEqual({ ok: true });
  });

  it("test: decrypts key and invokes provider checker", async () => {
    let calledUrl = "";
    const mockFetch = vi.fn(async (url: string) => {
      calledUrl = url;
      return new Response("{}", { status: 200 });
    });

    const store = createAppKeyStore(pool, kek, {
      fetch: mockFetch as unknown as typeof globalThis.fetch,
    });

    // Test non-configured -> 404
    expect(await store.test("openai")).toEqual({
      ok: false,
      status: 404,
      code: "not_configured",
    });

    // Put OpenAI key and test -> 200
    await store.put("openai", "sk-proj-test-openai-key-12345678", OWNER_A);
    expect(await store.test("openai")).toEqual({ ok: true });
    expect(calledUrl).toBe("https://api.openai.com/v1/models");

    // Test with 401 provider error -> 422 invalid_key
    const mockFailFetch = vi.fn(async () => new Response("{}", { status: 401 }));
    const storeFail = createAppKeyStore(pool, kek, {
      fetch: mockFailFetch as unknown as typeof globalThis.fetch,
    });
    expect(await storeFail.test("openai")).toEqual({
      ok: false,
      status: 422,
      code: "invalid_key",
    });
  });

  it("test(gemini) checks the shared default model", async () => {
    const mockFetch = vi.fn(async () => new Response("{}", { status: 200 }));
    const store = createAppKeyStore(pool, kek, {
      fetch: mockFetch as unknown as typeof globalThis.fetch,
    });
    await store.put("gemini", "AIzaSy-test-gemini-key-0123456789", OWNER_A);
    expect(await store.test("gemini")).toEqual({ ok: true });
    const [url, init] = mockFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(GEMINI_BASE + encodeURIComponent(SHARED_TEXT.model));
    expect(init.method).toBe("GET");
    expect(url).not.toContain("2.5");
  });

  it("open returns the stored key; wrong KEK -> key_unreadable; missing -> not_configured", async () => {
    const store = createAppKeyStore(pool, kek);
    expect(await store.open("gemini")).toEqual({ ok: false, status: 409, code: "not_configured" });
    const key = "AIza-test-gemini-key-0123456789";
    await store.put("gemini", key, OWNER_A);
    expect(await store.open("gemini")).toEqual({ ok: true, key });
    const other = createAppKeyStore(pool, await importKek(b64(32)));
    expect(await other.open("gemini")).toEqual({ ok: false, status: 409, code: "key_unreadable" });
    // A key sealed for another provider does not open as this one.
    await admin.query("update ai_app_keys set provider = 'openai' where provider = 'gemini'");
    expect(await store.open("openai")).toEqual({ ok: false, status: 409, code: "key_unreadable" });
  });

  it("RLS isolation: withUser cannot read or insert into ai_app_keys", async () => {
    const store = createAppKeyStore(pool, kek);
    await store.put("claude", "sk-ant-secret-key-1234567890", OWNER_A);

    // Read inside withUser returns 0 rows
    await withUser(pool, OWNER_A, async (client) => {
      const res = await client.query("select * from ai_app_keys");
      expect(res.rows).toHaveLength(0);
    });

    // Insert inside withUser fails with 42501
    await expect(
      withUser(pool, OWNER_A, async (client) => {
        await client.query(
          "insert into ai_app_keys (provider, key_ciphertext, key_hint) values ('gemini', 'cipher', 'hint')",
        );
      }),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("has: false before put, true after put, false after delete; never decrypts (works with a wrong kek)", async () => {
    const store = createAppKeyStore(pool, kek);
    const wrongKek = await importKek(b64(32));
    const other = createAppKeyStore(pool, wrongKek);
    expect(await store.has("gemini")).toBe(false);
    await store.put("gemini", "AIza-test-gemini-key-0123456789", OWNER_A);
    expect(await store.has("gemini")).toBe(true);
    expect(await other.has("gemini")).toBe(true);
    expect(await store.has("claude")).toBe(false);
    await store.delete("gemini", OWNER_A);
    expect(await store.has("gemini")).toBe(false);
  });
});
