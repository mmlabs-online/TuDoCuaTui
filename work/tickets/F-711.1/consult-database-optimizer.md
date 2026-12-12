# Consult — database-optimizer (F-711.1, read-only, 2026-12-12)

### Findings
1. **D59 (binding, decisions.md line 68), the parts that bind this ticket.**
   - Point 4: cache key = sorted server-computed garment photo hashes + character reference id + style version + model, per user. Renders are tagged `app=tudo-render`, sit outside `item_photos` quotas, and are untouched by the photo sweep. There is no server re-encode.
   - Point 8: at most 4 garment photos per render.
   - Point 6: concurrent requests for the same user and key make exactly one provider call.
   - Point 4 also says a render is deleted when an item or photo in its key is removed.
2. **Closest existing pattern.**
   - `db/migrations/20261201120000_suggest_cache.sql` is the template. It has `user_id uuid not null` with no FK, hex and regex check constraints, a composite PK, `enable` plus `force row level security`, and an `owner_only` policy using `(select app_user_id())` in both `using` and `with check`. Its header carries manual rollback text.
   - The latest migration is 20261207120000, so the new file should sort after it, for example `20261212120000_tryon_renders.sql`.
3. **Migration runner guard.**
   - `server/migrator.js` lines 111-130 hold `RLS_TABLES`, which maps each table to its first migration version. A new table needs an entry there, or the catalog test won't cover it. This is easy to miss: the runner and the catalog tests (`server/schema.db.test.ts`, `server/migrator.db.test.ts`) must change too, not only the SQL.
   - `db/migrations/README.md` rules apply: no begin/commit, no concurrently, and the table is not in backup and restore. Line 27 should name the new table.
4. **There is no content hash for garment photos.**
   - `item_photos` has `id`, `user_id`, `item_id`, `drive_file_id`, `is_primary`, `created_at`. It has no hash column.
   - `server/photos.js` (lines 248, 282-287) mints a new photo uuid on every upload, and a replace deletes the old row and inserts a new one.
   - So the `item_photos.id` uuid already changes when the pixels change. It is a cheap, server-computed stand-in for a hash, with no Drive download. The ticket scope says "garment photo ids", which agrees.
5. **Quotas.**
   - `server/photoQuota.js` and `server/photos.js` (line 209) count only `item_photos` rows for the 500 stored cap. The daily cap is in memory.
   - A separate render table and the `app=tudo-render` tag are therefore outside the quota by construction. The test only needs to assert that the quota queries ignore renders and that renders never write to `item_photos`.
6. **Drive helpers (`server/drive.js`).**
   - `createFile` already takes `appProperties` and `parentId`. It has a hard `MAX_BYTES` of 5 MiB (line 32) with no per-call cap, and it is never retried.
   - `getMedia`, `deleteFile` and `listFiles` exist.
   - `taggedFilesQuery` matches `app='tudo'` exactly (line 87), so `tudo-render` is excluded from the sweep and the relocate script. The sweep-exclusion test belongs to F-711.5.
   - The user subfolder lookup is `userFolderQuery`, and `photos.js` already has the folder resolution to reuse.
7. **`credit_ops.kind` check.** `20261122120000_credit_ledger.sql` line 44 allows only `('photo_fill','suggest','sticker')`. F-711.4 will need a `render` kind and a 13-credit price. That is out of scope here, but the plan should flag it as a follow-up for F-711.4.

