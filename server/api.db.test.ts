// @vitest-environment node
import http from "node:http";
import net from "node:net";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createPool } from "./db.js";
import { createDriveClient, DriveError } from "./drive.js";
import { saveItem } from "./items.js";
import { runMigrations } from "./migrator.js";
import { FAKE, fakeConfig, startFakeDrive } from "./test/fake-drive.js";
import { createTestDb, dbAvailable, type TestDb } from "./test/pg.js";
import { CATEGORIES, DEPRECATED_CATEGORIES, SEASONS, STATUSES } from "./validate.js";
import { fixedAuth, headerAuth, OWNER_A, OWNER_B } from "./test/auth.js";

const realDir = path.resolve(import.meta.dirname, "../db/migrations");
type Res = Omit<Response, "json"> & { json(): Promise<any> };
const JSON_H = { "Content-Type": "application/json" };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe.skipIf(!dbAvailable)("/api with real Postgres", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let server: http.Server;
  let base: string;
  let now = Date.parse("2026-03-04T05:00:00Z");

  const put = (id: string, body: unknown): Promise<Res> =>
    fetch(`${base}/api/items/${id}`, {
      method: "PUT",
      headers: JSON_H,
      body: JSON.stringify(body),
    });
  const wear = (id: string, delta: number, today = "2026-03-04"): Promise<Res> =>
    fetch(`${base}/api/items/${id}/wear`, {
      method: "POST",
      headers: JSON_H,
      body: JSON.stringify({ delta, today }),
    });
  const wearOn = (id: string, worn_on: string): Promise<Res> =>
    fetch(`${base}/api/items/${id}/wear`, {
      method: "POST",
      headers: JSON_H,
      body: JSON.stringify({ delta: 1, worn_on }),
    });
  const list = async () =>
    ((await (await fetch(`${base}/api/items`)).json()) as { items: any[] }).items;

  beforeAll(async () => {
    db = await createTestDb();
    await runMigrations({ connectionString: db.url, dir: realDir });
    pool = createPool(db.url);
    server = http.createServer(
      createApp({
        pool,
        distDir: "/nonexistent",
        auth: fixedAuth(OWNER_A),
        log: () => {},
        now: () => now,
      }),
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await pool?.end();
    await db?.drop();
  });
  beforeEach(async () => {
    await pool.query("truncate wear_logs, item_photos, items, locations cascade");
    now = Date.parse("2026-03-04T05:00:00Z");
  });

  it("empty DB -> items [] and locations []", async () => {
    expect(await (await fetch(`${base}/api/items`)).json()).toEqual({ items: [] });
    expect(await (await fetch(`${base}/api/locations`)).json()).toEqual({ locations: [] });
  });

  it("GET /api/items -> newest first, ItemRow shape, primary_photo_path null even with a photo row", async () => {
    await put(uuid(1), { name: "older", price: 150000, purchase_date: "2026-01-02" });
    await new Promise((r) => setTimeout(r, 15));
    await put(uuid(2), { name: "newer" });
    await pool.query(
      `insert into item_photos (user_id, item_id, storage_path) values ('${OWNER_A}', $1, 'a/b.jpg')`,
      [uuid(1)],
    );
    await wear(uuid(1), 1);
    const items = await list();
    expect(items.map((i: { name: string }) => i.name)).toEqual(["newer", "older"]);
    const older = items[1];
    expect(older).toMatchObject({
      id: uuid(1),
      price: 150000,
      purchase_date: "2026-01-02",
      last_worn: "2026-03-04",
      wear_count: 1,
      location_name: null,
      primary_photo_path: null,
      primary_photo_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(items[0].primary_photo_id).toBeNull();
    expect(items[0].price).toBeNull();
    expect(items[0].purchase_date).toBeNull();
    expect(new Date(older.created_at).toISOString()).toBe(older.created_at);
    expect(new Date(older.updated_at).toISOString()).toBe(older.updated_at);
  });

  it("GET /api/locations -> names ordered by sort_order, name", async () => {
    await pool.query(
      `insert into locations (user_id, name, sort_order) values ('${OWNER_A}', 'b', 0), ('${OWNER_A}', 'a', 0), ('${OWNER_A}', 'z', -1), ('${OWNER_A}', 'c', 5)`,
    );
    expect(await (await fetch(`${base}/api/locations`)).json()).toEqual({
      locations: ["z", "a", "b", "c"],
    });
  });

  it("PUT creates with the client UUID, then updates; created_at unchanged, updated_at bumped", async () => {
    const a = await put(uuid(1), { name: "one" });
    expect(a.status).toBe(200);
    const first = (await a.json()).item;
    expect(first).toMatchObject({ id: uuid(1), name: "one", category: "other", status: "active" });
    await new Promise((r) => setTimeout(r, 15));
    const second = (await (await put(uuid(1), { name: "two", status: "stored" })).json()).item;
    expect(second).toMatchObject({ id: uuid(1), name: "two", status: "stored" });
    expect(second.created_at).toBe(first.created_at);
    expect(second.updated_at > first.updated_at).toBe(true);
  });

  it("PUT twice with the same body is idempotent (one row)", async () => {
    const body = { name: "same", location_name: "Tủ" };
    expect((await put(uuid(1), body)).status).toBe(200);
    expect((await put(uuid(1), body)).status).toBe(200);
    expect(await list()).toHaveLength(1);
    expect((await pool.query("select count(*)::int as n from locations")).rows[0].n).toBe(1);
  });

  it("colors: unknown id, label, wrong case -> 400 invalidValue, row unchanged", async () => {
    const r0 = await put(uuid(9), { name: "x", colors: ["purple"] });
    expect(r0.status).toBe(400);
    expect(await list()).toHaveLength(0);
    const first = (await (await put(uuid(1), { name: "x", colors: ["den"] })).json()).item;
    for (const colors of [["Đen"], ["DEN"], ["den", "nope"]]) {
      const r = await put(uuid(1), { name: "x", colors });
      expect(r.status).toBe(400);
      expect((await r.json()).error).toMatchObject({
        code: "invalid_input",
        field: "colors",
        reason: "invalidValue",
      });
    }
    const rows = await list();
    expect(rows).toHaveLength(1);
    expect(rows[0].colors).toEqual(["den"]);
    expect(rows[0].updated_at).toBe(first.updated_at);
  });

  it("stored unknown colours still load via GET /api/items; a save with known ids replaces them", async () => {
    await pool.query(
      `insert into items (id, user_id, name, colors) values ('${uuid(5)}', '${OWNER_A}', 'old', '{purple,Đỏ,den}')`,
    );
    const rows = await list();
    expect(rows[0].colors).toEqual(["purple", "Đỏ", "den"]);
    const r = await put(uuid(5), { name: "old", colors: ["do", "den"] });
    expect(r.status).toBe(200);
    expect((await list())[0].colors).toEqual(["do", "den"]);
  });

  it("full round-trip of every field", async () => {
    const body = {
      name: "Áo dài 😀",
      category: "dress",
      status: "lent",
      brand: "Thái Tuấn",
      size: "M",
      material: "lụa",
      price: 1250000,
      purchase_date: "2025-12-31",
      location_name: "Tủ phòng ngủ",
      colors: ["do", "vang"],
      seasons: ["spring", "winter"],
      tags: ["tết", "😀"],
      notes: "Giặt khô",
    };
    const item = (await (await put(uuid(1), body)).json()).item;
    const { location_name, ...rest } = body;
    expect(item).toMatchObject({ ...rest, location_name, wear_count: 0, last_worn: null });
    expect(item.location_id).toBeTruthy();
    const empty = (
      await (await put(uuid(2), { name: "x", price: null, purchase_date: null })).json()
    ).item;
    expect(empty).toMatchObject({
      price: null,
      purchase_date: null,
      colors: [],
      seasons: [],
      tags: [],
    });
  });

  it("location NFC race: 8 concurrent PUTs with NFC/NFD forms -> one location row", async () => {
    const nfc = "Tủ phòng ngủ";
    const forms = [nfc, nfc.normalize("NFD"), `  ${nfc}  `, `${nfc.normalize("NFD")} `];
    const res = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        put(uuid(i + 1), { name: `i${i}`, location_name: forms[i % 4] }),
      ),
    );
    expect(res.map((r) => r.status)).toEqual(Array(8).fill(200));
    const locs = await pool.query("select name from locations");
    expect(locs.rows).toEqual([{ name: nfc }]);
    expect(new Set((await list()).map((i: { location_id: string }) => i.location_id)).size).toBe(1);
  });

  it("location_name null or '' -> location_id null; an existing location is reused", async () => {
    const a = (await (await put(uuid(1), { name: "a", location_name: "" })).json()).item;
    expect(a.location_id).toBeNull();
    const b = (await (await put(uuid(2), { name: "b", location_name: "Hộp" })).json()).item;
    const c = (await (await put(uuid(3), { name: "c", location_name: "Hộp" })).json()).item;
    expect(c.location_id).toBe(b.location_id);
    const d = (await (await put(uuid(2), { name: "b", location_name: null })).json()).item;
    expect(d.location_id).toBeNull();
  });

  it("a failing item insert rolls back a newly created location", async () => {
    const values = {
      name: "x",
      category: "not-a-category",
      status: "active",
      brand: null,
      size: null,
      material: null,
      price: null,
      purchase_date: null,
      location_name: "Mới",
      colors: [],
      seasons: [],
      tags: [],
      notes: null,
    };
    await expect(saveItem(pool, OWNER_A, uuid(1), values)).rejects.toMatchObject({ code: "22P02" });
    expect((await pool.query("select count(*)::int as n from locations")).rows[0].n).toBe(0);
  });

  it("DELETE -> 204, item and wear logs gone; again and for a never-existing id -> 204", async () => {
    await put(uuid(1), { name: "a" });
    await wear(uuid(1), 1);
    const del = () => fetch(`${base}/api/items/${uuid(1)}`, { method: "DELETE" });
    expect((await del()).status).toBe(204);
    expect((await del()).status).toBe(204);
    expect((await fetch(`${base}/api/items/${uuid(9)}`, { method: "DELETE" })).status).toBe(204);
    expect(await list()).toEqual([]);
    expect((await pool.query("select count(*)::int as n from wear_logs")).rows[0].n).toBe(0);
  });

  it("wear +1 -> count 1, last_worn today, already false; +1 again -> already true, count 1", async () => {
    await put(uuid(1), { name: "a" });
    expect(await (await wear(uuid(1), 1)).json()).toEqual({
      wear_count: 1,
      last_worn: "2026-03-04",
      already: false,
    });
    expect(await (await wear(uuid(1), 1)).json()).toEqual({
      wear_count: 1,
      last_worn: "2026-03-04",
      already: true,
    });
  });

  it("an earlier worn_on after a wear today: count 2, last_worn unchanged", async () => {
    await put(uuid(1), { name: "a" });
    await wear(uuid(1), 1);
    expect(await (await wearOn(uuid(1), "2026-02-20")).json()).toEqual({
      wear_count: 2,
      last_worn: "2026-03-04",
      already: false,
    });
  });

  it("a worn_on later than the last wear moves last_worn", async () => {
    await put(uuid(1), { name: "a" });
    await wearOn(uuid(1), "2026-02-20");
    expect(await (await wearOn(uuid(1), "2026-03-01")).json()).toEqual({
      wear_count: 2,
      last_worn: "2026-03-01",
      already: false,
    });
  });

  it("the same worn_on twice: already true, one row", async () => {
    await put(uuid(1), { name: "a" });
    await wearOn(uuid(1), "2026-02-20");
    expect(await (await wearOn(uuid(1), "2026-02-20")).json()).toEqual({
      wear_count: 1,
      last_worn: "2026-02-20",
      already: true,
    });
    expect((await pool.query("select count(*)::int as n from wear_logs")).rows[0].n).toBe(1);
  });

  it("worn_on on an unknown item id -> 404", async () => {
    expect((await wearOn(uuid(9), "2026-02-20")).status).toBe(404);
  });

  it("wear -1 removes the latest day; to zero -> last_worn null; at zero -> unchanged", async () => {
    await put(uuid(1), { name: "a" });
    await wear(uuid(1), 1, "2026-03-03");
    await wear(uuid(1), 1, "2026-03-04");
    expect(await (await wear(uuid(1), -1)).json()).toEqual({
      wear_count: 1,
      last_worn: "2026-03-03",
      already: false,
    });
    expect(await (await wear(uuid(1), -1)).json()).toEqual({
      wear_count: 0,
      last_worn: null,
      already: false,
    });
    const again = await wear(uuid(1), -1);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ wear_count: 0, last_worn: null, already: false });
  });

  it("wear on an unknown id: +1 -> 404 (FK), -1 -> 404", async () => {
    for (const delta of [1, -1]) {
      const res = await wear(uuid(9), delta);
      expect(res.status).toBe(404);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("not_found");
    }
  });

  it("server enum constants match pg_enum (item_category as a set)", async () => {
    const q = async (t: string) =>
      (
        await pool.query(
          "select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = $1 order by e.enumsortorder",
          [t],
        )
      ).rows.map((r) => r.enumlabel);
    const cats = await q("item_category");
    expect([...cats].sort()).toEqual([...CATEGORIES, ...DEPRECATED_CATEGORIES].sort());
    for (const c of CATEGORIES) expect(cats).toContain(c);
    expect(await q("item_status")).toEqual(STATUSES);
  });

  it("PUT each of the 10 categories round-trips", async () => {
    for (const [i, category] of CATEGORIES.entries()) {
      const res = await put(uuid(i + 1), { name: "a", category });
      expect(res.status).toBe(200);
      expect((await list()).find((x) => x.id === uuid(i + 1))?.category).toBe(category);
    }
  });

  it("PUT with category bag -> 400 invalid_input, field category, reason invalidValue", async () => {
    const res = await put(uuid(1), { name: "a", category: "bag" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).error).toMatchObject({
      code: "invalid_input",
      field: "category",
      reason: "invalidValue",
    });
  });

  it("every SEASONS value passes the items.seasons check", async () => {
    for (const s of SEASONS) {
      const res = await put(uuid(1), { name: "a", seasons: [s] });
      expect(res.status).toBe(200);
    }
  });
});

