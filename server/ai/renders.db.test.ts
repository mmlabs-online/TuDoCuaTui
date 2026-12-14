// @vitest-environment node
// tryon_renders store (F-711.1) against real Postgres, run as the NOSUPERUSER owner role so RLS and FORCE apply.
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool, withUser } from "../db.js";
import { runMigrations } from "../migrator.js";
import { OWNER_A, OWNER_B } from "../test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "../test/pg.js";
import { RENDER_MAX_BYTES } from "./renderFiles.js";
import {
  abandonRender,
  claimRender,
  completeRender,
  deleteAllRendersOn,
  deleteRendersForPhotosOn,
  deleteSupersededRenders,
  findLatestRender,
  findRender,
  loadRenderSources,
  RENDER_DB_MAX_BYTES,
} from "./renders.js";

const realDir = path.resolve(import.meta.dirname, "../../db/migrations");
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const KEY = "a".repeat(64);
const meta = (over: Record<string, unknown> = {}) => ({
  cacheKey: KEY,
  photoIds: [ID(1), ID(2)],
  characterRefId: "char_1",
  styleVersion: 1,
  model: "model-1",
  ...over,
});
const FILE = { driveFileId: "driveFile0000001", bytes: 1000, mimeType: "image/webp" };

describe.skipIf(!dbAvailable)("tryon renders store (real Postgres, owner role)", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let admin: ReturnType<typeof createPool>;
  const count = async () =>
    (await admin.query("select count(*)::int as n from tryon_renders")).rows[0].n as number;
  const sqlState = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: { code?: string }) => e.code,
    );
  const rawInsert = (over: Record<string, string | number | null | string[]> = {}) => {
    const r = {
      key: "c".repeat(64),
      state: "pending",
      photos: [ID(1)],
      file: null,
      mime: null,
      bytes: null,
      lease: "now() + interval '5 minutes'",
      ready: null,
      ...over,
    };
    return admin.query(
      `insert into tryon_renders (user_id, cache_key, state, photo_ids, character_ref_id, style_version, model,
         drive_file_id, mime_type, bytes, claim_expires_at, ready_at)
       values ($1, $2, $3, $4::uuid[], 'char_1', 1, 'model-1', $5, $6, $7,
         ${r.ready ? "null" : r.lease}, ${r.ready ? "now()" : "null"})`,
      [OWNER_A, r.key, r.state, r.photos, r.file, r.mime, r.bytes],
    );
  };

  /** Real photos ID(1)..ID(4) of one OWNER_A item: completeRender's fence needs them (re-seeded every test). */
  const seedPhotos = async () => {
    await admin.query(
      "insert into items (id, user_id, name, category) values ($1, $2, 'x', 'top') on conflict do nothing",
      [ID(800), OWNER_A],
    );
    for (const n of [1, 2, 3, 4]) {
      await admin.query(
        "insert into item_photos (id, user_id, item_id, drive_file_id, is_primary) values ($1, $2, $3, $4, $5) on conflict do nothing",
        [ID(n), OWNER_A, ID(800), `drivePhoto000000${n}`, n === 1],
      );
    }
  };

  beforeAll(async () => {
    db = await createTestDb({ owner: true });
    await runMigrations({ connectionString: db.url, dir: realDir });
    pool = createPool(db.url);
    admin = createPool(db.adminUrl);
  });
  afterAll(async () => {
    await pool?.end();
    await admin?.end();
    await db?.drop();
  });
  beforeEach(async () => {
    await admin.query("truncate tryon_renders");
    await seedPhotos();
  });

  it("claim on a new key -> { status: 'claimed', row } with state pending and claim_expires_at ~ now + lease", async () => {
    const r = await claimRender(pool, OWNER_A, meta(), { leaseMs: 60_000 });
    expect(r.status).toBe("claimed");
    expect(r.row.state).toBe("pending");
    const { rows } = await admin.query(
      "select extract(epoch from (claim_expires_at - now())) as s from tryon_renders where id = $1",
      [r.row.id],
    );
    expect(Number(rows[0].s)).toBeGreaterThan(50);
    expect(Number(rows[0].s)).toBeLessThanOrEqual(60);
  });

  it("second claim for the same key returns the existing row (busy), no new row", async () => {
    const first = await claimRender(pool, OWNER_A, meta());
    const second = await claimRender(pool, OWNER_A, meta());
    expect(second.status).toBe("busy");
    expect(second.row.id).toBe(first.row.id);
    expect(await count()).toBe(1);
  });

  it("claim on a ready key returns { status: 'ready' } and the row", async () => {
    const c = await claimRender(pool, OWNER_A, meta());
    await completeRender(pool, OWNER_A, c.row.id, FILE);
    const again = await claimRender(pool, OWNER_A, meta());
    expect(again.status).toBe("ready");
    expect(again.row.id).toBe(c.row.id);
  });

  it("5 concurrent claims for one key -> exactly one 'claimed', the rest 'busy', one row", async () => {
    const rs = await Promise.all(
      Array.from({ length: 5 }, () => claimRender(pool, OWNER_A, meta())),
    );
    expect(rs.filter((r) => r.status === "claimed")).toHaveLength(1);
    expect(rs.filter((r) => r.status === "busy")).toHaveLength(4);
    expect(await count()).toBe(1);
  });

  it("raw duplicate insert (admin pool) -> 23505", async () => {
    await rawInsert();
    expect(await sqlState(rawInsert())).toBe("23505");
  });

  it("expired pending row: claim deletes it and returns 'claimed' with a new id; completeRender with the old id returns null", async () => {
    const old = await claimRender(pool, OWNER_A, meta(), { leaseMs: -1000 });
    const fresh = await claimRender(pool, OWNER_A, meta());
    expect(fresh.status).toBe("claimed");
    expect(fresh.row.id).not.toBe(old.row.id);
    expect(await count()).toBe(1);
    expect(await completeRender(pool, OWNER_A, old.row.id, FILE)).toBeNull();
  });

  it("completeRender moves pending -> ready; findRender returns it", async () => {
    const c = await claimRender(pool, OWNER_A, meta());
    const row = await completeRender(pool, OWNER_A, c.row.id, FILE);
    expect(row).toMatchObject({
      state: "ready",
      drive_file_id: FILE.driveFileId,
      bytes: 1000,
      mime_type: "image/webp",
      claim_expires_at: null,
    });
    expect(row.ready_at).not.toBeNull();
    expect((await findRender(pool, OWNER_A, KEY)).id).toBe(c.row.id);
  });

  it("completeRender on a ready row or another user's id returns null and changes nothing", async () => {
    const c = await claimRender(pool, OWNER_A, meta());
    expect(await completeRender(pool, OWNER_B, c.row.id, FILE)).toBeNull();
    await completeRender(pool, OWNER_A, c.row.id, FILE);
    expect(
      await completeRender(pool, OWNER_A, c.row.id, { ...FILE, driveFileId: "driveFile0000002" }),
    ).toBeNull();
    const { rows } = await admin.query("select drive_file_id from tryon_renders");
    expect(rows).toEqual([{ drive_file_id: FILE.driveFileId }]);
  });

  it("completeRender with bytes > RENDER_MAX_BYTES throws render_too_large, row stays pending", async () => {
    const c = await claimRender(pool, OWNER_A, meta());
    await expect(
      completeRender(pool, OWNER_A, c.row.id, { ...FILE, bytes: RENDER_MAX_BYTES + 1 }),
    ).rejects.toThrow(/render_too_large/);
    expect((await admin.query("select state from tryon_renders")).rows).toEqual([
      { state: "pending" },
    ]);
  });

  it("abandonRender deletes only a pending row; on a ready row it deletes nothing", async () => {
    const c = await claimRender(pool, OWNER_A, meta());
    expect(await abandonRender(pool, OWNER_A, c.row.id)).toBe(true);
    expect(await count()).toBe(0);
    const d = await claimRender(pool, OWNER_A, meta());
    await completeRender(pool, OWNER_A, d.row.id, FILE);
    expect(await abandonRender(pool, OWNER_A, d.row.id)).toBe(false);
    expect(await count()).toBe(1);
  });

  it("findRender returns null for a pending row", async () => {
    await claimRender(pool, OWNER_A, meta());
    expect(await findRender(pool, OWNER_A, KEY)).toBeNull();
  });

  it("same cache_key for A and B: separate rows, findRender never returns the other user's row", async () => {
    const a = await claimRender(pool, OWNER_A, meta());
    const b = await claimRender(pool, OWNER_B, meta());
    expect(b.status).toBe("claimed");
    expect(b.row.id).not.toBe(a.row.id);
    await completeRender(pool, OWNER_A, a.row.id, FILE);
    expect(await findRender(pool, OWNER_B, KEY)).toBeNull();
    expect((await findRender(pool, OWNER_A, KEY)).id).toBe(a.row.id);
    expect(await count()).toBe(2);
  });

  it("deleteRendersForPhotosOn: deletes pending and ready rows overlapping the ids, only for that user; empty array -> [] with no query; returns id and drive_file_id", async () => {
    const ready = await claimRender(pool, OWNER_A, meta());
    await completeRender(pool, OWNER_A, ready.row.id, FILE);
    const pending = await claimRender(
      pool,
      OWNER_A,
      meta({ cacheKey: "b".repeat(64), photoIds: [ID(2), ID(3)] }),
    );
    const keep = await claimRender(
      pool,
      OWNER_A,
      meta({ cacheKey: "c".repeat(64), photoIds: [ID(3)] }),
    );
    const other = await claimRender(pool, OWNER_B, meta());
    const del = (ids: string[]) =>
      withUser(pool, OWNER_A, (c) => deleteRendersForPhotosOn(c, OWNER_A, ids));
    expect(await del([])).toEqual([]);
    expect(await count()).toBe(4);
    const out = await del([ID(2), ID(9)]);
    expect(out.map((r) => r.id).sort()).toEqual([ready.row.id, pending.row.id].sort());
    expect(out.find((r) => r.id === ready.row.id)?.drive_file_id).toBe(FILE.driveFileId);
    expect(out.find((r) => r.id === pending.row.id)?.drive_file_id).toBeNull();
    const left = (await admin.query("select id from tryon_renders")).rows.map((r) => r.id);
    expect(left.sort()).toEqual([keep.row.id, other.row.id].sort());
  });

  it("deleteAllRendersOn removes only the caller's rows (pending and ready) and returns their Drive ids", async () => {
    const ready = await claimRender(pool, OWNER_A, meta());
    await completeRender(pool, OWNER_A, ready.row.id, FILE);
    const pending = await claimRender(pool, OWNER_A, meta({ cacheKey: "b".repeat(64) }));
    const other = await claimRender(pool, OWNER_B, meta());
    const out = await withUser(pool, OWNER_A, (c) => deleteAllRendersOn(c, OWNER_A));
    expect(out.map((r) => r.id).sort()).toEqual([ready.row.id, pending.row.id].sort());
    expect(out.map((r) => r.drive_file_id).sort()).toEqual([FILE.driveFileId, null]);
    expect((await admin.query("select id from tryon_renders")).rows).toEqual([
      { id: other.row.id },
    ]);
  });

  it("completeRender returns null and leaves no ready row when a photo in photo_ids was deleted before it (sequential)", async () => {
    const c = await claimRender(pool, OWNER_A, meta());
    await admin.query("delete from item_photos where id = $1", [ID(2)]);
    expect(await completeRender(pool, OWNER_A, c.row.id, FILE)).toBeNull();
    expect((await admin.query("select state from tryon_renders")).rows).toEqual([
      { state: "pending" },
    ]);
  });

  it("completeRender waits on an uncommitted photo delete (FOR KEY SHARE) and returns null after it commits; no deadlock", async () => {
    const c = await claimRender(pool, OWNER_A, meta());
    const holder = await admin.connect();
    try {
      await holder.query("begin");
      await holder.query("delete from item_photos where id = $1", [ID(1)]);
      let settled = false;
      const done = completeRender(pool, OWNER_A, c.row.id, FILE).then((r) => {
        settled = true;
        return r;
      });
      await new Promise((r) => setTimeout(r, 150));
      expect(settled).toBe(false);
      await holder.query("commit");
      expect(await done).toBeNull();
    } finally {
      holder.release();
    }
  });

  it("DB check rejects bytes above the ceiling (23514); RENDER_MAX_BYTES <= RENDER_DB_MAX_BYTES and pg_get_constraintdef contains 1048576", async () => {
    expect(RENDER_MAX_BYTES).toBeLessThanOrEqual(RENDER_DB_MAX_BYTES);
    const defs = await admin.query(
      "select pg_get_constraintdef(oid) as d from pg_constraint where conrelid = 'tryon_renders'::regclass and contype = 'c'",
    );
    expect(defs.rows.some((r) => r.d.includes(String(RENDER_DB_MAX_BYTES)))).toBe(true);
    const ready = {
      state: "ready",
      file: "driveFile0000009",
      mime: "image/webp",
      ready: "x",
    };
    expect(await sqlState(rawInsert({ ...ready, bytes: RENDER_DB_MAX_BYTES + 1 }))).toBe("23514");
    expect(await sqlState(rawInsert({ ...ready, bytes: RENDER_DB_MAX_BYTES }))).toBeNull();
  });

  it("DB check rejects ready without drive_file_id, pending with drive_file_id, 0 or 6 photo ids, a null element in photo_ids (23514)", async () => {
    expect(
      await sqlState(rawInsert({ state: "ready", mime: "image/webp", bytes: 10, ready: "x" })),
    ).toBe("23514");
    expect(await sqlState(rawInsert({ file: "driveFile0000009" }))).toBe("23514");
    expect(await sqlState(rawInsert({ photos: [] }))).toBe("23514");
    expect(await sqlState(rawInsert({ photos: [1, 2, 3, 4, 5, 6].map(ID) }))).toBe("23514");
    expect(await sqlState(rawInsert({ photos: [1, 2, 3, 4, 5].map(ID) }))).toBeNull();
    const nul = admin.query(
      `insert into tryon_renders (user_id, cache_key, state, photo_ids, character_ref_id, style_version, model, claim_expires_at)
       values ($1, $2, 'pending', array[$3::uuid, null], 'char_1', 1, 'model-1', now() + interval '5 minutes')`,
      [OWNER_A, "d".repeat(64), ID(1)],
    );
    expect(await sqlState(nul)).toBe("23514");
  });

  describe("F-711.4 helpers", () => {
    const itemId = (n: number) => `00000000-0000-4000-8000-${String(900 + n).padStart(12, "0")}`;
    const photoId = (n: number) => ID(500 + n);
    const addItem = (n: number, user: string, category: string, status = "active") =>
      admin.query(
        "insert into items (id, user_id, name, category, status) values ($1, $2, 'x', $3, $4)",
        [itemId(n), user, category, status],
      );
    const addPhoto = (n: number, user: string, primary: boolean, itemN = n) =>
      admin.query(
        "insert into item_photos (id, user_id, item_id, drive_file_id, is_primary) values ($1, $2, $3, $4, $5)",
        [photoId(n), user, itemId(itemN), `driveFilePhoto${n}00`, primary],
      );
    const addCharacter = () =>
      admin.query(
        `insert into character_refs (id, version, prompt_version, model, drive_file_id, mime_type, bytes)
         values ('nu', 3, 1, 'm', 'driveFileChar0000001', 'image/webp', 1000)
         on conflict (id) do nothing`,
      );
    const ready = async (
      key: string,
      photos: string[],
      ref: string,
      readyAt: string,
      user = OWNER_A,
    ) => {
      const fileId = `driveFile${key.slice(0, 6)}00${photos.length}`;
      const r = await admin.query(
        `insert into tryon_renders (user_id, cache_key, state, photo_ids, character_ref_id, style_version, model,
           drive_file_id, mime_type, bytes, ready_at)
         values ($1, $2, 'ready', $3::uuid[], $4, 1, 'model-1', $5, 'image/webp', 100, $6::timestamptz) returning id`,
        [user, key.repeat(64).slice(0, 64), photos, ref, fileId, readyAt],
      );
      return r.rows[0].id as string;
    };

    beforeEach(async () => {
      await admin.query("truncate items cascade");
      await admin.query("truncate character_refs");
    });

    it("loadRenderSources: own active outfit-category items with the primary photo only; character in the same read", async () => {
      await addCharacter();
      await addItem(1, OWNER_A, "top");
      await addPhoto(1, OWNER_A, true);
      await addItem(2, OWNER_A, "bottom"); // no photo
      await addItem(3, OWNER_A, "shoes");
      await addPhoto(3, OWNER_A, false); // a non-primary photo is ignored
      await addItem(4, OWNER_B, "top"); // foreign
      await addPhoto(4, OWNER_B, true);
      await addItem(5, OWNER_A, "top", "stored");
      await addItem(6, OWNER_A, "bikini");
      const ids = [1, 2, 3, 4, 5, 6, 7].map(itemId);
      const out = await loadRenderSources(pool, OWNER_A, ids, "nu");
      expect(out.rows.map((r: any) => r.itemId)).toEqual([itemId(1), itemId(2), itemId(3)]);
      expect(out.rows[0]).toEqual({
        itemId: itemId(1),
        category: "top",
        photoId: photoId(1),
        driveFileId: "driveFilePhoto100",
      });
      expect(out.rows[1]).toMatchObject({ photoId: null, driveFileId: null });
      expect(out.rows[2]).toMatchObject({ photoId: null, driveFileId: null });
      expect(out.character).toMatchObject({ id: "nu", version: 3, cacheRef: "nu-v3" });
      expect((await loadRenderSources(pool, OWNER_A, ids, "nam")).character).toBeNull();
      const b = await loadRenderSources(pool, OWNER_B, ids, "nu");
      expect(b.rows.map((r: any) => r.itemId)).toEqual([itemId(4)]);
    });

    it("findLatestRender: exact photo set, slug prefix only, newest ready_at, pending ignored, other user never returned", async () => {
      const a = await ready("a", [ID(1), ID(2)], "nu-v1", "2026-12-01T00:00:00Z");
      const b = await ready("b", [ID(2), ID(1)], "nu-v2", "2026-12-02T00:00:00Z");
      await ready("c", [ID(1)], "nu-v9", "2026-12-09T00:00:00Z"); // subset
      await ready("d", [ID(1), ID(2), ID(3)], "nu-v9", "2026-12-09T00:00:00Z"); // superset
      await ready("e", [ID(1), ID(2)], "nam-v9", "2026-12-09T00:00:00Z"); // other character
      await ready("f", [ID(1), ID(2)], "nu-v9", "2026-12-09T00:00:00Z", OWNER_B);
      await rawInsert({ key: "9".repeat(64), photos: [ID(1), ID(2)] }); // pending, character char_1
      const latest = await findLatestRender(pool, OWNER_A, [ID(1), ID(2)], "nu");
      expect(latest).toEqual({
        id: b,
        character_ref_id: "nu-v2",
        style_version: 1,
        model: "model-1",
      });
      expect(latest).not.toHaveProperty("drive_file_id");
      expect((await findLatestRender(pool, OWNER_A, [ID(2), ID(1)], "nu"))?.id).toBe(b);
      expect((await findLatestRender(pool, OWNER_A, [ID(1), ID(2)], "nam"))?.id).not.toBe(a);
      expect(await findLatestRender(pool, OWNER_A, [ID(7)], "nu")).toBeNull();
    });

    it("deleteSupersededRenders: same user, photo set and slug except keepId; leaves other slug, user and pending rows", async () => {
      const old1 = await ready("a", [ID(1), ID(2)], "nu-v1", "2026-12-01T00:00:00Z");
      const keep = await ready("b", [ID(1), ID(2)], "nu-v1", "2026-12-02T00:00:00Z");
      const other = await ready("e", [ID(1), ID(2)], "nam-v1", "2026-12-02T00:00:00Z");
      const foreign = await ready("f", [ID(1), ID(2)], "nu-v1", "2026-12-02T00:00:00Z", OWNER_B);
      const subset = await ready("c", [ID(1)], "nu-v1", "2026-12-02T00:00:00Z");
      await rawInsert({ key: "9".repeat(64), photos: [ID(1), ID(2)] });
      const gone = await deleteSupersededRenders(pool, OWNER_A, [ID(1), ID(2)], "nu", keep);
      expect(gone).toEqual([{ id: old1, drive_file_id: expect.stringMatching(/^driveFile/) }]);
      const left = (await admin.query("select id from tryon_renders")).rows.map((r) => r.id);
      expect(left).toEqual(expect.arrayContaining([keep, other, foreign, subset]));
      expect(left).toHaveLength(5);
    });
  });
});
