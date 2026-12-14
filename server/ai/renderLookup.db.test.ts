// @vitest-environment node
// GET /api/ai/render lookup (F-711.5.1) against real Postgres through createApp, next to POST so the shown cost is
// compared with the real charge. Stub Drive and a counting fake fetch (the real OpenAI API is never called).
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
  "GET /api/ai/render lookup (real Postgres, stub Drive, fake provider)",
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
      const server = http.createServer(
        createApp({
          pool: appPool,
          ai: { kek, fetch: fetchFn },
          drive: sd.drive as never,
          distDir: "/nonexistent",
          auth: headerAuth(),
          log: (e) => logs.push(e),
        }),
      );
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
    const post = (
      base: string,
      body: unknown,
      { key = randomUUID(), user = "a" }: { key?: string | null; user?: string } = {},
    ) =>
      fetch(base + URL_, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-test-user": user,
          ...(key ? { "Idempotency-Key": key } : {}),
        },
        body: typeof body === "string" ? body : JSON.stringify(body),
      });
    const lookup = (base: string, itemIds: string[], user = "a", query?: string) =>
      fetch(`${base}${URL_}?${query ?? `items=${itemIds.join(",")}&character=nu`}`, {
        headers: { "x-test-user": user },
      });
    const tap = (base: string, itemIds: string[], extra: Record<string, unknown> = {}) => ({
      itemIds,
      characterId: "nu",
      ...extra,
    });
    /** The route answers before it frees the claim or deletes what a redraw replaced, so cleanup is polled. */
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
      fetches = [];
      respond = okResponse;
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

    /** Rows that a lookup must not create. */
    const counts = async () => ({
      credit_ops: (await rows("select 1 from credit_ops")).length,
      ai_spend_ops: (await rows("select 1 from ai_spend_ops")).length,
      tryon_renders: (await rows("select 1 from tryon_renders")).length,
    });

    it("lookup cost equals the POST charge: new 13 -> POST debits 13; then cached 0 -> POST debits 0, same renderId", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom", "shoes"]);
      const l1 = (await (await lookup(base, s.itemIds)).json()) as any;
      expect(l1).toEqual({ renderId: null, stale: false, cost: 13, notShown: [] });
      const b0 = await balance(OWNER_A);
      const p1 = await post(base, tap(base, s.itemIds));
      expect(p1.status).toBe(200);
      const r1 = (await p1.json()) as any;
      expect(l1.cost).toBe(b0 - (await balance(OWNER_A)));
      await tryonCount(1);
      const l2 = (await (await lookup(base, s.itemIds)).json()) as any;
      expect(l2).toEqual({ renderId: r1.renderId, stale: false, cost: 0, notShown: [] });
      const b1 = await balance(OWNER_A);
      const p2 = (await (await post(base, tap(base, s.itemIds))).json()) as any;
      expect(p2.renderId).toBe(r1.renderId);
      expect(l2.cost).toBe(b1 - (await balance(OWNER_A)));
    });

    it("no garment left (no primary photos): lookup cost 0, renderId null, notShown lists them; POST debits 0", async () => {
      const base = await start();
      const s = await seed(OWNER_A, [
        { cat: "top", photo: false },
        { cat: "bottom", photo: false },
      ]);
      const l = (await (await lookup(base, s.itemIds)).json()) as any;
      expect(l).toEqual({ renderId: null, stale: false, cost: 0, notShown: s.itemIds });
      const b0 = await balance(OWNER_A);
      const p = (await (await post(base, tap(base, s.itemIds))).json()) as any;
      expect(p).toMatchObject({ renderId: null, notShown: s.itemIds });
      expect(l.cost).toBe(b0 - (await balance(OWNER_A)));
    });

    it("accessory with a photo is not in notShown; priced 13", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom", "accessory"]);
      const l = (await (await lookup(base, s.itemIds)).json()) as any;
      expect(l).toMatchObject({ renderId: null, cost: 13, notShown: [] });
    });

    it("accessory without a photo is listed in notShown", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom", { cat: "accessory", photo: false }]);
      const l = (await (await lookup(base, s.itemIds)).json()) as any;
      expect(l).toMatchObject({ renderId: null, cost: 13, notShown: [s.itemIds[2]] });
    });

    it("T-040: a ready render drawn under the previous style version -> lookup stale true, cost 0", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom"]);
      const first = (await (await post(base, tap(base, s.itemIds))).json()) as any;
      await tryonCount(1);
      await admin.query("update tryon_renders set style_version = style_version - 1");
      const l = (await (await lookup(base, s.itemIds)).json()) as any;
      expect(l).toEqual({ renderId: first.renderId, stale: true, cost: 0, notShown: [] });
    });

    it("stale render (character bumped): lookup cost 0, stale true, renderId = old id; normal POST debits 0", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom"]);
      const first = (await (await post(base, tap(base, s.itemIds))).json()) as any;
      await tryonCount(1);
      await admin.query("update character_refs set version = 2 where id = 'nu'");
      const l = (await (await lookup(base, s.itemIds)).json()) as any;
      expect(l).toEqual({ renderId: first.renderId, stale: true, cost: 0, notShown: [] });
      const b0 = await balance(OWNER_A);
      const p = (await (await post(base, tap(base, s.itemIds))).json()) as any;
      expect(p).toMatchObject({ renderId: first.renderId, stale: true });
      expect(l.cost).toBe(b0 - (await balance(OWNER_A)));
    });

    it("pending row only (claim in progress) -> lookup renderId null, cost 13", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom"]);
      await admin.query(
        `insert into tryon_renders (user_id, cache_key, state, photo_ids, character_ref_id, style_version, model, claim_expires_at)
         values ($1, $2, 'pending', $3::uuid[], 'nu-v1', 1, 'm', now() + interval '1 minute')`,
        [OWNER_A, "a".repeat(64), s.photoIds],
      );
      const l = (await (await lookup(base, s.itemIds)).json()) as any;
      expect(l).toEqual({ renderId: null, stale: false, cost: 13, notShown: [] });
    });

    it("lookup is read-only: 0 fetches, 0 Drive reads/creates, no credit_ops / ai_spend_ops / tryon_renders row, balance unchanged", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom"]);
      const b0 = await balance(OWNER_A);
      const before = await counts();
      const readsBefore = sd.st.reads.length;
      for (let i = 0; i < 3; i++) expect((await lookup(base, s.itemIds)).status).toBe(200);
      expect(fetches).toHaveLength(0);
      expect(sd.st.reads).toHaveLength(readsBefore);
      expect(sd.st.created).toBe(0);
      expect(await counts()).toEqual(before);
      expect(await balance(OWNER_A)).toBe(b0);
    });

    it("25 lookups do not spend the render rate limit (20/day): a POST afterwards is 200, not 429", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom"]);
      for (let i = 0; i < 25; i++) expect((await lookup(base, s.itemIds)).status).toBe(200);
      const p = await post(base, tap(base, s.itemIds));
      expect(p.status).toBe(200);
    });

    it("B's lookup of A's items -> 404 not_found; mixed own + foreign -> 404; A gets 200", async () => {
      const base = await start();
      const a = await seed(OWNER_A, ["top", "bottom"]);
      const b = await seed(OWNER_B, ["top"]);
      const res = await lookup(base, a.itemIds, "b");
      expect(res.status).toBe(404);
      expect(await code(res)).toBe("not_found");
      const mixed = await lookup(base, [b.itemIds[0], a.itemIds[1]], "b");
      expect(mixed.status).toBe(404);
      expect((await lookup(base, a.itemIds, "a")).status).toBe(200);
    });

    it("B never sees A's render of the same-shaped outfit: B's own items -> renderId null, cost 13", async () => {
      const base = await start();
      const a = await seed(OWNER_A, ["top", "bottom"]);
      await post(base, tap(base, a.itemIds));
      await tryonCount(1);
      const b = await seed(OWNER_B, ["top", "bottom"]);
      const l = (await (await lookup(base, b.itemIds, "b")).json()) as any;
      expect(l).toEqual({ renderId: null, stale: false, cost: 13, notShown: [] });
    });

    it("errors: no character_refs row -> 409 not_configured; non-active (stored) item -> 404; bad query -> 400; invalid outfit -> 400; DELETE -> 405 Allow: GET, POST", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom"]);
      const two = await seed(OWNER_A, ["bottom", "bottom"]);
      expect((await lookup(base, two.itemIds)).status).toBe(400);
      for (const q of [
        "",
        `items=${s.itemIds[0]}`,
        `items=${s.itemIds[0]}&character=nu&redraw=1`,
      ]) {
        const r = await lookup(base, [], "a", q);
        expect(r.status, q).toBe(400);
        expect(await code(r)).toBe("bad_request");
      }
      const del = await fetch(`${base}${URL_}`, {
        method: "DELETE",
        headers: { "x-test-user": "a" },
      });
      expect(del.status).toBe(405);
      expect(del.headers.get("allow")).toBe("GET, POST");
      await admin.query("update items set status = 'stored' where id = $1", [s.itemIds[0]]);
      expect((await lookup(base, s.itemIds)).status).toBe(404);
      await admin.query("update items set status = 'active'");
      await admin.query("truncate character_refs");
      const nc = await lookup(base, s.itemIds);
      expect(nc.status).toBe(409);
      expect(await code(nc)).toBe("not_configured");
    });

    it("response and logs never contain a photo id or Drive id; log entry is ai_render_lookup with fixed fields", async () => {
      const base = await start();
      const s = await seed(OWNER_A, ["top", "bottom"]);
      const res = await lookup(base, s.itemIds);
      const text = JSON.stringify(await res.json()) + JSON.stringify(logs);
      for (const x of [...s.photoIds, ...s.fileIds, CHAR_FILE]) expect(text).not.toContain(x);
      const entry = logs.find((l) => l.event === "ai_render_lookup")!;
      expect(Object.keys(entry).sort()).toEqual(
        ["cache", "code", "event", "garments", "id", "ms", "notShown"].sort(),
      );
      expect(entry).toMatchObject({ code: "ok", cache: "none", garments: 2, notShown: 0 });
    });
  },
);