describe.skipIf(!dbAvailable)("/api photos with real Postgres and a fake Drive", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let fake: Awaited<ReturnType<typeof startFakeDrive>>;
  let server: http.Server;
  let noDriveServer: http.Server;
  let base: string;
  let noDriveBase: string;
  let logs: Record<string, unknown>[] = [];
  let mkHandler: () => ReturnType<typeof createApp>;
  let handler: ReturnType<typeof createApp>;
  let beforeCreate: (() => Promise<void>) | null = null;
  let beforeMedia: (() => Promise<void>) | null = null;

  const JPEG = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.from("fake-jpeg-bytes"),
  ]);
  const putPhoto = (
    id: string,
    body: Buffer = JPEG,
    headers: Record<string, string> = {},
  ): Promise<Res> =>
    fetch(`${base}/api/items/${id}/photo`, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg", ...headers },
      body,
    });
  const delPhoto = (id: string, b = base, photo?: string) =>
    fetch(`${b}/api/items/${id}/photo${photo ? `?photo=${photo}` : ""}`, { method: "DELETE" });
  const primaryId = async () => (await rows())[0]?.id as string;
  const mkItem = (id: string) =>
    fetch(`${base}/api/items/${id}`, {
      method: "PUT",
      headers: JSON_H,
      body: JSON.stringify({ name: "a" }),
    });
  const rows = async () =>
    (await pool.query("select * from item_photos order by created_at")).rows as any[];
  const listen = async (srv: http.Server) => {
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  };
  /** Sends raw bytes so Content-Length and the body can disagree. */
  const raw = (head: string, body: Buffer, end = true) =>
    new Promise<string>((resolve) => {
      const sock = net.connect(Number(new URL(base).port), "127.0.0.1", () => {
        sock.write(head + "\r\n\r\n");
        sock.write(body);
        if (end) sock.end();
      });
      let out = "";
      sock.on("data", (d) => (out += d.toString()));
      sock.on("close", () => resolve(out));
    });

  beforeAll(async () => {
    db = await createTestDb();
    await runMigrations({ connectionString: db.url, dir: realDir });
    pool = createPool(db.url);
    fake = await startFakeDrive();
    const real = createDriveClient({
      config: fakeConfig,
      ...fake.urls,
      sleep: async () => {},
      timeouts: { upload: 300, headers: 300 },
    });
    const drive = {
      ...real,
      getMedia: async (...a: Parameters<typeof real.getMedia>) => {
        await beforeMedia?.();
        return real.getMedia(...a);
      },
      createFile: async (f: Parameters<typeof real.createFile>[0]) => {
        await beforeCreate?.();
        return real.createFile(f);
      },
    };
    const log = (e: Record<string, unknown>) => logs.push(e);
    // A new app per test (see beforeEach): the folder-id cache lives in the app instance.
    mkHandler = () => createApp({ pool, drive, distDir: "/nonexistent", auth: headerAuth(), log });
    handler = mkHandler();
    server = http.createServer((req, res) => handler(req, res));
    noDriveServer = http.createServer(
      createApp({ pool, distDir: "/nonexistent", auth: fixedAuth(OWNER_A), log }),
    );
    base = await listen(server);
    noDriveBase = await listen(noDriveServer);
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await new Promise((r) => noDriveServer?.close(r));
    await fake?.close();
    await pool?.end();
    await db?.drop();
  });
  beforeEach(async () => {
    await pool.query("drop trigger if exists fail_photo_insert on item_photos");
    await pool.query("truncate wear_logs, item_photos, items, locations, tryon_renders cascade");
    fake.files.clear();
    fake.dirs.clear();
    fake.requests.length = 0;
    fake.hang.clear();
    fake.fail.clear();
    fake.config.folderCreateDelayMs = 0;
    handler = mkHandler();
    logs = [];
    beforeCreate = null;
    beforeMedia = null;
  });

  it("PUT photo creates one Drive file and one row", async () => {
    await mkItem(uuid(1));
    const res = await putPhoto(uuid(1));
    expect(res.status).toBe(200);
    const { item } = await res.json();
    const [row] = await rows();
    expect(fake.files.size).toBe(1);
    const [[driveId, file]] = [...fake.files];
    expect(file.bytes.equals(JPEG)).toBe(true);
    expect(file.meta).toMatchObject({
      name: `${row.id}.jpg`,
      mimeType: "image/jpeg",
      appProperties: { app: "tudo", photoId: row.id, itemId: uuid(1) },
    });
    expect(row).toMatchObject({ drive_file_id: driveId, is_primary: true, storage_path: null });
    expect(item.primary_photo_id).toBe(row.id);
    expect(item.primary_photo_path).toBeNull();
    expect(JSON.stringify(item)).not.toContain(driveId);
  });

  it("PUT photo for a missing item -> 404, no Drive request, no row", async () => {
    const res = await putPhoto(uuid(9));
    expect(res.status).toBe(404);
    expect(fake.requests).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it("Drive 500 on create -> 502 photo_upload_failed, no row", async () => {
    await mkItem(uuid(1));
    fake.fail.add("upload");
    const res = await putPhoto(uuid(1));
    expect(res.status).toBe(502);
    expect((await res.json()).error.code).toBe("photo_upload_failed");
    expect(await rows()).toEqual([]);
    expect(logs).toContainEqual({ event: "photo_upload_failed", code: "drive_unavailable" });
  });

  it("Drive timeout on create -> 502, no row", async () => {
    await mkItem(uuid(1));
    fake.hang.add("upload");
    expect((await putPhoto(uuid(1))).status).toBe(502);
    expect(await rows()).toEqual([]);
  });

  it("Drive stores then times out -> 502, no row, the tagged file remains", async () => {
    await mkItem(uuid(1));
    fake.hang.add("upload-after-store");
    expect((await putPhoto(uuid(1))).status).toBe(502);
    expect(await rows()).toEqual([]);
    expect(fake.files.size).toBe(1);
    expect([...fake.files.values()][0].meta.appProperties).toMatchObject({ app: "tudo" });
  });

  it("Drive auth failure -> 503 photos_unavailable, no row", async () => {
    await mkItem(uuid(1));
    beforeCreate = async () => {
      throw new DriveError("drive_auth", 401);
    };
    const res = await putPhoto(uuid(1));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("photos_unavailable");
    expect(await rows()).toEqual([]);
  });

  const failInsert = () =>
    pool.query(`create or replace function fail_photo_insert() returns trigger language plpgsql as
      $$ begin raise exception 'boom'; end $$;
      create trigger fail_photo_insert before insert on item_photos
      for each row execute function fail_photo_insert()`);

  it("DB insert fails after Drive success -> 500, Drive file deleted", async () => {
    await mkItem(uuid(1));
    await failInsert();
    const res = await putPhoto(uuid(1));
    expect(res.status).toBe(500);
    expect(fake.files.size).toBe(0);
    expect(await rows()).toEqual([]);
  });

  it("DB fails and Drive delete fails -> 500, logs photo_orphan", async () => {
    await mkItem(uuid(1));
    await failInsert();
    fake.fail.add("delete");
    expect((await putPhoto(uuid(1))).status).toBe(500);
    expect(fake.files.size).toBe(1);
    expect(logs).toContainEqual({
      event: "photo_orphan",
      photoId: expect.any(String),
      code: "drive_unavailable",
    });
  });

  it("item deleted between pre-check and lock -> 404, Drive file deleted", async () => {
    await mkItem(uuid(1));
    beforeCreate = async () => {
      await pool.query("delete from items");
    };
    expect((await putPhoto(uuid(1))).status).toBe(404);
    expect(fake.files.size).toBe(0);
    expect(await rows()).toEqual([]);
  });

  it("second PUT replaces: one row, one file, old file gone", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const [firstId] = [...fake.files.keys()];
    const second = Buffer.concat([JPEG, Buffer.from("2")]);
    expect((await putPhoto(uuid(1), second)).status).toBe(200);
    expect(fake.files.has(firstId)).toBe(false);
    expect(fake.files.size).toBe(1);
    expect([...fake.files.values()][0].bytes.equals(second)).toBe(true);
    expect(await rows()).toHaveLength(1);
  });

  it("replace with a failing old-file delete -> 200, new row, logs photo_orphan", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    fake.fail.add("delete");
    expect((await putPhoto(uuid(1))).status).toBe(200);
    expect(await rows()).toHaveLength(1);
    expect(fake.files.size).toBe(2);
    expect(logs.filter((l) => l.event === "photo_orphan")).toHaveLength(1);
  });

  it("concurrent PUTs -> both 200, exactly one row and one file", async () => {
    await mkItem(uuid(1));
    const res = await Promise.all([putPhoto(uuid(1)), putPhoto(uuid(1))]);
    expect(res.map((r) => r.status)).toEqual([200, 200]);
    expect(await rows()).toHaveLength(1);
    expect(fake.files.size).toBe(1);
  });

  it("DELETE photo removes row and file; second DELETE 204; missing item 404", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const pid = await primaryId();
    expect((await delPhoto(uuid(1), base, pid)).status).toBe(204);
    expect(await rows()).toEqual([]);
    expect(fake.files.size).toBe(0);
    expect((await delPhoto(uuid(1), base, pid)).status).toBe(204);
    expect((await delPhoto(uuid(9), base, pid)).status).toBe(404);
    const items = ((await (await fetch(`${base}/api/items`)).json()) as { items: any[] }).items;
    expect(items[0].primary_photo_id).toBeNull();
  });

  it("DELETE photo needs a single uuid ?photo= -> 400 invalid_input field photo", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const pid = await primaryId();
    const url = `${base}/api/items/${uuid(1)}/photo`;
    for (const q of ["", "?photo=", "?photo=nope", `?photo=${pid}&photo=${pid}`, `?x=${pid}`]) {
      const res = await fetch(url + q, { method: "DELETE" });
      expect(res.status).toBe(400);
      expect(((await res.json()) as any).error).toMatchObject({
        code: "invalid_input",
        field: "photo",
      });
    }
    expect(await rows()).toHaveLength(1);
    expect(fake.files.size).toBe(1);
  });

  it("stale two-tab DELETE: tab A removes an id that tab B already replaced -> 204, newer photo kept", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const seenByA = await primaryId();
    const second = Buffer.concat([JPEG, Buffer.from("2")]);
    expect((await putPhoto(uuid(1), second)).status).toBe(200);
    const newer = await primaryId();
    expect(newer).not.toBe(seenByA);
    expect((await delPhoto(uuid(1), base, seenByA)).status).toBe(204);
    expect((await rows()).map((r) => r.id)).toEqual([newer]);
    expect(fake.files.size).toBe(1);
    expect([...fake.files.values()][0].bytes.equals(second)).toBe(true);
    const items = ((await (await fetch(`${base}/api/items`)).json()) as { items: any[] }).items;
    expect(items[0].primary_photo_id).toBe(newer);
  });

  it("DELETE item removes its Drive files; a failing Drive delete still 204; legacy rows skipped", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    await pool.query(
      `insert into item_photos (user_id, item_id, storage_path) values ('${OWNER_A}', $1, 'legacy/a.jpg')`,
      [uuid(1)],
    );
    const del = (id: string) => fetch(`${base}/api/items/${id}`, { method: "DELETE" });
    expect((await del(uuid(1))).status).toBe(204);
    expect(fake.files.size).toBe(0);
    expect(await rows()).toEqual([]);

    await mkItem(uuid(2));
    await putPhoto(uuid(2));
    fake.fail.add("delete");
    expect((await del(uuid(2))).status).toBe(204);
    expect(await rows()).toEqual([]);
    expect(fake.files.size).toBe(1);
    expect(logs.filter((l) => l.event === "photo_orphan")).toHaveLength(1);
  });

  it("DELETE item with Drive off -> 204 and a photo_orphan log", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    expect((await fetch(`${noDriveBase}/api/items/${uuid(1)}`, { method: "DELETE" })).status).toBe(
      204,
    );
    expect(fake.files.size).toBe(1);
    expect(logs.filter((l) => l.event === "photo_orphan")).toHaveLength(1);
  });

  it("rejects before Drive: 415, 413 (Content-Length and chunked), 400 empty / bad magic / truncated", async () => {
    await mkItem(uuid(1));
    fake.requests.length = 0;
    expect((await putPhoto(uuid(1), JPEG, { "Content-Type": "image/png" })).status).toBe(415);
    const big = Buffer.concat([JPEG, Buffer.alloc(2 * 1024 * 1024)]);
    expect((await putPhoto(uuid(1), big)).status).toBe(413);
    const chunked = await raw(
      `PUT /api/items/${uuid(1)}/photo HTTP/1.1\r\nHost: x\r\nContent-Type: image/jpeg\r\nTransfer-Encoding: chunked`,
      Buffer.concat([
        Buffer.from(`${big.length.toString(16)}\r\n`),
        big,
        Buffer.from("\r\n0\r\n\r\n"),
      ]),
    );
    expect(chunked).toMatch(/^HTTP\/1\.1 413 /);
    const empty = await putPhoto(uuid(1), Buffer.alloc(0));
    expect(empty.status).toBe(400);
    expect((await empty.json()).error.code).toBe("invalid_photo");
    expect((await putPhoto(uuid(1), Buffer.from("not a jpeg at all"))).status).toBe(400);
    const truncated = await raw(
      `PUT /api/items/${uuid(1)}/photo HTTP/1.1\r\nHost: x\r\nContent-Type: image/jpeg\r\nContent-Length: 100`,
      JPEG,
    );
    expect(truncated).not.toMatch(/ 200 /);
    expect(fake.requests).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it("guards: 503 photos_unavailable without Drive, 405 Allow, 403 cross-site, 400 bad uuid", async () => {
    await mkItem(uuid(1));
    const off: Res = await fetch(`${noDriveBase}/api/items/${uuid(1)}/photo`, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
      body: JPEG,
    });
    expect(off.status).toBe(503);
    expect((await off.json()).error.code).toBe("photos_unavailable");
    expect((await delPhoto(uuid(1), noDriveBase, uuid(5))).status).toBe(503);
    const get = await fetch(`${base}/api/items/${uuid(1)}/photo`);
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("PUT, DELETE");
    const cross = await fetch(`${base}/api/items/${uuid(1)}/photo`, {
      method: "DELETE",
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(cross.status).toBe(403);
    expect((await putPhoto("not-a-uuid")).status).toBe(400);
    expect(fake.requests).toEqual([]);
  });

  it("item PUT never touches photos and carries primary_photo_id", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const [before] = await rows();
    const res: Res = await fetch(`${base}/api/items/${uuid(1)}`, {
      method: "PUT",
      headers: JSON_H,
      body: JSON.stringify({ name: "renamed" }),
    });
    expect((await res.json()).item.primary_photo_id).toBe(before.id);
    expect(await rows()).toHaveLength(1);
    expect(fake.files.size).toBe(1);
  });

  const getPhoto = (id: string, headers: Record<string, string> = {}): Promise<Res> =>
    fetch(`${base}/api/photos/${id}`, { headers });

  it("GET photo streams the stored bytes with fixed headers", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const photoId = await primaryId();
    const [[driveId, file]] = [...fake.files];
    file.meta.mimeType = "text/html";
    logs = [];
    const res = await getPhoto(photoId);
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).equals(JPEG)).toBe(true);
    const h = Object.fromEntries(res.headers);
    expect(h).toMatchObject({
      "content-type": "image/jpeg",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "content-disposition": "inline",
      "cache-control": "private, no-cache",
      etag: `"${photoId}"`,
      "cross-origin-resource-policy": "same-origin",
      "content-length": String(JPEG.length),
    });
    const { etag, ...others } = h;
    const wire = JSON.stringify(others) + JSON.stringify(logs);
    for (const secret of [driveId, "googleapis", "fake-access-token", photoId]) {
      expect(wire).not.toContain(secret);
    }
    expect(logs.some((l) => l.route === "/api/photos/:id")).toBe(true);
    const items = JSON.stringify(await (await fetch(`${base}/api/items`)).json());
    expect(items).not.toContain(driveId);
  });

  it("GET photo: If-None-Match -> 304 with ETag and Cache-Control, no Drive media request", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const photoId = await primaryId();
    fake.requests.length = 0;
    const res = await getPhoto(photoId, { "If-None-Match": `"${photoId}"` });
    expect(res.status).toBe(304);
    expect(res.headers.get("etag")).toBe(`"${photoId}"`);
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    expect(fake.requests).toEqual([]);
  });

  it("GET photo: unknown uuid -> 404 not_found, no Drive request", async () => {
    const res = await getPhoto(uuid(9));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found" } });
    expect(fake.requests).toEqual([]);
  });

  it("GET photo: legacy storage_path-only row -> 404, no Drive request", async () => {
    await mkItem(uuid(1));
    const { rows: r } = await pool.query(
      `insert into item_photos (user_id, item_id, storage_path) values ('${OWNER_A}', $1, 'a/b.jpg') returning id`,
      [uuid(1)],
    );
    expect((await getPhoto(r[0].id)).status).toBe(404);
    expect(fake.requests).toEqual([]);
  });

  it("GET photo: Drive file gone -> 404 not_found", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const photoId = await primaryId();
    fake.files.clear();
    const res = await getPhoto(photoId);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found" } });
  });

  it("GET photo: Drive 500 on media -> 502 photo_fetch_failed, body exactly {error:{code}}", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const photoId = await primaryId();
    const [[driveId]] = [...fake.files];
    fake.fail.add("media");
    logs = [];
    const res = await getPhoto(photoId);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: { code: "photo_fetch_failed" } });
    expect(JSON.stringify(logs)).not.toContain(photoId);
    expect(JSON.stringify(logs)).not.toContain(driveId);
    expect(logs).toContainEqual({ event: "photo_read_failed", code: "drive_unavailable" });
  });

  it("GET photo: Drive auth failure -> 503 photos_unavailable", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const photoId = await primaryId();
    beforeMedia = async () => {
      throw new DriveError("drive_auth", 401);
    };
    const res = await getPhoto(photoId);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "photos_unavailable" } });
  });

  it("GET photo: Drive headers timeout -> 502", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const photoId = await primaryId();
    fake.hang.add("media");
    expect((await getPhoto(photoId)).status).toBe(502);
  });

  let renderKey = 0;
  /** A render row (and, when ready, its Drive file) as the admin pool would leave it; returns the render id. */
  const seedRender = async (
    photoIds: string[],
    state: "ready" | "pending" = "ready",
    mime = "image/webp",
  ) => {
    const n = ++renderKey;
    const driveId = state === "ready" ? `fakerender${String(n).padStart(6, "0")}` : null;
    const key = String(n).padStart(64, "0");
    const { rows } = await pool.query(
      `insert into tryon_renders (user_id, cache_key, state, photo_ids, character_ref_id, style_version, model,
         drive_file_id, mime_type, bytes, claim_expires_at, ready_at)
       values ($1, $2, $3, $4::uuid[], 'char_1', 1, 'model-1', $5, $6, $7,
         ${state === "pending" ? "now() + interval '5 minutes'" : "null"}, ${state === "ready" ? "now()" : "null"})
       returning id`,
      [OWNER_A, key, state, photoIds, driveId, driveId ? mime : null, driveId ? 6 : null],
    );
    if (driveId) {
      fake.files.set(driveId, {
        bytes: Buffer.from("render"),
        meta: {
          mimeType: "text/html",
          parents: [FAKE.folderId],
          appProperties: { app: "tudo-render", renderId: rows[0].id, userId: OWNER_A },
        },
      });
    }
    return { id: rows[0].id as string, driveId: driveId as string };
  };
  const renderIds = async () =>
    (await pool.query("select id from tryon_renders")).rows.map((r) => r.id as string);
  const getRender = (id: string, headers: Record<string, string> = {}): Promise<Res> =>
    fetch(`${base}/api/renders/${id}`, { headers });

  it("GET render streams the stored bytes with fixed headers (webp and jpeg)", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const photoId = await primaryId();
    for (const mime of ["image/webp", "image/jpeg"]) {
      const r = await seedRender([photoId], "ready", mime);
      logs = [];
      const res = await getRender(r.id);
      expect(res.status).toBe(200);
      expect(Buffer.from(await res.arrayBuffer()).toString()).toBe("render");
      const h = Object.fromEntries(res.headers);
      expect(h).toMatchObject({
        "content-type": mime,
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "content-disposition": "inline",
        "cache-control": "private, no-cache",
        etag: `"${r.id}"`,
        "cross-origin-resource-policy": "same-origin",
        "content-length": "6",
      });
      const { etag, ...others } = h;
      const wire = JSON.stringify(others) + JSON.stringify(logs);
      for (const secret of [r.driveId, "googleapis", "fake-access-token", r.id]) {
        expect(wire).not.toContain(secret);
      }
    }
  });

  it("GET render: pending row, unknown id and a deleted (replayed) id -> 404 not_found with the same body; no Drive media request", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const photoId = await primaryId();
    const pending = await seedRender([photoId], "pending");
    const gone = await seedRender([photoId]);
    await pool.query("delete from tryon_renders where id = $1", [gone.id]);
    fake.requests.length = 0;
    for (const id of [pending.id, uuid(9), gone.id]) {
      const res = await getRender(id);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: { code: "not_found" } });
    }
    expect(fake.requests).toEqual([]);
  });

  it("GET render: If-None-Match -> 304 for the owner, no Drive media request; Drive not found -> 404; Drive off -> 503 photos_unavailable; POST -> 405 Allow: GET; bad uuid -> 400", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const photoId = await primaryId();
    const r = await seedRender([photoId]);
    fake.requests.length = 0;
    const nm = await getRender(r.id, { "If-None-Match": `"${r.id}"` });
    expect(nm.status).toBe(304);
    expect(nm.headers.get("etag")).toBe(`"${r.id}"`);
    expect(fake.requests).toEqual([]);
    expect((await fetch(`${noDriveBase}/api/renders/${r.id}`)).status).toBe(503);
    const post = await fetch(`${base}/api/renders/${r.id}`, { method: "POST" });
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET");
    const bad = await fetch(`${base}/api/renders/nope`);
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as any).error).toMatchObject({ code: "invalid_input", field: "id" });
    fake.files.delete(r.driveId);
    expect((await getRender(r.id)).status).toBe(404);
  });

  it("DELETE item deletes the renders that used its photo (row and Drive file); A's render of another outfit and B's render stay", async () => {
    await mkItem(uuid(1));
    await mkItem(uuid(2));
    await putPhoto(uuid(1));
    await putPhoto(uuid(2));
    const [p1, p2] = (await rows()).map((r) => r.id as string);
    const used = await seedRender([p1, p2]);
    const other = await seedRender([p2]);
    expect((await fetch(`${base}/api/items/${uuid(1)}`, { method: "DELETE" })).status).toBe(204);
    expect(await renderIds()).toEqual([other.id]);
    expect(fake.files.has(used.driveId)).toBe(false);
    expect(fake.files.has(other.driveId)).toBe(true);
  });

  it("DELETE photo deletes the renders containing that photo id only; a stale photo id deletes no render", async () => {
    await mkItem(uuid(1));
    await mkItem(uuid(2));
    await putPhoto(uuid(1));
    await putPhoto(uuid(2));
    const [p1, p2] = (await rows()).map((r) => r.id as string);
    const used = await seedRender([p1, p2]);
    const other = await seedRender([p2]);
    expect((await delPhoto(uuid(1), base, uuid(77))).status).toBe(204);
    expect((await renderIds()).sort()).toEqual([used.id, other.id].sort());
    expect((await delPhoto(uuid(1), base, p1)).status).toBe(204);
    expect(await renderIds()).toEqual([other.id]);
    expect(fake.files.has(used.driveId)).toBe(false);
    expect(fake.files.has(other.driveId)).toBe(true);
  });

  it("photo replace (PUT) deletes the renders of the replaced photo; the new photo id has none", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const old = await primaryId();
    const used = await seedRender([old]);
    expect((await putPhoto(uuid(1), Buffer.concat([JPEG, Buffer.from("2")]))).status).toBe(200);
    expect(await renderIds()).toEqual([]);
    expect(fake.files.has(used.driveId)).toBe(false);
    expect(await primaryId()).not.toBe(old);
  });

  it("render Drive delete fails -> DELETE still 204 (PUT still 200), row gone, logs render_orphan with the render id and code only", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const first = await seedRender([await primaryId()]);
    fake.fail.add("delete");
    logs = [];
    expect((await putPhoto(uuid(1), Buffer.concat([JPEG, Buffer.from("2")]))).status).toBe(200);
    expect(await renderIds()).toEqual([]);
    const orphans = logs.filter((l) => l.event === "render_orphan");
    expect(orphans).toHaveLength(1);
    expect(orphans[0].renderId).toBe(first.id);
    expect(JSON.stringify(orphans)).not.toContain(first.driveId);
    const second = await seedRender([await primaryId()]);
    logs = [];
    expect((await fetch(`${base}/api/items/${uuid(1)}`, { method: "DELETE" })).status).toBe(204);
    expect(await renderIds()).toEqual([]);
    expect(logs.filter((l) => l.event === "render_orphan").map((l) => l.renderId)).toEqual([
      second.id,
    ]);
  });

  it("a pending render row is removed by the cascade", async () => {
    await mkItem(uuid(1));
    await putPhoto(uuid(1));
    const pid = await primaryId();
    await seedRender([pid], "pending");
    expect((await delPhoto(uuid(1), base, pid)).status).toBe(204);
    expect(await renderIds()).toEqual([]);
  });

  describe("per-user subfolders (T-021)", () => {
    const asB = { "x-test-user": "b" };
    const mkItemAs = (id: string, headers: Record<string, string>) =>
      fetch(`${base}/api/items/${id}`, {
        method: "PUT",
        headers: { ...JSON_H, ...headers },
        body: JSON.stringify({ name: "a" }),
      });
    const userDirs = () => fake.folders();

    it("PUT photo stores the file in the user's subfolder with appProperties.userId", async () => {
      await mkItem(uuid(1));
      expect((await putPhoto(uuid(1))).status).toBe(200);
      const [dir] = userDirs();
      expect(userDirs()).toHaveLength(1);
      expect(dir).toMatchObject({
        name: OWNER_A,
        mimeType: "application/vnd.google-apps.folder",
        parents: [fakeConfig.folderId],
        appProperties: { app: "tudo-folder", userId: OWNER_A },
      });
      const [file] = [...fake.files.values()];
      expect(file.meta.parents).toEqual([dir.id]);
      expect(file.meta.appProperties).toMatchObject({ app: "tudo", userId: OWNER_A });
    });

    it("two concurrent first PUTs by one user create exactly one subfolder", async () => {
      fake.config.folderCreateDelayMs = 150;
      await mkItem(uuid(1));
      await mkItem(uuid(2));
      const [a, b] = await Promise.all([putPhoto(uuid(1)), putPhoto(uuid(2))]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect(userDirs()).toHaveLength(1);
      expect(fake.files.size).toBe(2);
      for (const f of fake.files.values()) expect(f.meta.parents).toEqual([userDirs()[0].id]);
    });

    it("two users get two folders", async () => {
      await mkItem(uuid(1));
      await mkItemAs(uuid(2), asB);
      expect((await putPhoto(uuid(1))).status).toBe(200);
      expect((await putPhoto(uuid(2), JPEG, asB)).status).toBe(200);
      expect(
        userDirs()
          .map((d) => d.name)
          .sort(),
      ).toEqual([OWNER_A, OWNER_B]);
    });

    it("folder lookup/create fails -> 503/502 by code, no row, quota refunded", async () => {
      await mkItem(uuid(1));
      fake.fail.add("folder-create");
      const res = await putPhoto(uuid(1));
      expect(res.status).toBe(502);
      expect(await rows()).toEqual([]);
      expect(fake.files.size).toBe(0);
      fake.fail.clear();
      fake.fail.add("list");
      expect((await putPhoto(uuid(1))).status).toBe(502);
      fake.fail.clear();
      expect((await putPhoto(uuid(1))).status).toBe(200); // failures are not cached
      expect(userDirs()).toHaveLength(1);
      const wire = JSON.stringify(logs);
      expect(wire).toContain("photo_upload_failed");
    });

    it("cached folder deleted by hand -> 503, next PUT creates a new folder", async () => {
      await mkItem(uuid(1));
      expect((await putPhoto(uuid(1))).status).toBe(200);
      fake.dirs.clear();
      const res = await putPhoto(uuid(1));
      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("photos_unavailable");
      expect((await putPhoto(uuid(1))).status).toBe(200);
      expect(userDirs()).toHaveLength(1);
    });

    it("legacy flat-folder photo: GET streams, replace deletes the flat file, DELETE works", async () => {
      await mkItem(uuid(1));
      fake.files.set("fakefile_legacy01", {
        bytes: JPEG,
        meta: { parents: [fakeConfig.folderId], appProperties: { app: "tudo" } },
      });
      const photoId = uuid(50);
      await pool.query(
        `insert into item_photos (user_id, id, item_id, drive_file_id, is_primary) values ('${OWNER_A}', $1, $2, 'fakefile_legacy01', true)`,
        [photoId, uuid(1)],
      );
      const got = await fetch(`${base}/api/photos/${photoId}`);
      expect(got.status).toBe(200);
      expect(Buffer.from(await got.arrayBuffer()).equals(JPEG)).toBe(true);
      expect((await putPhoto(uuid(1))).status).toBe(200);
      expect(fake.files.has("fakefile_legacy01")).toBe(false);
      expect(fake.files.size).toBe(1);
      expect((await delPhoto(uuid(1), base, await primaryId())).status).toBe(204);
      expect(fake.files.size).toBe(0);
    });

    it("subfolder photo: GET streams, DELETE removes the file", async () => {
      await mkItem(uuid(1));
      await putPhoto(uuid(1));
      const photoId = await primaryId();
      const got = await fetch(`${base}/api/photos/${photoId}`);
      expect(got.status).toBe(200);
      expect(Buffer.from(await got.arrayBuffer()).equals(JPEG)).toBe(true);
      expect((await delPhoto(uuid(1), base, photoId)).status).toBe(204);
      expect(fake.files.size).toBe(0);
      expect(userDirs()).toHaveLength(1); // the folder stays
    });

    it("upload logs carry no folder id, file id, token or Google text", async () => {
      await mkItem(uuid(1));
      fake.fail.add("folder-create");
      await putPhoto(uuid(1));
      fake.fail.clear();
      await putPhoto(uuid(1));
      const [dir] = userDirs();
      const [fileId] = [...fake.files.keys()];
      const wire = JSON.stringify(logs);
      for (const secret of [dir.id, fileId, "fake-access-token", "sentinel-google-error-text"]) {
        expect(wire).not.toContain(secret);
      }
    });
  });
});
