// @vitest-environment node
// POST /api/ai/render (F-711.4) against real Postgres through createApp: the real credit ledger, spend meter and
// shared-key store, a stub Drive and a counting fake fetch (the real OpenAI API is never called).
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createPool } from "../db.js";
import { DriveError } from "../drive.js";
import { runMigrations } from "../migrator.js";
import { headerAuth, OWNER_A, OWNER_B } from "../test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "../test/pg.js";
import { createAppKeyStore } from "./appKeys.js";
import { createCreditLedger } from "./credits.js";
import { importKek } from "./crypto.js";
import { buildRenderPrompt, GARMENT_MAX_BYTES } from "./openai.js";

const realDir = path.resolve(import.meta.dirname, "../../db/migrations");
const URL_ = "/api/ai/render";
const OPENAI_KEY = "sk-test-render-key-0123456789";
const CHAR_FILE = "characterFile000001";

const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const u24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
function webp(w: number, h: number, total = 64): Uint8Array {
  const head = [
    ..."RIFF".split("").map((c) => c.charCodeAt(0)),
    ...le32(total - 8),
    ..."WEBPVP8X".split("").map((c) => c.charCodeAt(0)),
    ...le32(10),
    0,
    0,
    0,
    0,
    ...u24(w - 1),
    ...u24(h - 1),
  ];
  const out = new Uint8Array(Math.max(total, head.length));
  out.set(head);
  return out;
}
const jpeg = (size = 200) => {
  const b = new Uint8Array(size);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return b;
};
const GOOD = Buffer.from(webp(1024, 1536)).toString("base64");
const USAGE = {
  input_tokens: 5000,
  output_tokens: 1500,
  input_tokens_details: { image_tokens: 4200 },
};

function stubDrive() {
  const files = new Map<string, Uint8Array>();
  const st = { reads: [] as string[], deleted: [] as string[], created: 0, createFails: false };
  const drive = {
    rootFolderId: "rootFolder0000001",
    listFiles: async () => ({
      files: [{ id: "userFolder00000001", createdTime: 1 }],
      nextPageToken: undefined,
    }),
    createFolder: async () => ({ id: "userFolder00000001" }),
    getMedia: async (id: string) => {
      st.reads.push(id);
      const b = files.get(id);
      if (!b) throw new DriveError("drive_not_found");
      return { body: new Response(b).body!, contentType: null, contentLength: b.length };
    },
    createFile: async ({ bytes }: { bytes: Uint8Array }) => {
      if (st.createFails) throw new DriveError("drive_unavailable");
      const id = `renderFile${String(++st.created).padStart(8, "0")}`;
      files.set(id, bytes);
      return { id };
    },
    deleteFile: async (id: string) => {
      st.deleted.push(id);
      files.delete(id);
    },
  };
  return { drive, files, st };
}