### Recommendations
**Schema** (table `tryon_renders`, name at the planner's choice):
- `id uuid pk default gen_random_uuid()`
- `user_id uuid not null`, with no FK, as in suggest_cache
- `cache_key text not null check (cache_key ~ '^[0-9a-f]{64}$')`
- `state text not null check (state in ('pending','ready'))`
- `drive_file_id text` with the same regex as `item_photos`, plus `check ((state='ready') = (drive_file_id is not null))`
- `photo_ids uuid[] not null check (cardinality(photo_ids) between 1 and 4)`, matching D59 point 8
- `character_ref_id text not null check (~ '^[a-z0-9_-]{1,64}$')`
- `style_version int not null`
- `model text not null check (~ '^[a-z0-9._-]{1,64}$')`
- `mime_type text` limited to `image/webp` and `image/jpeg`
- `bytes int`, with `check (bytes is null or bytes between 1 and 409600)` and `check ((state='ready') = (bytes is not null))`
- `created_at` and `updated_at` as timestamptz default now(), plus `ready_at`
- `unique (user_id, cache_key)`, and a partial unique index on `drive_file_id` where it is not null
- `create index on tryon_renders using gin (photo_ids)`, so F-711.5 can find renders by photo (`photo_ids @> array[$1]`) without a seq scan. Every foreign-key-like lookup should be indexed.
- `enable` plus `force row level security` and `create policy owner_only ... for all using/with check (user_id = (select app_user_id()))`, in the same file as the table. Add the manual rollback header (`drop table tryon_renders;`) and say the table is expand-only and not in backup.

**Unique key, one-call dedupe.**
- Make the claim step `insert ... on conflict (user_id, cache_key) do nothing returning *`. An empty result means a row exists, so read it. A `ready` row is a cache hit that costs 0 and makes no provider call. A `pending` row means another request is in flight.
- This is the D59 point 6 single-flight guard. It is atomic and needs no advisory lock.
- Reclaiming a stale `pending` row (crash between claim and finish) needs an `updated_at` age rule. Put that rule in the repo helper and test it.
- A failed provider call should delete its own pending row.

**Size bound, enforced twice.**
- Define one constant `RENDER_MAX_BYTES = 400 * 1024` (the target is about 400 KB). The helper rejects before calling Drive, and the DB `check` backs it up.
- Add a render-specific cap parameter to the Drive helper. Do not raise or reuse the global 5 MiB `MAX_BYTES`.
- 400 KB may be tight for a 1024×1536 medium-quality WebP or JPEG (see Open question 1).

**Drive helpers.** Put them in a new `server/ai/renderStore.js` (or beside `drive.js`), not in `photos.js`.
- Write: `createFile` with `appProperties: { app: "tudo-render", userId, renderId }`, `parentId` set to the user's folder, and the size check first.
- Read: `getMedia` on the row's `drive_file_id`, with ownership checked through the RLS-scoped row.
- Delete: `deleteFile`.
- Order on write: claim the pending row, upload to Drive, then update the row to `ready`.
- If the DB update fails after the upload, delete the Drive file on a best-effort basis. If that delete also fails, the file is an orphan. The existing sweep never lists `tudo-render`, so F-711.5 needs a render sweep or an equivalent cleanup.

**Repo functions** (using `withUser`, like `suggestCache.js`):
- `claim(userId, key, meta)`
- `markReady(userId, id, { driveFileId, bytes, mime })`
- `getByKey(userId, key)`
- `releasePending(userId, id)`
- `listByPhoto(userId, photoId)` and `delete(userId, id)`, as seams for F-711.5

**Tests.**
- Add a `rls.db.test.ts` case in the style of the suggest_cache case: B cannot select A's row, insert for A gives 42501, and update or delete touch 0 rows.
- Add a unique-key test where a second `claim` returns the existing row.
- Add a size-bound test for a 400 KB+1 insert.
- Add the state/drive_file_id consistency check.
- Add `tryon_renders` to `READABLE`, to the truncate list in `rls.db.test.ts`, to `schema.db.test.ts`, and to `RLS_TABLES` in `migrator.js`.
- Add unit tests for the tag/parent/size helper and for the quota (renders do not touch `item_photos` counts).

### Risks
- **Delete cascade vs Drive orphan.** If a child table or FK on photo ids used `on delete cascade`, deleting a photo would silently drop the DB row and orphan the Drive file. An array column cannot carry an FK, so deletion has to be application-driven (F-711.5, which reads `drive_file_id` first). The alternative is a `render_photos(render_id, user_id, photo_id)` child table with a composite FK and no cascade, which gives integrity but is heavier.
- **Photo-id keys miss re-uploads of identical pixels.** Under `photo_ids` a re-upload of identical pixels gets a new id, so it misses the cache and costs credits. This is acceptable and safe, but say so in the plan.
- **Key must be deterministic.** F-711.4 must sort the photo ids, and the character reference id, style version and model are all part of the hash. Document the exact canonical string in the plan so F-711.4 does not diverge.
- **Stuck `pending` rows** block a key forever unless the reclaim rule exists.
- **Backup/restore.** Restore never touches `item_photos`, and the render table must stay out of backup to match suggest_cache. Confirm `server/backup.js` needs no change, because it lists tables explicitly.
- **High path.** `db/migrations/**` and `server/**` are High, so the plan needs Ming's approval before implementation. The migration is not applied to production by this ticket.
- **Preconditions.** The OpenAI key stays unset (D59 point 2), so nothing here can reach OpenAI.

### Open questions
1. Is 400 KB a hard limit or a target? The F-705 spike result should say what the real output size is for `gpt-image-2.6-flare` at 1024×1536 medium. The DB check is hard to relax later, because relaxing needs a new migration. Suggest a looser DB ceiling (for example 1 MiB) and a 400 KB app-level constant that can change without a migration.
2. Should the cache key store the photo uuids (array) only, or also keep a snapshot of the character reference? D59 says the character is app-wide with an id and style version, and F-711.3 has no table yet, so no FK is possible now. Use a plain text id.
3. Table name and the pending reclaim window (suggest 5 minutes of `updated_at`) are for the planner to fix.
4. Does the plan want a `render_photos` child table (stronger integrity, better lookup) or the `uuid[]` plus GIN index (simpler, matches the ticket's "garment photo ids")? I recommend the array plus GIN.
5. Confirm `credit_ops.kind` gets `render` in F-711.4 (a separate High migration), and that nothing here should pre-empt it.

Files read: work/tickets/F-711.1/ticket.md, work/decisions.md (D59), docs/feature-list.md (F-711), db/migrations/20261201120000_suggest_cache.sql, db/migrations/README.md, db/migrations/20261122120000_credit_ledger.sql, db/migrations/20261112120000_item_photos_drive.sql, server/drive.js, server/photoQuota.js, server/migrator.js, server/ai/suggestCache.js, server/rls.db.test.ts. I did not open `docs/data-model.md`, so check it for a table list to update.
