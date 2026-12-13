// @vitest-environment node
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool } from "./db.js";
import { createDriveClient } from "./drive.js";
import { runMigrations } from "./migrator.js";
import { main, runRenderSweep } from "./render-sweep.js";
import {
  FAKE,
  fakeConfig,
  fakeEnv,
  GOOGLE_TEXT_SENTINEL,
  startFakeDrive,
} from "./test/fake-drive.js";
import { OWNER_A, OWNER_B } from "./test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "./test/pg.js";

const realDir = path.resolve(import.meta.dirname, "../db/migrations");
const NOW = Date.parse("2026-03-04T05:00:00Z");
const MIN = 60_000;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const fid = (n: number) => `fakefile${String(n).padStart(8, "0")}`;
const ITEM_A = uuid(900);
const ITEM_B = uuid(901);
const PHOTO_A = uuid(800);
const DIR_A = "fakedir00000001";
const DIR_B = "fakedir00000002";

describe.skipIf(!dbAvailable)("render sweep against real Postgres and a fake Drive", () => {
  let db: TestDb;
  /** The sweep pool: the NOSUPERUSER owner role, so RLS applies. */
  let pool: ReturnType<typeof createPool>;
  /** Admin pool: fixtures and direct reads. */
  let admin: ReturnType<typeof createPool>;
  let fake: Awaited<ReturnType<typeof startFakeDrive>>;
  const iso = (agoMin: number) => new Date(NOW - agoMin * MIN).toISOString();

  const client = () =>
    createDriveClient({ config: fakeConfig, ...fake.urls, sleep: async () => {} });
  const mkDir = (id: string, userId?: string) =>
    fake.dirs.set(id, {
      meta: {
        parents: [FAKE.folderId],
        createdTime: iso(900),
        appProperties: { app: "tudo-folder", ...(userId ? { userId } : {}) },
      },
    });
  /** A render file (id n) in a folder; `props` overrides the tags. */
  const putFile = (
    n: number,
    agoMin: number | null,
    { parent = DIR_A, props = {} }: { parent?: string; props?: Record<string, string> } = {},
  ) =>
    fake.files.set(fid(n), {
      bytes: Buffer.from("x"),
      meta: {
        parents: [parent],
        ...(agoMin === null ? {} : { createdTime: iso(agoMin) }),
        appProperties: { app: "tudo-render", renderId: uuid(n), userId: OWNER_A, ...props },
      },
    });
  const hex = (n: number) => String(n).padStart(64, "0");
  const addRow = async (
    n: number,
    {
      user = OWNER_A,
      state = "ready",
      agoMin = 600,
      file = fid(n),
      photos = [PHOTO_A],
    }: { user?: string; state?: string; agoMin?: number; file?: string; photos?: string[] } = {},
  ) => {
    if (state === "ready") {
      await admin.query(
        `insert into tryon_renders (id, user_id, cache_key, state, photo_ids, character_ref_id, style_version, model,
           drive_file_id, mime_type, bytes, ready_at)
         values ($1, $2, $3, 'ready', $4, 'ref', 1, 'm', $5, 'image/webp', 10, $6)`,
        [uuid(n), user, hex(n), photos, file, iso(agoMin)],
      );
    } else {
      await admin.query(
        `insert into tryon_renders (id, user_id, cache_key, state, photo_ids, character_ref_id, style_version, model,
           claim_expires_at)
         values ($1, $2, $3, 'pending', $4, 'ref', 1, 'm', $5)`,
        [uuid(n), user, hex(n), photos, iso(agoMin)],
      );
    }
  };
  /** A referenced render file (id 100) so the sweep does not refuse for an empty reference set. */
  const anchor = async () => {
    putFile(100, 600);
    await addRow(100);
  };
  const run = async (
    o: Partial<Parameters<typeof runRenderSweep>[0]> = {},
  ): Promise<{ code: number; lines: string[] }> => {
    const lines: string[] = [];
    const code = await runRenderSweep({
      drive: client(),
      pool,
      folderId: FAKE.folderId,
      now: () => NOW,
      log: (l) => lines.push(l),
      ...o,
    });
    return { code, lines };
  };
  /** The owner pool, with a hook after every statement a checked-out client runs. */
  const withClientHook = (after: (sql: string) => Promise<void>) => ({
    connect: async () => {
      const c: any = await pool.connect();
      const query = c.query.bind(c);
      const release = c.release.bind(c);
      c.release = (err?: unknown) => {
        c.query = query; // the pg client goes back to the pool: undo the override
        c.release = release;
        release(err);
      };
      c.query = async (sql: string, params?: unknown[]) => {
        const res = await query(sql, params);
        await after(sql);
        return res;
      };
      return c;
    },
  });
  const deletes = () => fake.requests.filter((r) => r.method === "DELETE");
  const rowCount = async () =>
    (await admin.query("select id from tryon_renders order by id")).rows.map((r) => r.id);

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
    fake = await startFakeDrive();
    await admin.query("truncate tryon_renders, wear_logs, item_photos, items, locations cascade");
    await admin.query(`insert into items (user_id, id, name) values ($1, $2, 'x'), ($3, $4, 'y')`, [
      OWNER_A,
      ITEM_A,
      OWNER_B,
      ITEM_B,
    ]);
    await admin.query(
      `insert into item_photos (user_id, id, item_id, drive_file_id, created_at) values ($1, $2, $3, 'photofile0000001', $4)`,
      [OWNER_A, PHOTO_A, ITEM_A, iso(900)],
    );
    mkDir(DIR_A, OWNER_A);
    mkDir(DIR_B, OWNER_B);
  });
  afterEach(() => fake?.close());

  it("guard: the sweep pool's current_user is not a superuser and does not bypass RLS", async () => {
    const r = await pool.query(
      "select rolsuper, rolbypassrls from pg_roles where rolname = current_user",
    );
    expect(r.rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
  });

  it("apply deletes an orphan render file older than grace", async () => {
    await anchor();
    putFile(1, 120);
    const { code, lines } = await run({ apply: true });
    expect(code).toBe(0);
    expect(fake.files.has(fid(1))).toBe(false);
    expect(fake.files.has(fid(100))).toBe(true);
    expect(lines).toContain(`delete ${uuid(1)}: ok`);
    expect(lines.at(-1)).toContain("deleted 1");
    expect(fake.dirs.has(DIR_A)).toBe(true);
  });

  it("keeps a file referenced by a ready row (two users)", async () => {
    await anchor();
    putFile(1, 600);
    await addRow(1);
    putFile(2, 600, { parent: DIR_B, props: { userId: OWNER_B } });
    await addRow(2, { user: OWNER_B, photos: [uuid(801)] });
    putFile(3, 120);
    const { code } = await run({ apply: true });
    expect(code).toBe(0);
    expect(fake.files.has(fid(1))).toBe(true);
    expect(fake.files.has(fid(2))).toBe(true);
    expect(fake.files.has(fid(3))).toBe(false);
  });

  it("keeps a young orphan", async () => {
    await anchor();
    putFile(1, 59);
    expect((await run({ apply: true })).code).toBe(0);
    expect(fake.files.has(fid(1))).toBe(true);
    putFile(2, 29);
    putFile(3, 31);
    const { lines } = await run({ apply: true, graceMinutes: 30 });
    expect(fake.files.has(fid(2))).toBe(true);
    expect(fake.files.has(fid(3))).toBe(false);
    expect(lines.at(-1)).toContain("young 1");
  });

  it("keeps a file with no createdTime", async () => {
    await anchor();
    putFile(1, null);
    const { code, lines } = await run({ apply: true });
    expect(code).toBe(0);
    expect(fake.files.has(fid(1))).toBe(true);
    expect(lines.at(-1)).toContain("no_time 1");
  });

  it("keeps tudo-tagged photo files even when the listing ignores the tag", async () => {
    await anchor();
    fake.files.set(fid(1), {
      bytes: Buffer.from("x"),
      meta: {
        parents: [DIR_A],
        createdTime: iso(600),
        appProperties: { app: "tudo", photoId: uuid(1) },
      },
    });
    fake.files.set(fid(2), {
      bytes: Buffer.from("x"),
      meta: { parents: [FAKE.folderId], createdTime: iso(600), appProperties: { app: "tudo" } },
    });
    expect((await run({ apply: true })).code).toBe(0);
    fake.modes.add("list-ignore-tag");
    const { code, lines } = await run({ apply: true });
    expect(code).toBe(0);
    expect(fake.files.has(fid(1))).toBe(true);
    expect(fake.files.has(fid(2))).toBe(true);
    expect(deletes()).toHaveLength(0);
    expect(lines.at(-1)).toContain("untagged 2");
  });

  it("keeps the file of a pending row and reports an expired lease as stale pending", async () => {
    await anchor();
    putFile(1, 600);
    await addRow(1, { state: "pending", agoMin: 600 }); // lease expired long ago
    putFile(2, 600);
    await addRow(2, { state: "pending", agoMin: -5 }); // fresh lease
    const { code, lines } = await run({ apply: true });
    expect(code).toBe(0);
    expect(fake.files.has(fid(1))).toBe(true);
    expect(fake.files.has(fid(2))).toBe(true);
    expect(deletes()).toHaveLength(0);
    expect(lines).toContain(`stale pending ${uuid(1)}`);
    expect(lines).not.toContain(`stale pending ${uuid(2)}`);
    expect(lines.at(-1)).toContain("pending 2");
    expect(lines.at(-1)).toContain("stale_pending 1");
    expect(await rowCount()).toHaveLength(3);
  });

  it("a ready row whose id matches but whose drive_file_id differs keeps the file (duplicate)", async () => {
    await anchor();
    putFile(1, 600);
    await addRow(1, { file: fid(55) });
    const { code, lines } = await run({ apply: true });
    expect(code).toBe(0);
    expect(fake.files.has(fid(1))).toBe(true);
    expect(lines.at(-1)).toContain("duplicate 1");
  });

  it("root-level and owner-mismatched render files are kept and counted", async () => {
    await anchor();
    putFile(1, 600, { parent: FAKE.folderId });
    putFile(2, 600, { props: { userId: OWNER_B } }); // in A's folder, tagged B
    mkDir("fakedir00000003"); // folder without userId tag
    putFile(3, 600, { parent: "fakedir00000003" });
    putFile(4, 600, { props: { renderId: "not-a-uuid" } });
    const { code, lines } = await run({ apply: true });
    expect(code).toBe(0);
    expect(deletes()).toHaveLength(0);
    expect(lines).toContain(`keep ${uuid(1)}: misplaced`);
    expect(lines).toContain(`keep ${uuid(2)}: mismatch`);
    expect(lines).toContain(`keep ${uuid(3)}: mismatch`);
    expect(lines).toContain("keep -: mismatch");
    expect(lines.at(-1)).toContain("mismatch 3, misplaced 1");
  });

  it("a row inserted after the listing is not deleted (re-check)", async () => {
    await anchor();
    putFile(1, 600);
    putFile(2, 600);
    let step = 0;
    const lateInsertPool = withClientHook(async (sql) => {
      if (step === 0 && sql.includes("from tryon_renders")) {
        step = 1; // the sweep has its rows: now rows appear
        await addRow(1);
        await addRow(2, { state: "pending", agoMin: -5 });
      }
    });
    const { code, lines } = await run({ pool: lateInsertPool, apply: true });
    expect(code).toBe(0);
    expect(fake.files.has(fid(1))).toBe(true);
    expect(fake.files.has(fid(2))).toBe(true);
    expect(deletes()).toHaveLength(0);
    expect(lines).toContain(`keep ${uuid(1)}: referenced`);
    expect(lines).toContain(`keep ${uuid(2)}: referenced`);
  });

  it("dry-run (default) deletes nothing and prints would-delete", async () => {
    await anchor();
    putFile(1, 600);
    const { code, lines } = await run();
    expect(code).toBe(0);
    expect(deletes()).toHaveLength(0);
    expect(fake.files.has(fid(1))).toBe(true);
    expect(lines).toContain(`would delete ${uuid(1)}`);
    expect(lines.at(-1)).toContain("candidates 1, deleted 0");
    expect(lines.at(-1)).toContain("mode dry-run");
  });

  it("apply refuses when tryon_renders is empty and old render files exist", async () => {
    for (let i = 1; i <= 3; i++) putFile(i, 600);
    const { code, lines } = await run({ apply: true });
    expect(code).toBe(1);
    expect(lines).toContain("refusing: no listed render file is referenced (check DATABASE_URL)");
    expect(deletes()).toHaveLength(0);
    const dry = await run();
    expect(dry.code).toBe(0);
    expect(dry.lines).toContain(
      "refusing: no listed render file is referenced (check DATABASE_URL)",
    );
    expect(dry.lines).toContain(`would delete ${uuid(1)}`);
  });

  it("a run without maintenance context sees no rows and refuses", async () => {
    await anchor();
    putFile(1, 600);
    const blind = {
      connect: async () => {
        const c: any = await pool.connect();
        const query = c.query.bind(c);
        const release = c.release.bind(c);
        c.release = (err?: unknown) => {
          c.query = query;
          c.release = release;
          release(err);
        };
        c.query = (sql: string, params?: unknown[]) =>
          sql.includes("tudo.maintenance") ? Promise.resolve({ rows: [] }) : query(sql, params);
        return c;
      },
    };
    const { code, lines } = await run({ pool: blind, apply: true });
    expect(code).toBe(1);
    expect(lines).toContain("refusing: no listed render file is referenced (check DATABASE_URL)");
    expect(deletes()).toHaveLength(0);
  });

  it("more candidates than --max-delete: nothing deleted, exit 1", async () => {
    await anchor();
    for (let i = 1; i <= 3; i++) putFile(i, 600);
    const { code, lines } = await run({ apply: true, maxDelete: 2 });
    expect(code).toBe(1);
    expect(lines).toContain("too many candidates: 3 > 2 (rerun with --max-delete 3)");
    expect(deletes()).toHaveLength(0);
    expect((await run({ maxDelete: 2 })).code).toBe(0);
  });

  it("stale and missing ready rows are reported and the rows stay", async () => {
    await addRow(1); // file not listed -> missing; photo exists -> not stale
    putFile(2, 600);
    await addRow(2, { photos: [uuid(850)] }); // photo gone -> stale
    putFile(3, 600);
    await addRow(3, { user: OWNER_B, photos: [PHOTO_A] }); // photo id exists but for another user -> stale
    await addRow(4, { agoMin: 5, file: fid(4), photos: [uuid(851)] }); // young: not reported
    const before = await rowCount();
    const { code, lines } = await run({ apply: true });
    expect(code).toBe(0);
    expect(lines).toContain(`missing file for render ${uuid(1)}`);
    expect(lines).not.toContain(`stale render ${uuid(1)}`);
    expect(lines).toContain(`stale render ${uuid(2)}`);
    expect(lines).toContain(`stale render ${uuid(3)}`);
    expect(lines.filter((l) => l.includes(uuid(4)))).toEqual([]);
    expect(lines.at(-1)).toContain("missing 1, stale 2");
    expect(await rowCount()).toEqual(before);
  });

  it("a failed delete is reported with its code, the run continues, exit 1", async () => {
    await anchor();
    putFile(1, 600);
    putFile(2, 600);
    fake.fail.add("delete");
    const { code, lines } = await run({ apply: true });
    expect(code).toBe(1);
    expect(lines).toContain(`delete ${uuid(1)}: FAIL drive_unavailable`);
    expect(lines).toContain(`delete ${uuid(2)}: FAIL drive_unavailable`);
    expect(lines.at(-1)).toContain("failed 2");
  });

  it("checkFolder, list or DB failure -> exit 1, nothing deleted", async () => {
    putFile(1, 600);
    const bad = createDriveClient({
      config: { ...fakeConfig, folderId: "missingfolder0123456" },
      ...fake.urls,
      sleep: async () => {},
    });
    expect(await run({ drive: bad, apply: true })).toEqual({
      code: 1,
      lines: ["checkFolder: FAIL drive_folder_not_found"],
    });
    fake.fail.add("list");
    expect(await run({ apply: true })).toEqual({
      code: 1,
      lines: ["list: FAIL drive_unavailable"],
    });
    fake.fail.delete("list");
    const badPool = {
      connect: () => Promise.reject(Object.assign(new Error("x"), { code: "57P01" })),
    };
    expect(await run({ pool: badPool, apply: true })).toEqual({
      code: 1,
      lines: ["db: FAIL 57P01"],
    });
    expect(deletes()).toHaveLength(0);
  });

  it("output never contains tokens, secrets, Google text, Drive file ids, user ids or page tokens", async () => {
    await anchor();
    fake.config.listPageSize = 2;
    for (let i = 1; i <= 3; i++) putFile(i, 600);
    putFile(4, 600, { parent: FAKE.folderId });
    await addRow(5);
    const all: string[] = [];
    all.push(...(await run()).lines);
    fake.fail.add("delete");
    all.push(...(await run({ apply: true })).lines);
    expect(deletes().length).toBeGreaterThan(0);
    fake.fail.delete("delete");
    fake.fail.add("list");
    all.push(...(await run({ apply: true })).lines);
    const tokens = fake.requests
      .map((r) => new URL(r.url, "http://x").searchParams.get("pageToken"))
      .filter((t): t is string => Boolean(t));
    expect(tokens.length).toBeGreaterThan(0);
    const text = all.join("\n");
    for (const s of [
      FAKE.accessToken,
      FAKE.refreshToken,
      FAKE.clientSecret,
      GOOGLE_TEXT_SENTINEL,
      "fakefile",
      OWNER_A,
      OWNER_B,
      ...tokens,
    ])
      expect(text).not.toContain(s);
  });

  it("main runs with env + injected factories and returns the exit code", async () => {
    await anchor();
    putFile(1, 600);
    const lines: string[] = [];
    const errors: string[] = [];
    const code = await main({
      argv: ["--apply", "--grace-minutes", "30"],
      env: { ...fakeEnv, DATABASE_URL: db.url },
      log: (l) => lines.push(l),
      error: (l) => errors.push(l),
      makeClient: (o) => createDriveClient({ ...o, ...fake.urls, sleep: async () => {} }),
      makePool: (url) => createPool(url),
      now: () => NOW,
    });
    expect(code).toBe(0);
    expect(errors).toEqual([]);
    expect(fake.files.has(fid(1))).toBe(false);
    expect(lines.at(-1)).toContain("mode apply");
  });

  it("main: an unexpected error prints a fixed message and returns 1", async () => {
    const errors: string[] = [];
    const code = await main({
      argv: [],
      env: { ...fakeEnv, DATABASE_URL: db.url },
      log: () => {},
      error: (l) => errors.push(l),
      makeClient: () => {
        throw new Error(FAKE.clientSecret);
      },
      makePool: (url) => createPool(url),
    });
    expect(code).toBe(1);
    expect(errors).toEqual(["sweep failed"]);
  });
});
