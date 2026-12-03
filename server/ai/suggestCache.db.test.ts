// @vitest-environment node
// suggest_cache store (F-707.3) against real Postgres, run as the NOSUPERUSER owner role so RLS and FORCE apply.
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool } from "../db.js";
import { runMigrations } from "../migrator.js";
import { OWNER_A, OWNER_B } from "../test/auth.js";
import { createTestDb, dbAvailable, type TestDb } from "../test/pg.js";
import { createSuggestCache } from "./suggestCache.js";

const realDir = path.resolve(import.meta.dirname, "../../db/migrations");
const KEY = {
  day: "2026-11-18",
  fingerprint: "a".repeat(64),
  occasion: "none",
  weatherBucket: "c1h0r0:winter",
};
const R1 = { outfits: [{ itemIds: ["x", "y"], reason: "Một" }] };
const R2 = { outfits: [{ itemIds: ["y", "z"], reason: "Hai" }] };

describe.skipIf(!dbAvailable)("suggest cache store (real Postgres, owner role)", () => {
  let db: TestDb;
  let pool: ReturnType<typeof createPool>;
  let admin: ReturnType<typeof createPool>;
  const cache = () => createSuggestCache(pool);
  const count = async (user?: string) =>
    (
      await admin.query(
        "select count(*)::int as n from suggest_cache where $1::uuid is null or user_id = $1",
        [user ?? null],
      )
    ).rows[0].n as number;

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
    await admin.query("truncate suggest_cache");
  });

  it("get on an empty table -> null; put then get -> the stored body", async () => {
    expect(await cache().get(OWNER_A, KEY)).toBeNull();
    await cache().put(OWNER_A, KEY, R1);
    expect(await cache().get(OWNER_A, KEY)).toEqual(R1);
  });

  it("put on the same key replaces result (one row)", async () => {
    await cache().put(OWNER_A, KEY, R1);
    await cache().put(OWNER_A, KEY, R2);
    expect(await cache().get(OWNER_A, KEY)).toEqual(R2);
    expect(await count()).toBe(1);
  });

  it("each key part (day, fingerprint, occasion, weather_bucket) separates rows", async () => {
    const variants = [
      KEY,
      { ...KEY, day: "2026-11-19" },
      { ...KEY, fingerprint: "b".repeat(64) },
      { ...KEY, occasion: "di_lam" },
      { ...KEY, weatherBucket: "c0h1r0:summer" },
    ];
    for (const [i, k] of variants.entries()) await cache().put(OWNER_A, k, { n: i });
    expect(await count()).toBe(5);
    for (const [i, k] of variants.entries())
      expect(await cache().get(OWNER_A, k)).toEqual({ n: i });
  });

  it("put deletes the caller's rows older than yesterday, keeps yesterday and today, never touches another user's", async () => {
    for (const day of ["2026-11-15", "2026-11-16", "2026-11-17"]) {
      await cache().put(OWNER_A, { ...KEY, day }, R1);
    }
    await cache().put(OWNER_B, { ...KEY, day: "2026-11-10" }, R1);
    await cache().put(OWNER_A, KEY, R2);
    const days = (
      await admin.query(
        "select to_char(day, 'YYYY-MM-DD') as d from suggest_cache where user_id = $1 order by day",
        [OWNER_A],
      )
    ).rows.map((r) => r.d);
    expect(days).toEqual(["2026-11-17", "2026-11-18"]);
    expect(await count(OWNER_B)).toBe(1);
  });

  it("B never reads A's row with an identical key; B's put creates B's own row and leaves A's result unchanged", async () => {
    await cache().put(OWNER_A, KEY, R1);
    expect(await cache().get(OWNER_B, KEY)).toBeNull();
    await cache().put(OWNER_B, KEY, R2);
    expect(await cache().get(OWNER_A, KEY)).toEqual(R1);
    expect(await cache().get(OWNER_B, KEY)).toEqual(R2);
    expect(await count()).toBe(2);
  });
});
