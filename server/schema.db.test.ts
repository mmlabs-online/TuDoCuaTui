// @vitest-environment node
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CATEGORIES } from "./validate.js";
import { runMigrations } from "./migrator.js";
import { createTestDb, dbAvailable, type TestDb } from "./test/pg.js";

const realDir = path.resolve(import.meta.dirname, "../db/migrations");
const OWNER = "0190a6f2-7c3e-7b8a-9d4e-1f2a3b4c5d6e";

describe.skipIf(!dbAvailable)("schema (real Postgres)", () => {
  let db: TestDb;
  let pool: pg.Pool;

  beforeAll(async () => {
    db = await createTestDb();
    await runMigrations({ connectionString: db.url, dir: realDir });
    pool = new pg.Pool({ connectionString: db.url, max: 5 });
    // Per-client parser: date (OID 1082) stays a 'YYYY-MM-DD' string.
    pool.on("connect", (c) => {
      c.setTypeParser(1082, (v: string) => v);
    });
  });
  afterAll(async () => {
    await pool?.end();
    await db?.drop();
  });
  beforeEach(async () => {
    await pool.query("truncate wear_logs, item_photos, items, locations cascade");
  });

  const newItem = async (name = "Áo thun") =>
    (
      await pool.query(`insert into items (user_id, name) values ('${OWNER}', $1) returning id`, [
        name,
      ])
    ).rows[0].id as string;
  const wearPlus = (id: string, day: string) =>
    pool.query(
      `insert into wear_logs (user_id, item_id, worn_on) values ('${OWNER}', $1, $2) on conflict (item_id, worn_on) do nothing returning id`,
      [id, day],
    );
  const stats = async (id: string) =>
    (await pool.query("select * from items_with_stats where id = $1", [id])).rows[0];

  it("location get-or-create by name is race-free", async () => {
    const sql = `insert into locations (user_id, name) values ('${OWNER}', $1) on conflict (user_id, name) do update set name = excluded.name returning id`;
    const results = await Promise.all(
      Array.from({ length: 8 }, () => pool.query(sql, ["Tủ phòng ngủ"])),
    );
    expect(new Set(results.map((r) => r.rows[0].id)).size).toBe(1);
    expect((await pool.query("select count(*)::int as n from locations")).rows[0].n).toBe(1);
  });

  it("item insert with client uuid and with server default", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const r = await pool.query(
      `insert into items (user_id, id, name) values ('${OWNER}', $1, 'A') returning id`,
      [id],
    );
    expect(r.rows[0].id).toBe(id);
    const s = await pool.query(
      `insert into items (user_id, name) values ('${OWNER}', 'B') returning *`,
    );
    expect(s.rows[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(s.rows[0]).toMatchObject({ category: "other", status: "active", seasons: [] });
  });

  it("wear +1 twice same day -> second returns no row; view shows 1", async () => {
    const id = await newItem();
    expect((await wearPlus(id, "2026-11-10")).rowCount).toBe(1);
    expect((await wearPlus(id, "2026-11-10")).rowCount).toBe(0);
    expect(await stats(id)).toMatchObject({ wear_count: 1, last_worn: "2026-11-10" });
  });

  it("wear -1 deletes only the latest day; after last row wear_count 0, last_worn null", async () => {
    const id = await newItem();
    await wearPlus(id, "2026-11-08");
    await wearPlus(id, "2026-11-10");
    const del =
      "delete from wear_logs where id = (select id from wear_logs where item_id = $1 order by worn_on desc limit 1)";
    await pool.query(del, [id]);
    expect(await stats(id)).toMatchObject({ wear_count: 1, last_worn: "2026-11-08" });
    await pool.query(del, [id]);
    expect(await stats(id)).toMatchObject({ wear_count: 0, last_worn: null });
  });

  it("items_with_stats columns: existing order kept, user_id last", async () => {
    const r = await pool.query(
      "select column_name from information_schema.columns where table_name = 'items_with_stats' order by ordinal_position",
    );
    expect(r.rows.map((x) => x.column_name)).toEqual([
      "id",
      "name",
      "category",
      "status",
      "brand",
      "size",
      "material",
      "price",
      "purchase_date",
      "location_id",
      "colors",
      "seasons",
      "tags",
      "notes",
      "created_at",
      "updated_at",
      "wear_count",
      "last_worn",
      "location_name",
      "primary_photo_path",
      "primary_photo_id",
      "user_id",
    ]);
  });

  it("view joins locations on id and user_id", async () => {
    const def = (await pool.query("select pg_get_viewdef('items_with_stats'::regclass) as d"))
      .rows[0].d as string;
    expect(def.replace(/\s+/g, " ")).toContain("l.user_id = i.user_id");
  });

  it("pg JS shapes: seasons string[], wear_count number, price string; last_worn 'YYYY-MM-DD' with a per-client 1082 parser", async () => {
    const id = (
      await pool.query(
        `insert into items (user_id, name, seasons, price, purchase_date) values ('${OWNER}', 'X', '{summer,winter}', 150000, '2026-01-02') returning id`,
      )
    ).rows[0].id;
    await wearPlus(id, "2026-11-10");
    const row = await stats(id);
    expect(row.seasons).toEqual(["summer", "winter"]);
    expect(typeof row.wear_count).toBe("number");
    expect(row.price).toBe("150000");
    expect(row.last_worn).toBe("2026-11-10");
    expect(row.purchase_date).toBe("2026-01-02");
  });

  it("primary photo pick: is_primary first, else oldest", async () => {
    const id = await newItem();
    await pool.query(
      `insert into item_photos (user_id, item_id, storage_path, created_at) values ('${OWNER}', $1, 'old', now() - interval '2 day'), ('${OWNER}', $1, 'new', now())`,
      [id],
    );
    expect((await stats(id)).primary_photo_path).toBe("old");
    await pool.query("update item_photos set is_primary = true where storage_path = 'new'");
    expect((await stats(id)).primary_photo_path).toBe("new");
  });

  it("deleting an item cascades photos and wear logs", async () => {
    const id = await newItem();
    await wearPlus(id, "2026-11-10");
    await pool.query(
      `insert into item_photos (user_id, item_id, storage_path) values ('${OWNER}', $1, 'p')`,
      [id],
    );
    await pool.query("delete from items where id = $1", [id]);
    const n = await pool.query(
      "select (select count(*) from wear_logs)::int as w, (select count(*) from item_photos)::int as p",
    );
    expect(n.rows[0]).toEqual({ w: 0, p: 0 });
  });

  it("deleting a location nulls items.location_id and child parent_id", async () => {
    const parent = (
      await pool.query(
        `insert into locations (user_id, name) values ('${OWNER}', 'P') returning id`,
      )
    ).rows[0].id;
    const child = (
      await pool.query(
        `insert into locations (user_id, name, parent_id) values ('${OWNER}', 'C', $1) returning id`,
        [parent],
      )
    ).rows[0].id;
    const item = (
      await pool.query(
        `insert into items (user_id, name, location_id) values ('${OWNER}', 'I', $1) returning id`,
        [parent],
      )
    ).rows[0].id;
    await pool.query("delete from locations where id = $1", [parent]);
    expect(
      (await pool.query("select parent_id from locations where id = $1", [child])).rows[0]
        .parent_id,
    ).toBeNull();
    expect(
      (await pool.query("select location_id from items where id = $1", [item])).rows[0].location_id,
    ).toBeNull();
  });

  it("constraints reject: price < 0, empty/too-long name, bad category/status, bad season, parent_id = id, second primary photo, duplicate location name, null worn_on", async () => {
    const id = await newItem();
    const bad: Array<[string, unknown[]]> = [
      [`insert into items (user_id, name, price) values ('${OWNER}', 'x', -1)`, []],
      [`insert into items (user_id, name) values ('${OWNER}', '')`, []],
      [`insert into items (user_id, name) values ('${OWNER}', $1)`, ["x".repeat(121)]],
      [`insert into items (user_id, name, category) values ('${OWNER}', 'x', 'nope')`, []],
      [`insert into items (user_id, name, status) values ('${OWNER}', 'x', 'nope')`, []],
      [`insert into items (user_id, name, seasons) values ('${OWNER}', 'x', '{monsoon}')`, []],
      [`insert into locations (user_id, name) values ('${OWNER}', '')`, []],
      [
        `insert into locations (user_id, id, name, parent_id) values ('${OWNER}', '22222222-2222-4222-8222-222222222222', 'S', '22222222-2222-4222-8222-222222222222')`,
        [],
      ],
      [`insert into wear_logs (user_id, item_id, worn_on) values ('${OWNER}', $1, null)`, [id]],
      [
        `insert into item_photos (user_id, item_id, storage_path, width) values ('${OWNER}', $1, 'w', 0)`,
        [id],
      ],
    ];
    for (const [sql, params] of bad) {
      await expect(pool.query(sql, params), sql).rejects.toMatchObject({
        code: expect.stringMatching(/^2[23]/),
      });
    }
    await pool.query(
      `insert into item_photos (user_id, item_id, storage_path, is_primary) values ('${OWNER}', $1, 'a', true)`,
      [id],
    );
    await expect(
      pool.query(
        `insert into item_photos (user_id, item_id, storage_path, is_primary) values ('${OWNER}', $1, 'b', true)`,
        [id],
      ),
    ).rejects.toMatchObject({ code: "23505" });
    await pool.query(`insert into locations (user_id, name) values ('${OWNER}', 'dup')`);
    await expect(
      pool.query(`insert into locations (user_id, name) values ('${OWNER}', 'dup')`),
    ).rejects.toMatchObject({
      code: "23505",
    });
  });

  it("update bumps updated_at", async () => {
    const id = await newItem();
    // The trigger overwrites whatever the statement sets with now().
    await pool.query("update items set updated_at = now() - interval '1 day' where id = $1", [id]);
    const row = (await pool.query("select updated_at from items where id = $1", [id])).rows[0];
    expect(Date.now() - row.updated_at.getTime()).toBeLessThan(60_000);
  });

  it("RLS enabled and forced on all tables; user_id is NOT NULL on all user tables", async () => {
    const rls = await pool.query(
      "select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity and c.relforcerowsecurity order by relname",
    );
    expect(rls.rows).toEqual(
      [
        "account_deletions",
        "accounts",
        "admin_audit",
        "ai_app_keys",
        "ai_config",
        "ai_settings",
        "ai_spend_ops",
        "character_refs",
        "credit_grants",
        "credit_ops",
        "credit_settings",
        "item_photos",
        "items",
        "locations",
        "suggest_cache",
        "tryon_renders",
        "wear_logs",
      ].map((relname) => ({ relname })),
    );
    const cols = await pool.query(
      "select table_name, data_type, is_nullable from information_schema.columns where table_schema = 'public' and column_name = 'user_id' and table_name not like '%_with_stats' order by table_name",
    );
    expect(cols.rows).toEqual(
      [
        "account_deletions",
        "accounts",
        "ai_settings",
        "credit_grants",
        "credit_ops",
        "item_photos",
        "items",
        "locations",
        "suggest_cache",
        "tryon_renders",
        "wear_logs",
      ].map((table_name) => ({
        table_name,
        data_type: "uuid",
        is_nullable: "NO",
      })),
    );
  });

  it("ai_settings: primary key is (user_id), no id column", async () => {
    const pk = await pool.query(
      "select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indrelid = 'ai_settings'::regclass and i.indisprimary",
    );
    expect(pk.rows).toEqual([{ attname: "user_id" }]);
    const id = await pool.query(
      "select 1 from information_schema.columns where table_name = 'ai_settings' and column_name = 'id'",
    );
    expect(id.rows).toEqual([]);
  });

  it("ai_app_keys: primary key is (provider), check constraint enforces provider allowlist", async () => {
    const pk = await pool.query(
      "select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indrelid = 'ai_app_keys'::regclass and i.indisprimary",
    );
    expect(pk.rows).toEqual([{ attname: "provider" }]);

    for (const p of ["claude", "gemini", "openai"]) {
      await pool.query(
        "insert into ai_app_keys (provider, key_ciphertext, key_hint) values ($1, 'cipher', 'hint')",
        [p],
      );
    }
    await expect(
      pool.query(
        "insert into ai_app_keys (provider, key_ciphertext, key_hint) values ('other', 'cipher', 'hint')",
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  describe("contract (T-019.2)", () => {
    const OTHER = "0190a6f2-7c3e-7b8a-9d4e-aaaaaaaaaaaa";
    const loc = async (user: string, name: string, parent: string | null = null) =>
      (
        await pool.query(
          "insert into locations (user_id, name, parent_id) values ($1, $2, $3) returning id",
          [user, name, parent],
        )
      ).rows[0].id as string;
    const item = async (user: string, location: string | null = null) =>
      (
        await pool.query(
          "insert into items (user_id, name, location_id) values ($1, 'x', $2) returning id",
          [user, location],
        )
      ).rows[0].id as string;

    it("insert without user_id -> 23502 on the four tables", async () => {
      const id = await item(OWNER);
      for (const sql of [
        "insert into locations (name) values ('a')",
        "insert into items (name) values ('a')",
        `insert into item_photos (item_id, storage_path) values ('${id}', 'p')`,
        `insert into wear_logs (item_id, worn_on) values ('${id}', '2026-11-10')`,
      ]) {
        await expect(pool.query(sql), sql).rejects.toMatchObject({ code: "23502" });
      }
    });

    it("same location name for two users is fine; twice for one user -> 23505", async () => {
      await loc(OWNER, "Tủ 1");
      await loc(OTHER, "Tủ 1");
      await expect(loc(OWNER, "Tủ 1")).rejects.toMatchObject({ code: "23505" });
    });

    it("cross-owner references -> 23503", async () => {
      const l = await loc(OWNER, "Tủ 1");
      const i = await item(OWNER);
      await expect(item(OTHER, l)).rejects.toMatchObject({ code: "23503" });
      await expect(loc(OTHER, "con", l)).rejects.toMatchObject({ code: "23503" });
      await expect(
        pool.query(
          "insert into item_photos (user_id, item_id, storage_path) values ($1, $2, 'p')",
          [OTHER, i],
        ),
      ).rejects.toMatchObject({ code: "23503" });
      await expect(
        pool.query(
          "insert into wear_logs (user_id, item_id, worn_on) values ($1, $2, '2026-11-10')",
          [OTHER, i],
        ),
      ).rejects.toMatchObject({ code: "23503" });
    });

    it("deleting a location nulls only the reference columns; deleting an item cascades", async () => {
      const parent = await loc(OWNER, "P");
      const child = await loc(OWNER, "C", parent);
      const i = await item(OWNER, parent);
      await pool.query(
        "insert into wear_logs (user_id, item_id, worn_on) values ($1, $2, '2026-11-10')",
        [OWNER, i],
      );
      await pool.query(
        "insert into item_photos (user_id, item_id, storage_path) values ($1, $2, 'p')",
        [OWNER, i],
      );
      await pool.query("delete from locations where id = $1", [parent]);
      expect(
        (await pool.query("select parent_id, user_id from locations where id = $1", [child]))
          .rows[0],
      ).toEqual({ parent_id: null, user_id: OWNER });
      expect(
        (await pool.query("select location_id, user_id from items where id = $1", [i])).rows[0],
      ).toEqual({ location_id: null, user_id: OWNER });
      await pool.query("delete from items where id = $1", [i]);
      const n = await pool.query(
        "select (select count(*) from wear_logs)::int as w, (select count(*) from item_photos)::int as p",
      );
      expect(n.rows[0]).toEqual({ w: 0, p: 0 });
    });

    it("constraint names", async () => {
      const r = await pool.query(
        "select conname from pg_constraint where connamespace = 'public'::regnamespace and conname = any($1)",
        [
          [
            "locations_user_id_name_key",
            "locations_user_id_id_key",
            "items_user_id_id_key",
            "locations_parent_fk",
            "items_location_fk",
            "item_photos_item_fk",
            "wear_logs_item_fk",
            "locations_name_key",
            "locations_parent_id_fkey",
            "items_location_id_fkey",
            "item_photos_item_id_fkey",
            "wear_logs_item_id_fkey",
          ],
        ],
      );
      expect(r.rows.map((x) => x.conname).sort()).toEqual(
        [
          "locations_user_id_name_key",
          "locations_user_id_id_key",
          "items_user_id_id_key",
          "locations_parent_fk",
          "items_location_fk",
          "item_photos_item_fk",
          "wear_logs_item_fk",
        ].sort(),
      );
    });
  });

  it("ownership indexes exist", async () => {
    const r = await pool.query(
      "select indexname, indexdef from pg_indexes where indexname in ('items_user_created_idx', 'locations_user_sort_idx') order by indexname",
    );
    expect(r.rows.map((x) => x.indexdef.replace(/^.*USING btree /, ""))).toEqual([
      "(user_id, created_at DESC, id)",
      "(user_id, sort_order, name)",
    ]);
  });

  it("migration applies over init data; a storage_path row survives", async () => {
    const tmp = await createTestDb();
    const dir = await mkdtemp(path.join(os.tmpdir(), "tudo-mig-"));
    try {
      const init = "20261110120000_init.sql";
      await copyFile(path.join(realDir, init), path.join(dir, init));
      await runMigrations({ connectionString: tmp.url, dir });
      const c = new pg.Client({ connectionString: tmp.url });
      await c.connect();
      const item = (await c.query("insert into items (name) values ('x') returning id")).rows[0].id;
      await c.query("insert into item_photos (item_id, storage_path) values ($1, 'u/i/a.jpg')", [
        item,
      ]);
      await runMigrations({ connectionString: tmp.url, dir: realDir, ownerSub: OWNER });
      const row = (await c.query("select * from items_with_stats")).rows[0];
      expect(row).toMatchObject({ primary_photo_path: "u/i/a.jpg", user_id: OWNER });
      expect(row.primary_photo_id).toMatch(/^[0-9a-f-]{36}$/);
      await c.end();
    } finally {
      await rm(dir, { recursive: true, force: true });
      await tmp.drop();
    }
  });

  it("category v2 migration: bag->accessory, sport/home->other, rows kept, all 10 ids insertable", async () => {
    const tmp = await createTestDb();
    const dir = await mkdtemp(path.join(os.tmpdir(), "tudo-mig-"));
    try {
      for (const f of ["20261110120000_init.sql", "20261112120000_item_photos_drive.sql"])
        await copyFile(path.join(realDir, f), path.join(dir, f));
      await runMigrations({ connectionString: tmp.url, dir });
      const c = new pg.Client({ connectionString: tmp.url });
      await c.connect();
      const ids: Record<string, string> = {};
      for (const cat of ["bag", "sport", "home", "top", "other"]) {
        ids[cat] = (
          await c.query("insert into items (name, category) values ($1, $2) returning id", [
            cat,
            cat,
          ])
        ).rows[0].id;
      }
      await c.query("insert into wear_logs (item_id, worn_on) values ($1, '2026-11-10')", [
        ids.bag,
      ]);
      await runMigrations({ connectionString: tmp.url, dir: realDir, ownerSub: OWNER });
      const rows = (
        await c.query("select id, name, category, wear_count, user_id from items_with_stats")
      ).rows;
      expect(rows).toHaveLength(5);
      expect(rows.every((r) => r.user_id === OWNER)).toBe(true);
      const by = Object.fromEntries(rows.map((r) => [r.name, r]));
      expect(by.bag).toMatchObject({ id: ids.bag, category: "accessory", wear_count: 1 });
      expect(by.sport.category).toBe("other");
      expect(by.home.category).toBe("other");
      expect(by.top.category).toBe("top");
      expect(by.other.category).toBe("other");
      for (const cat of CATEGORIES)
        await c.query(`insert into items (user_id, name, category) values ('${OWNER}', 'n', $1)`, [
          cat,
        ]);
      await runMigrations({ connectionString: tmp.url, dir: realDir, ownerSub: OWNER }); // second run is a no-op
      expect((await c.query("select 1 from items")).rowCount).toBe(15);
      await c.end();
    } finally {
      await rm(dir, { recursive: true, force: true });
      await tmp.drop();
    }
  });

  it("storage_path nullable; both references null rejected; drive_file_id format and uniqueness", async () => {
    const id = await newItem();
    const ins = (path: string | null, drive: string | null) =>
      pool.query(
        `insert into item_photos (user_id, item_id, storage_path, drive_file_id) values ('${OWNER}', $1, $2, $3)`,
        [id, path, drive],
      );
    await ins(null, "fakefile0000000001");
    await expect(ins(null, null)).rejects.toMatchObject({ code: "23514" });
    await expect(ins(null, "short")).rejects.toMatchObject({ code: "23514" });
    await expect(ins(null, "bad id with spaces!")).rejects.toMatchObject({ code: "23514" });
    await expect(ins(null, "fakefile0000000001")).rejects.toMatchObject({ code: "23505" });
  });

  it("one primary per item; several non-primary photos allowed", async () => {
    const id = await newItem();
    const ins = (drive: string, primary: boolean) =>
      pool.query(
        `insert into item_photos (user_id, item_id, drive_file_id, is_primary) values ('${OWNER}', $1, $2, $3)`,
        [id, drive, primary],
      );
    await ins("fakefile0000000001", true);
    await expect(ins("fakefile0000000002", true)).rejects.toMatchObject({ code: "23505" });
    await ins("fakefile0000000003", false);
    await ins("fakefile0000000004", false);
  });

  it("primary_photo_id: null without photo; primary beats older non-primary; cascades on item delete", async () => {
    const id = await newItem();
    expect((await stats(id)).primary_photo_id).toBeNull();
    await pool.query(
      `insert into item_photos (user_id, item_id, drive_file_id, created_at) values ('${OWNER}', $1, 'fakefile0000000001', now() - interval '2 day')`,
      [id],
    );
    const prim = (
      await pool.query(
        `insert into item_photos (user_id, item_id, drive_file_id, is_primary) values ('${OWNER}', $1, 'fakefile0000000002', true) returning id`,
        [id],
      )
    ).rows[0].id;
    expect((await stats(id)).primary_photo_id).toBe(prim);
    await pool.query("delete from items where id = $1", [id]);
    expect((await pool.query("select count(*)::int as n from item_photos")).rows[0].n).toBe(0);
  });
});