describe.skipIf(!dbAvailable)(
  "POST /api/ai/render (real Postgres, stub Drive, fake provider)",
  () => {
    let db: TestDb;
    let pool: ReturnType<typeof createPool>;
    let admin: ReturnType<typeof createPool>;
    let kek: Awaited<ReturnType<typeof importKek>>;
    let seq = 0;
    const servers: http.Server[] = [];
    const extraPools: ReturnType<typeof createPool>[] = [];
    let sd: ReturnType<typeof stubDrive>;
    let logs: Record<string, unknown>[];
    let fetches: { url: string; form: FormData }[];
    let respond: () => Promise<Response> | Response;
    /** Handler promise of each request, by X-Request-Id: it settles after the route's cleanup, not at the response. */
    const ended = new Map<string, Promise<unknown>>();

    const okResponse = () =>
      new Response(JSON.stringify({ data: [{ b64_json: GOOD }], usage: USAGE }));
    const fetchFn = (async (url: string, init: RequestInit) => {
      fetches.push({ url, form: init.body as FormData });
      return respond();
    }) as unknown as typeof globalThis.fetch;
    const rows = async (sql: string, values: unknown[] = []) =>
      (await admin.query(sql, values)).rows as Record<string, any>[];
    const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const nextId = () => uid(10000 + ++seq);

    async function start(over: { appPool?: ReturnType<typeof createPool> } = {}) {
      const appPool = over.appPool ?? pool;
      const app = createApp({
        pool: appPool,
        ai: { kek, fetch: fetchFn },
        drive: sd.drive as never,
        distDir: "/nonexistent",
        auth: headerAuth(),
        log: (e) => logs.push(e),
      });
      const server = http.createServer((req, res) => {
        const handled = app(req, res);
        ended.set(String(res.getHeader("X-Request-Id")), handled); // the app sets the header synchronously
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      servers.push(server);
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    }

    /** Items of an outfit with primary photos (stored in the stub Drive as JPEG) unless `photo: false`. */
    async function seed(
      user: string,
      spec: (string | { cat: string; photo?: boolean; bytes?: Uint8Array })[],
    ) {
      const itemIds: string[] = [];
      const photoIds: string[] = [];
      const fileIds: string[] = [];
      for (const s of spec) {
        const { cat, photo = true, bytes = jpeg() } = typeof s === "string" ? { cat: s } : s;
        const item = nextId();
        itemIds.push(item);
        await admin.query(
          "insert into items (id, user_id, name, category) values ($1, $2, 'x', $3)",
          [item, user, cat],
        );
        if (!photo) continue;
        const photoId = nextId();
        const fileId = `photoFile${String(seq).padStart(10, "0")}`;
        sd.files.set(fileId, bytes);
        await admin.query(
          "insert into item_photos (id, user_id, item_id, drive_file_id, is_primary) values ($1, $2, $3, $4, true)",
          [photoId, user, item, fileId],
        );
        photoIds.push(photoId);
        fileIds.push(fileId);
      }
      return { itemIds, photoIds, fileIds };
    }

    const balance = async (user: string) => (await createCreditLedger(pool).balance(user)).total;
    const post = async (
      base: string,
      body: unknown,
      { key = randomUUID(), user = "a" }: { key?: string | null; user?: string } = {},
    ) => {
      const res = await fetch(base + URL_, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-test-user": user,
          ...(key ? { "Idempotency-Key": key } : {}),
        },
        body: typeof body === "string" ? body : JSON.stringify(body),
      });
      // Wait for this request only: some tests hold another one open on purpose.
      const handled = ended.get(res.headers.get("x-request-id") ?? "");
      if (!handled) throw new Error("post(): no handler recorded for this response");
      await handled;
      return res;
    };
    const tap = (base: string, itemIds: string[], extra: Record<string, unknown> = {}) => ({
      itemIds,
      characterId: "nu",
      ...extra,
    });
    /** `post()` already waits for the route's cleanup; this stays as an extra poll on the row count. */
    const tryonCount = async (n: number) => {
      for (let i = 0; i < 200; i++) {
        if ((await rows("select 1 from tryon_renders")).length === n) return n;
        await new Promise((r) => setTimeout(r, 10));
      }
      return (await rows("select 1 from tryon_renders")).length;
    };
    const code = async (res: Response) => ((await res.json()) as any).error.code as string;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const until = async (cond: () => boolean) => {
      for (let i = 0; i < 200 && !cond(); i++) await wait(10);
      expect(cond()).toBe(true);
    };
    /** A provider that answers only when `release()` is called. */
    function hold() {
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      respond = async () => {
        await gate;
        return okResponse();
      };
      return release;
    }

    beforeAll(async () => {
      db = await createTestDb({ owner: true });
      await runMigrations({ connectionString: db.url, dir: realDir });
      pool = createPool(db.url);
      admin = createPool(db.adminUrl);
      kek = await importKek(randomBytes(32).toString("base64"));
    });
    afterAll(async () => {
      await pool?.end();
      await Promise.all(extraPools.map((p) => p.end()));
      await admin?.end();
      await db?.drop();
    });
    beforeEach(async () => {
      await admin.query(
        "truncate tryon_renders, credit_ops, credit_grants, ai_spend_ops, items, character_refs, ai_app_keys cascade",
      );
      sd = stubDrive();
      logs = [];
      ended.clear();
      fetches = [];
      respond = okResponse;
      await admin.query(
        "update ai_config set price_outfit_render = 13, tryon_enabled = true, monthly_cap_micro_usd = 20000000",
      );
      await createAppKeyStore(pool, kek).put("openai", OPENAI_KEY, OWNER_A);
      sd.files.set(CHAR_FILE, webp(1024, 1536, 5000));
      await admin.query(
        `insert into character_refs (id, version, prompt_version, model, drive_file_id, mime_type, bytes)
       values ('nu', 1, 1, 'm', $1, 'image/webp', 5000)`,
        [CHAR_FILE],
      );
    });
    afterEach(async () => {
      await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))));
    });

    it("a miss draws once: 200 {renderId, cached:false, stale:false, notShown}, 13 credits, row ready, op result is only the id", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom", "shoes"]);
      const before = await balance(OWNER_A);
      const res = await post(base, tap(base, s.itemIds));
      expect(res.status).toBe(200);
      const body = (await res.json()) as any;
      expect(body).toEqual({
        renderId: expect.any(String),
        cached: false,
        stale: false,
        notShown: [],
      });
      expect(fetches).toHaveLength(1);
      expect(fetches[0].form.getAll("image[]")).toHaveLength(4);
      expect(fetches[0].form.get("prompt")).toBe(buildRenderPrompt(["top", "bottom", "shoes"]));
      expect(before - (await balance(OWNER_A))).toBe(13);
      const r = await rows("select * from tryon_renders");
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ id: body.renderId, state: "ready", character_ref_id: "nu-v1" });
      expect(r[0].photo_ids.sort()).toEqual([...s.photoIds].sort());
      expect(sd.files.has(r[0].drive_file_id)).toBe(true);
      expect(await rows("select state, result from credit_ops")).toEqual([
        { state: "committed", result: { renderId: body.renderId } },
      ]);
      expect(await rows("select state from ai_spend_ops")).toEqual([{ state: "charged" }]);
      expect(logs.find((l) => l.event === "ai_render")).toMatchObject({
        code: "ok",
        cache: "miss",
        garments: 3,
        notShown: 0,
        usage: { inputTokens: 5000, outputTokens: 1500, imageTokens: 4200 },
      });
    });

    it("second normal tap -> 200 {cached:true, stale:false}, same renderId, 0 fetches, balance unchanged, no new credit_ops or spend row", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress", "shoes"]);
      const first = (await (await post(base, tap(base, s.itemIds))).json()) as any;
      const bal = await balance(OWNER_A);
      const again = await post(base, tap(base, s.itemIds));
      expect(await again.json()).toEqual({
        renderId: first.renderId,
        cached: true,
        stale: false,
        notShown: [],
      });
      expect(fetches).toHaveLength(1);
      expect(await balance(OWNER_A)).toBe(bal);
      expect(await rows("select 1 from credit_ops")).toHaveLength(1);
      expect(await rows("select 1 from ai_spend_ops")).toHaveLength(1);
    });

    it("try-on off: POST 409 tryon_off, fetch never called, no credit_ops / ai_spend_ops / tryon_renders row", async () => {
      await admin.query("update ai_config set tryon_enabled = false");
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom", "shoes"]);
      const before = await balance(OWNER_A);
      for (const extra of [{}, { redraw: true }]) {
        const res = await post(base, tap(base, s.itemIds, extra));
        expect(res.status).toBe(409);
        expect(await code(res)).toBe("tryon_off");
      }
      expect(fetches).toHaveLength(0);
      expect(await balance(OWNER_A)).toBe(before);
      expect(await rows("select 1 from credit_ops")).toHaveLength(0);
      expect(await rows("select 1 from ai_spend_ops")).toHaveLength(0);
      expect(await rows("select 1 from tryon_renders")).toHaveLength(0);
      expect(logs.find((l) => l.event === "ai_render")).toMatchObject({ code: "tryon_off" });
    });

    it("try-on off: a ready render answers a normal tap (200 cached, 0 credits, balance unchanged); GET lookup returns renderId and cost 0", async () => {
      const s = await seed(OWNER_A, ["dress", "shoes"]);
      const first = (await (await post(await start(), tap("", s.itemIds))).json()) as any;
      expect(first.cached).toBe(false);
      await admin.query("update ai_config set tryon_enabled = false");
      const base = await start();
      const bal = await balance(OWNER_A);
      const again = await post(base, tap(base, s.itemIds));
      expect(again.status).toBe(200);
      expect(await again.json()).toEqual({
        renderId: first.renderId,
        cached: true,
        stale: false,
        notShown: [],
      });
      expect(await balance(OWNER_A)).toBe(bal);
      expect(fetches).toHaveLength(1);
      const look = await fetch(`${base}/api/ai/render?items=${s.itemIds.join(",")}&character=nu`, {
        headers: { "x-test-user": "a" },
      });
      expect(await look.json()).toMatchObject({ renderId: first.renderId, cost: 0 });
    });

    it("render price 0 + try-on on: a first tap draws (provider called once), a 0-credit op is committed", async () => {
      await admin.query("update ai_config set price_outfit_render = 0");
      const base = await start();
      const s = await seed(OWNER_A, ["dress", "shoes"]);
      const look = await fetch(`${base}/api/ai/render?items=${s.itemIds.join(",")}&character=nu`, {
        headers: { "x-test-user": "a" },
      });
      expect(await look.json()).toMatchObject({ renderId: null, cost: 0 });
      const bal = await balance(OWNER_A);
      const res = await post(base, tap(base, s.itemIds));
      expect(res.status).toBe(200);
      expect(((await res.json()) as any).cached).toBe(false);
      expect(fetches).toHaveLength(1);
      expect(await balance(OWNER_A)).toBe(bal);
      expect(await rows("select state, credits from credit_ops")).toEqual([
        { state: "committed", credits: 0 },
      ]);
    });

    it("after the character version bump -> hit with stale:true, 0 fetches (OQ-22)", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      const first = (await (await post(base, tap(base, s.itemIds))).json()) as any;
      await admin.query("update character_refs set version = 2 where id = 'nu'");
      const again = (await (await post(base, tap(base, s.itemIds))).json()) as any;
      expect(again).toMatchObject({ renderId: first.renderId, cached: true, stale: true });
      expect(fetches).toHaveLength(1);
    });

    it("a render drawn under an older style version -> hit with stale:true, 0 fetches", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      const first = (await (await post(base, tap(base, s.itemIds))).json()) as any;
      await admin.query("update tryon_renders set style_version = style_version - 1");
      const again = (await (await post(base, tap(base, s.itemIds))).json()) as any;
      expect(again).toMatchObject({ renderId: first.renderId, cached: true, stale: true });
      expect(fetches).toHaveLength(1);
    });

    it("normal tap replay after success -> same renderId (served as a hit), 1 fetch, debited once", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      const key = randomUUID();
      const a = (await (await post(base, tap(base, s.itemIds), { key })).json()) as any;
      const b = (await (await post(base, tap(base, s.itemIds), { key })).json()) as any;
      expect(b.renderId).toBe(a.renderId);
      expect(fetches).toHaveLength(1);
      expect(await rows("select 1 from credit_ops")).toHaveLength(1);
    });

    it("explicit redraw: 13 credits, 1 fetch, new renderId; the old row and file stay until the new one is ready, then both are deleted", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress", "shoes"]);
      const first = (await (await post(base, tap(base, s.itemIds))).json()) as any;
      const [old] = await rows("select * from tryon_renders where id = $1", [first.renderId]);
      const during: { rows: number; fileKept: boolean }[] = [];
      respond = async () => {
        during.push({
          rows: (await rows("select 1 from tryon_renders where id = $1", [first.renderId])).length,
          fileKept: sd.files.has(old.drive_file_id),
        });
        return okResponse();
      };
      const bal = await balance(OWNER_A);
      const res = await post(base, tap(base, s.itemIds, { redraw: true }));
      const body = (await res.json()) as any;
      expect(res.status).toBe(200);
      expect(body).toMatchObject({ cached: false, stale: false });
      expect(body.renderId).not.toBe(first.renderId);
      expect(during).toEqual([{ rows: 1, fileKept: true }]);
      expect(fetches).toHaveLength(2);
      expect(bal - (await balance(OWNER_A))).toBe(13);
      const left = await rows("select id from tryon_renders");
      expect(left).toEqual([{ id: body.renderId }]);
      expect(sd.files.has(old.drive_file_id)).toBe(false);
    });

    it("redraw replay: same Idempotency-Key twice -> same renderId, 1 OpenAI fetch, debited once, no pending row left", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      await post(base, tap(base, s.itemIds));
      fetches.length = 0;
      const key = randomUUID();
      const bal = await balance(OWNER_A);
      const a = (await (
        await post(base, tap(base, s.itemIds, { redraw: true }), { key })
      ).json()) as any;
      const b = (await (
        await post(base, tap(base, s.itemIds, { redraw: true }), { key })
      ).json()) as any;
      expect(b).toMatchObject({ renderId: a.renderId, cached: false });
      expect(fetches).toHaveLength(1);
      expect(bal - (await balance(OWNER_A))).toBe(13);
      expect(await tryonCount(1)).toBe(1);
      expect(await rows("select state from tryon_renders")).toEqual([{ state: "ready" }]);
    });

    it("replay of a refunded key -> same error code, 0 extra fetches", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      respond = () => new Response("{}", { status: 500 });
      const key = randomUUID();
      const a = await post(base, tap(base, s.itemIds), { key });
      expect([a.status, await code(a)]).toEqual([502, "provider_unavailable"]);
      const b = await post(base, tap(base, s.itemIds), { key });
      expect([b.status, await code(b)]).toEqual([502, "provider_unavailable"]);
      expect(fetches).toHaveLength(1);
    });

    it("two app instances on one DB, same user and items, different keys, fetch held open -> exactly 1 fetch; the other answers 503 ai_busy with Retry-After 5 and is not charged", async () => {
      const pool2 = createPool(db.url);
      extraPools.push(pool2);
      const [baseA, baseB] = [await start(), await start({ appPool: pool2 })];
      const s = await seed(OWNER_A, ["dress", "shoes"]);
      const release = hold();
      const bal = await balance(OWNER_A);
      const first = post(baseA, tap(baseA, s.itemIds));
      await until(() => fetches.length === 1);
      const second = await post(baseB, tap(baseB, s.itemIds));
      expect(second.status).toBe(503);
      expect(second.headers.get("retry-after")).toBe("5");
      expect(await code(second)).toBe("ai_busy");
      release();
      expect((await first).status).toBe(200);
      expect(fetches).toHaveLength(1);
      expect(bal - (await balance(OWNER_A))).toBe(13);
      expect(await rows("select 1 from credit_ops")).toHaveLength(1);
    });

    it("two concurrent redraws of the same render -> 1 fetch", async () => {
      const pool2 = createPool(db.url);
      extraPools.push(pool2);
      const [baseA, baseB] = [await start(), await start({ appPool: pool2 })];
      const s = await seed(OWNER_A, ["dress"]);
      await post(baseA, tap(baseA, s.itemIds));
      fetches.length = 0;
      const release = hold();
      const first = post(baseA, tap(baseA, s.itemIds, { redraw: true }));
      await until(() => fetches.length === 1);
      const second = await post(baseB, tap(baseB, s.itemIds, { redraw: true }));
      expect([second.status, await code(second)]).toEqual([503, "ai_busy"]);
      release();
      expect((await first).status).toBe(200);
      expect(fetches).toHaveLength(1);
      expect(await tryonCount(1)).toBe(1);
    });

    it("a second render while one is in flight for the user (same instance) -> 503 ai_busy; a cache hit for another outfit still answers 200", async () => {
      const base = await start();
      const hit = await seed(OWNER_A, ["dress"]);
      await post(base, tap(base, hit.itemIds));
      fetches.length = 0;
      const s1 = await seed(OWNER_A, ["dress"]);
      const s2 = await seed(OWNER_A, ["dress"]);
      const release = hold();
      const first = post(base, tap(base, s1.itemIds));
      await until(() => fetches.length === 1);
      const busy = await post(base, tap(base, s2.itemIds));
      expect([busy.status, await code(busy)]).toEqual([503, "ai_busy"]);
      const free = await post(base, tap(base, hit.itemIds));
      expect(free.status).toBe(200);
      expect(await free.json()).toMatchObject({ cached: true });
      release();
      expect((await first).status).toBe(200);
    });

    it("OpenAI 500 -> 502 provider_unavailable, balance restored, credit_ops refunded, spend settled as charged, no tryon_renders row", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      const bal = await balance(OWNER_A);
      respond = () => new Response("{}", { status: 500 });
      const res = await post(base, tap(base, s.itemIds));
      expect([res.status, await code(res)]).toEqual([502, "provider_unavailable"]);
      expect(await balance(OWNER_A)).toBe(bal);
      expect(await rows("select state, error_code from credit_ops")).toEqual([
        { state: "refunded", error_code: "provider_unavailable" },
      ]);
      expect(await rows("select state from ai_spend_ops")).toEqual([{ state: "charged" }]);
      expect(await rows("select 1 from tryon_renders")).toHaveLength(0);
    });

    it("Drive createFile throws after the provider call -> 502 provider_unavailable, refunded, spend charged, no row, log render_store_failed", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      sd.st.createFails = true;
      const bal = await balance(OWNER_A);
      const res = await post(base, tap(base, s.itemIds));
      expect([res.status, await code(res)]).toEqual([502, "provider_unavailable"]);
      expect(fetches).toHaveLength(1);
      expect(await balance(OWNER_A)).toBe(bal);
      expect(await rows("select state from ai_spend_ops")).toEqual([{ state: "charged" }]);
      expect(await rows("select 1 from tryon_renders")).toHaveLength(0);
      expect(logs).toContainEqual({
        event: "render_store_failed",
        id: expect.any(String),
        code: "drive_unavailable",
      });
    });

    it("garment over 2 MiB in Drive -> not_sent: refunded, spend released, 0 fetches", async () => {
      const base = await start();
      const s = await seed(OWNER_A, [{ cat: "dress", bytes: jpeg(GARMENT_MAX_BYTES + 1) }]);
      const bal = await balance(OWNER_A);
      const res = await post(base, tap(base, s.itemIds));
      expect([res.status, await code(res)]).toEqual([502, "provider_unavailable"]);
      expect(fetches).toHaveLength(0);
      expect(await balance(OWNER_A)).toBe(bal);
      expect(await rows("select state from ai_spend_ops")).toEqual([{ state: "released" }]);
      expect(await rows("select state, error_code from credit_ops")).toEqual([
        { state: "refunded", error_code: "not_sent" },
      ]);
      expect(await rows("select 1 from tryon_renders")).toHaveLength(0);
    });

    it("a stored garment that is not a JPEG -> not_sent, 0 fetches", async () => {
      const base = await start();
      const s = await seed(OWNER_A, [{ cat: "dress", bytes: new Uint8Array(100) }]);
      const res = await post(base, tap(base, s.itemIds));
      expect(res.status).toBe(502);
      expect(fetches).toHaveLength(0);
      expect(await rows("select state from ai_spend_ops")).toEqual([{ state: "released" }]);
    });

    it("all items without a primary photo -> 200 {renderId:null, notShown:[all]}, 0 fetches, no credit_ops / ai_spend_ops / tryon_renders row", async () => {
      const base = await start();
      const s = await seed(OWNER_A, [
        { cat: "top", photo: false },
        { cat: "bottom", photo: false },
      ]);
      const res = await post(base, tap(base, s.itemIds));
      expect(await res.json()).toEqual({
        renderId: null,
        cached: false,
        stale: false,
        notShown: s.itemIds,
      });
      expect(fetches).toHaveLength(0);
      for (const t of ["credit_ops", "ai_spend_ops", "tryon_renders"]) {
        expect(await rows(`select 1 from ${t}`), t).toHaveLength(0);
      }
    });

    it("top+bottom with photos, shoes without, accessory with photo -> 3 garments sent, notShown = [shoes]", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom", { cat: "shoes", photo: false }, "accessory"]);
      const res = await post(base, tap(base, s.itemIds));
      expect(await res.json()).toMatchObject({ cached: false, notShown: [s.itemIds[2]] });
      expect(fetches[0].form.getAll("image[]")).toHaveLength(4);
      const row = (await rows("select photo_ids from tryon_renders"))[0];
      expect(row.photo_ids.sort()).toEqual([...s.photoIds].sort());
    });

    it("accessory without photo -> notShown = [accessory]", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom", { cat: "accessory", photo: false }]);
      const res = await post(base, tap(base, s.itemIds));
      expect(await res.json()).toMatchObject({ cached: false, notShown: [s.itemIds[2]] });
      expect(fetches[0].form.getAll("image[]")).toHaveLength(3);
    });

    it("T-040: top+bottom+shoes+accessory -> 5 image[] (reference + 4), notShown [], prompt = buildRenderPrompt([top,bottom,shoes,accessory])", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom", "shoes", "accessory"]);
      const res = await post(base, tap(base, s.itemIds));
      expect(await res.json()).toMatchObject({ cached: false, notShown: [] });
      expect(fetches[0].form.getAll("image[]")).toHaveLength(5);
      expect(fetches[0].form.get("prompt")).toBe(
        buildRenderPrompt(["top", "bottom", "shoes", "accessory"]),
      );
    });

    it("T-040: 5-garment outfit -> 6 image[], notShown [], row ready with 5 photo_ids, 13 credits", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom", "outer", "shoes", "accessory"]);
      const before = await balance(OWNER_A);
      const res = await post(base, tap(base, s.itemIds));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ cached: false, notShown: [] });
      expect(fetches[0].form.getAll("image[]")).toHaveLength(6);
      expect(before - (await balance(OWNER_A))).toBe(13);
      const r = await rows("select state, photo_ids from tryon_renders");
      expect(r).toHaveLength(1);
      expect(r[0].state).toBe("ready");
      expect(r[0].photo_ids.sort()).toEqual([...s.photoIds].sort());
      expect(r[0].photo_ids).toHaveLength(5);
    });

    it("5 item ids that do not form a valid outfit -> 400, 0 fetches; a missing id -> 404; a bad body -> 400", async () => {
      const base = await start();
      const five = await seed(OWNER_A, ["top", "top", "top", "top", "top"]);
      const bad = await post(base, tap(base, five.itemIds));
      expect([bad.status, await code(bad)]).toEqual([400, "bad_request"]);
      const s = await seed(OWNER_A, ["dress"]);
      const missing = await post(base, tap(base, [...s.itemIds, nextId()]));
      expect([missing.status, await code(missing)]).toEqual([404, "not_found"]);
      for (const b of [
        { ...tap(base, s.itemIds), photoIds: [uid(1)] },
        { ...tap(base, s.itemIds), characterId: "robot" },
        { itemIds: [], characterId: "nu" },
        "{not json",
      ]) {
        expect((await post(base, b)).status).toBe(400);
      }
      expect((await post(base, tap(base, s.itemIds), { key: null })).status).toBe(400);
      expect(
        (await post(base, { itemIds: s.itemIds, characterId: "nu", pad: "x".repeat(2000) })).status,
      ).toBe(413);
      expect(fetches).toHaveLength(0);
      expect(await rows("select 1 from credit_ops")).toHaveLength(0);
    });

    it("completeRender returns null (lease lost) -> the new Drive file is deleted, refunded, spend charged", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      respond = async () => {
        await admin.query("delete from tryon_renders");
        return okResponse();
      };
      const bal = await balance(OWNER_A);
      const res = await post(base, tap(base, s.itemIds));
      expect([res.status, await code(res)]).toEqual([502, "provider_unavailable"]);
      expect(sd.st.deleted).toEqual(["renderFile00000001"]);
      expect(sd.files.has("renderFile00000001")).toBe(false);
      expect(await balance(OWNER_A)).toBe(bal);
      expect(await rows("select state from ai_spend_ops")).toEqual([{ state: "charged" }]);
    });

    it("photo deleted through the API during the provider call -> pending row removed by the cascade, 502 provider_unavailable, new Drive file deleted, credits refunded", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      respond = async () => {
        const del = await fetch(`${base}/api/items/${s.itemIds[0]}/photo?photo=${s.photoIds[0]}`, {
          method: "DELETE",
          headers: { "x-test-user": "a" },
        });
        expect(del.status).toBe(204);
        expect(await rows("select 1 from tryon_renders")).toHaveLength(0);
        return okResponse();
      };
      const bal = await balance(OWNER_A);
      const res = await post(base, tap(base, s.itemIds));
      expect([res.status, await code(res)]).toEqual([502, "provider_unavailable"]);
      expect(sd.st.deleted).toContain("renderFile00000001");
      expect(sd.files.has("renderFile00000001")).toBe(false);
      expect(await balance(OWNER_A)).toBe(bal);
      expect(await tryonCount(0)).toBe(0);
    });

    it("photo row removed outside the app during the provider call (pending row left) -> completeRender fence returns null, 502, file deleted, refunded, no pending row left", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      respond = async () => {
        await admin.query("delete from item_photos where id = $1", [s.photoIds[0]]);
        expect(await rows("select state from tryon_renders")).toEqual([{ state: "pending" }]);
        return okResponse();
      };
      const bal = await balance(OWNER_A);
      const res = await post(base, tap(base, s.itemIds));
      expect([res.status, await code(res)]).toEqual([502, "provider_unavailable"]);
      expect(sd.st.deleted).toContain("renderFile00000001");
      expect(await balance(OWNER_A)).toBe(bal);
      expect(await tryonCount(0)).toBe(0);
    });

    it("B sends A's item ids -> 404 not_found, 0 fetches, 0 Drive reads, no rows", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      const res = await post(base, tap(base, s.itemIds), { user: "b" });
      expect([res.status, await code(res)]).toEqual([404, "not_found"]);
      expect(fetches).toHaveLength(0);
      expect(sd.st.reads).toHaveLength(0);
      for (const t of ["credit_ops", "ai_spend_ops", "tryon_renders"]) {
        expect(await rows(`select 1 from ${t}`), t).toHaveLength(0);
      }
      expect(OWNER_B).toBeTruthy();
    });

    it("a render of A is never served to B for the same photos (B has no such items)", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      await post(base, tap(base, s.itemIds));
      const res = await post(base, tap(base, s.itemIds), { user: "b" });
      expect(res.status).toBe(404);
    });

    it("OpenAI key unset -> 409 not_configured, no pending row left, no credit_ops row", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      await admin.query("truncate ai_app_keys");
      const res = await post(base, tap(base, s.itemIds));
      expect([res.status, await code(res)]).toEqual([409, "not_configured"]);
      expect(fetches).toHaveLength(0);
      expect(await tryonCount(0)).toBe(0);
      expect(await rows("select 1 from credit_ops")).toHaveLength(0);
    });

    it("character not generated -> 409 not_configured before any claim", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      await admin.query("truncate character_refs");
      const res = await post(base, tap(base, s.itemIds));
      expect([res.status, await code(res)]).toEqual([409, "not_configured"]);
      expect(await rows("select 1 from tryon_renders")).toHaveLength(0);
      expect(await rows("select 1 from credit_ops")).toHaveLength(0);
    });

    it("insufficient credits -> 402 credits_exhausted, 0 fetches, pending claim abandoned", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress"]);
      const [settings] = await rows("select monthly_amount, welcome_amount from credit_settings");
      await admin.query("update credit_settings set monthly_amount = 5, welcome_amount = 1");
      try {
        await balance(OWNER_A); // creates the lazy grants
        await admin.query("update credit_grants set approved_at = now() where approved_at is null");
        const res = await post(base, tap(base, s.itemIds));
        expect([res.status, await code(res)]).toEqual([402, "credits_exhausted"]);
      } finally {
        await admin.query("update credit_settings set monthly_amount = $1, welcome_amount = $2", [
          settings.monthly_amount,
          settings.welcome_amount,
        ]);
      }
      expect(fetches).toHaveLength(0);
      expect(await tryonCount(0)).toBe(0);
    });

    it("logs: ai_render carries only fixed fields; no cache key, photo id, Drive id or Idempotency-Key in any log line", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["dress", "shoes"]);
      const key = randomUUID();
      const first = (await (await post(base, tap(base, s.itemIds), { key })).json()) as any;
      await post(base, tap(base, s.itemIds));
      sd.st.createFails = true;
      await post(base, tap(base, (await seed(OWNER_A, ["dress"])).itemIds));
      expect(logs).toContainEqual({
        event: "render_store_failed",
        id: expect.any(String),
        code: "drive_unavailable",
      });
      const text = JSON.stringify(logs);
      const [row] = await rows("select cache_key, drive_file_id from tryon_renders where id = $1", [
        first.renderId,
      ]);
      for (const secret of [
        row.cache_key,
        row.drive_file_id,
        key,
        ...s.photoIds,
        ...s.fileIds,
        CHAR_FILE,
        OPENAI_KEY,
      ]) {
        expect(text).not.toContain(secret);
      }
      const fields = new Set([
        "event",
        "id",
        "code",
        "ms",
        "cache",
        "garments",
        "notShown",
        "redraw",
        "usage",
      ]);
      for (const l of logs.filter((x) => x.event === "ai_render")) {
        expect(Object.keys(l).filter((k) => !fields.has(k))).toEqual([]);
      }
    });
  },
);
