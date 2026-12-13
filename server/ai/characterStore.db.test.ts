// @vitest-environment node
// character_refs store (F-711.3) against real Postgres, run as the NOSUPERUSER owner role so RLS and FORCE apply.
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool, withUser } from "../db.js";
import { runMigrations } from "../migrator.js";
import { OWNER_A, OWNER_B } from "../test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "../test/pg.js";
import { createCharacterStore, getCharacterRef } from "./characterStore.js";

const realDir = path.resolve(import.meta.dirname, "../../db/migrations");
const commitArgs = (over: Record<string, unknown> = {}) => ({
  id: "nu",
  expectedVersion: null as number | null,
  driveFileId: "charFileNu00001",
  mimeType: "image/webp",
  bytes: 1000,
  promptVersion: 1,
  model: "gpt-image-2.6-flare",
  actorUserId: OWNER_A,
  ...over,
});

describe.skipIf(!dbAvailable)("character store (real Postgres, owner role)", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let admin: ReturnType<typeof createPool>;
  let store: ReturnType<typeof createCharacterStore>;
  const sqlState = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: { code?: string }) => e.code,
    );

  beforeAll(async () => {
    db = await createTestDb({ owner: true });
    await runMigrations({ connectionString: db.url, dir: realDir });
    pool = createPool(db.url);
    admin = createPool(db.adminUrl);
    store = createCharacterStore(pool);
  });
  afterAll(async () => {
    await pool?.end();
    await admin?.end();
    await db?.drop();
  });
  beforeEach(async () => {
    await admin.query("truncate character_refs, tryon_renders cascade");
  });

  it("commit(null) inserts version 1; commit(1) -> 2; commit(1) again -> conflict, row unchanged; commit(null) when a row exists -> conflict", async () => {
    expect(await store.currentVersion("nu")).toBeNull();
    expect(await store.commit(commitArgs())).toMatchObject({ ok: true, version: 1 });
    expect(await store.currentVersion("nu")).toBe(1);
    expect(
      await store.commit(commitArgs({ expectedVersion: 1, driveFileId: "charFileNu00002" })),
    ).toMatchObject({ ok: true, version: 2 });
    const before = (await admin.query("select * from character_refs")).rows;
    expect(
      await store.commit(commitArgs({ expectedVersion: 1, driveFileId: "charFileNu00003" })),
    ).toEqual({ ok: false, code: "conflict" });
    expect(await store.commit(commitArgs({ driveFileId: "charFileNu00004" }))).toEqual({
      ok: false,
      code: "conflict",
    });
    expect((await admin.query("select * from character_refs")).rows).toEqual(before);
    expect(before[0]).toMatchObject({ version: 2, drive_file_id: "charFileNu00002" });
    expect((await store.list()).map((r) => [r.id, r.version])).toEqual([["nu", 2]]);
  });

  it("replace nu: tryon_renders rows for two users with character_ref_id 'nu-v1' are identical before and after", async () => {
    await store.commit(commitArgs());
    for (const [u, n] of [
      [OWNER_A, "a"],
      [OWNER_B, "b"],
    ]) {
      await admin.query(
        `insert into tryon_renders (user_id, cache_key, state, photo_ids, character_ref_id, style_version, model,
           drive_file_id, mime_type, bytes, ready_at)
         values ($1, $2, 'ready', array['00000000-0000-4000-8000-000000000001']::uuid[], 'nu-v1', 1, 'm',
           $3, 'image/webp', 100, now())`,
        [u, n.repeat(64), `renderFile${n}00001`],
      );
    }
    const snap = async () =>
      (await admin.query("select * from tryon_renders order by user_id")).rows;
    const before = await snap();
    expect(before).toHaveLength(2);
    await store.commit(commitArgs({ expectedVersion: 1, driveFileId: "charFileNu00002" }));
    expect(await snap()).toEqual(before);
  });

  it("getCharacterRef inside withUser returns {id, version, driveFileId, mimeType, cacheRef}; null for a missing row or unknown id", async () => {
    expect(
      await withUser(pool, OWNER_B, (c) => getCharacterRef(c, "nu"), { readOnly: true }),
    ).toBeNull();
    await store.commit(commitArgs());
    await store.commit(commitArgs({ expectedVersion: 1, driveFileId: "charFileNu00002" }));
    const ref = await withUser(pool, OWNER_B, (c) => getCharacterRef(c, "nu"), { readOnly: true });
    expect(ref).toMatchObject({
      id: "nu",
      version: 2,
      driveFileId: "charFileNu00002",
      mimeType: "image/webp",
      cacheRef: "nu-v2",
    });
    expect(
      await withUser(pool, OWNER_B, (c) => getCharacterRef(c, "zz"), { readOnly: true }),
    ).toBeNull();
  });

  it("DB checks: id 'nu-x', bytes 0/1048577, mime image/png, version 0 -> check violation", async () => {
    const bad = [{ id: "nu-x" }, { bytes: 0 }, { bytes: 1048577 }, { mimeType: "image/png" }];
    for (const over of bad) {
      expect(await sqlState(store.commit(commitArgs(over))), JSON.stringify(over)).toBe("23514");
    }
    const ins = (v: number) =>
      admin.query(
        `insert into character_refs (id, version, prompt_version, model, drive_file_id, mime_type, bytes)
         values ('nam', $1, 1, 'm', 'charFileNam001', 'image/webp', 10)`,
        [v],
      );
    expect(await sqlState(ins(0))).toBe("23514");
  });
});
