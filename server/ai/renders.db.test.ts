// @vitest-environment node
// tryon_renders store (F-711.1) against real Postgres, run as the NOSUPERUSER owner role so RLS and FORCE apply.
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool } from "../db.js";
import { runMigrations } from "../migrator.js";
import { OWNER_A, OWNER_B } from "../test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "../test/pg.js";
import { RENDER_MAX_BYTES } from "./renderFiles.js";
import {
  abandonRender,
  claimRender,
  completeRender,
  deleteRender,
  findRender,
  listRendersByPhoto,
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

  it("listRendersByPhoto returns the caller's rows containing that photo id; deleteRender returns the deleted row's drive_file_id", async () => {
    const c = await claimRender(pool, OWNER_A, meta());
    await completeRender(pool, OWNER_A, c.row.id, FILE);
    await claimRender(pool, OWNER_B, meta());
    expect(await listRendersByPhoto(pool, OWNER_A, ID(2))).toEqual([
      { id: c.row.id, drive_file_id: FILE.driveFileId },
    ]);
    expect(await listRendersByPhoto(pool, OWNER_A, ID(3))).toEqual([]);
    expect(await listRendersByPhoto(pool, OWNER_B, ID(2))).toHaveLength(1);
    expect(await deleteRender(pool, OWNER_B, c.row.id)).toBeNull();
    expect(await deleteRender(pool, OWNER_A, c.row.id)).toEqual({
      id: c.row.id,
      drive_file_id: FILE.driveFileId,
    });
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

  it("DB check rejects ready without drive_file_id, pending with drive_file_id, 0 or 5 photo ids, a null element in photo_ids (23514)", async () => {
    expect(
      await sqlState(rawInsert({ state: "ready", mime: "image/webp", bytes: 10, ready: "x" })),
    ).toBe("23514");
    expect(await sqlState(rawInsert({ file: "driveFile0000009" }))).toBe("23514");
    expect(await sqlState(rawInsert({ photos: [] }))).toBe("23514");
    expect(await sqlState(rawInsert({ photos: [1, 2, 3, 4, 5].map(ID) }))).toBe("23514");
    const nul = admin.query(
      `insert into tryon_renders (user_id, cache_key, state, photo_ids, character_ref_id, style_version, model, claim_expires_at)
       values ($1, $2, 'pending', array[$3::uuid, null], 'char_1', 1, 'model-1', now() + interval '5 minutes')`,
      [OWNER_A, "d".repeat(64), ID(1)],
    );
    expect(await sqlState(nul)).toBe("23514");
  });
});
