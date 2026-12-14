// Test-only fixtures for the account deletion tests (F-1204.1): seeds one user's rows in every user-data table.
import type { Pool } from "pg";

export type Seed = {
  userId: string;
  email: string;
  itemId: string;
  itemName: string;
  photoDriveId: string;
  renderDriveId: string;
  renderId: string;
  locationName: string;
};

export const USER_TABLES = [
  "accounts",
  "items",
  "item_photos",
  "wear_logs",
  "locations",
  "ai_settings",
  "suggest_cache",
  "tryon_renders",
  "credit_grants",
  "credit_ops",
] as const;

const hex = (n: number) => String(n).padStart(64, "0");

/** One account with a row in every user-data table; `n` makes every value distinct. */
export async function seedUser(
  admin: Pool,
  userId: string,
  n: number,
  email = `u${n}@example.com`,
) {
  const itemName = `Secret item ${n}`;
  const locationName = `Secret place ${n}`;
  const photoDriveId = `photoFile${String(n).padStart(8, "0")}`;
  const renderDriveId = `renderFile${String(n).padStart(8, "0")}`;
  await admin.query(
    "insert into accounts (user_id, email, first_seen_on, last_active_on) values ($1, $2, '2026-12-01', '2026-12-10')",
    [userId, email],
  );
  await admin.query("insert into locations (user_id, name) values ($1, $2)", [
    userId,
    locationName,
  ]);
  const item = await admin.query("insert into items (user_id, name) values ($1, $2) returning id", [
    userId,
    itemName,
  ]);
  const itemId = item.rows[0].id as string;
  const photo = await admin.query(
    "insert into item_photos (user_id, item_id, drive_file_id, is_primary) values ($1, $2, $3, true) returning id",
    [userId, itemId, photoDriveId],
  );
  await admin.query(
    "insert into wear_logs (user_id, item_id, worn_on) values ($1, $2, '2026-12-01')",
    [userId, itemId],
  );
  await admin.query(
    "insert into ai_settings (user_id, provider, model) values ($1, 'claude', 'm')",
    [userId],
  );
  await admin.query(
    `insert into suggest_cache (user_id, day, fingerprint, occasion, weather_bucket, result)
     values ($1, '2026-12-01', $2, 'none', 'c1h0r0:winter', '{"outfits":[]}')`,
    [userId, hex(n)],
  );
  const render = await admin.query(
    `insert into tryon_renders (user_id, cache_key, state, photo_ids, character_ref_id, style_version, model,
       drive_file_id, mime_type, bytes, ready_at)
     values ($1, $2, 'ready', array[$3::uuid], 'c1', 1, 'm', $4, 'image/webp', 1000, now()) returning id`,
    [userId, hex(n + 1000), photo.rows[0].id, renderDriveId],
  );
  await admin.query(
    "insert into credit_grants (user_id, bucket, amount, approved_at) values ($1, 'welcome', 300, now())",
    [userId],
  );
  await admin.query(
    `insert into credit_ops (user_id, op_key, kind, credits, monthly_part, lasting_part, period, state, expires_at)
     values ($1, 'k1', 'photo_fill', 1, 1, 0, '2026-12', 'reserved', now() + interval '10 minutes')`,
    [userId],
  );
  return {
    userId,
    email,
    itemId,
    itemName,
    photoDriveId,
    renderDriveId,
    renderId: render.rows[0].id as string,
    locationName,
  } satisfies Seed;
}

/** Row counts of one user in every user-data table. */
export async function rowCounts(admin: Pool, userId: string) {
  const out: Record<string, number> = {};
  for (const t of USER_TABLES) {
    out[t] = (
      await admin.query(`select count(*)::int n from ${t} where user_id = $1`, [userId])
    ).rows[0].n;
  }
  return out;
}
