# Consult — software-architect (F-711.1, read-only, 2026-12-12)

D59 is binding. Files read: `server/drive.js`, `server/photos.js`, `server/photo-sweep.js`, `server/photoQuota.js`, `server/db.js`, `server/api.js` (item delete), `db/migrations/20261201120000_suggest_cache.sql`, `db/migrations/20261114200000_row_level_security.sql`, and F-711 in `docs/feature-list.md`.

### Findings
1. **The sweep already skips render files.** `taggedFilesQuery` (`server/drive.js:85-87`) matches `value='tudo'` exactly, and `photo-sweep.js:120` checks `app !== "tudo"`. A file tagged `app=tudo-render` is never listed, so the sweep never deletes it. `photo-relocate.js` uses the same query, so it never touches render files either. The downside: if the server writes a render file to Drive and then fails before saving the row, nothing will ever clean that file up.
2. **Photo quotas only count `item_photos`.** `QUOTA_SQL` (`photos.js:208`) and `storedAllows`/`createPhotoQuota` (`photoQuota.js`) count `item_photos` rows, and the daily counter is reserved only in `handlePhoto`. A render path that never calls these and never inserts into `item_photos` stays outside photo quotas. The AC test can assert exactly that.
3. **`createFile` is generic.** It takes any `mimeType` and `appProperties`, has a 5 MiB hard cap (`MAX_BYTES`, `drive.js:32`), and is never retried (not idempotent). It does not check content. The roughly 400 KB render bound has to sit in a render-specific layer, not in `MAX_BYTES`, which photos also use.
4. **The photo write pattern is the one to copy.** The order is: check quota → `folders.resolve(userId)` (no fallback to the root folder) → `createFile` → DB transaction → on DB failure or a lost race, delete the Drive file (`deleteDriveFiles`) → afterwards, delete the replaced files. Drive error codes map to 503 or 502 (`photos.js:251-260`).
5. **The data-access pattern.** Server modules export `fn(pool, userId, ...)` and do all table access inside `withUser` (`db.js:80`, "the only way to touch user tables"). This sets `app.user_id` for the `owner_only` RLS policy. `suggest_cache` is the closest model for the migration: per-user cache table, `enable` + `force` RLS, `owner_only` using/with check on `(select app_user_id())`, and a manual rollback comment.
6. **Photo ids change on every replace.** `putPhoto` deletes the old `item_photos` rows and inserts a new `randomUUID()` (`photos.js:280-288`). So a photo id always points to the same bytes. But D59(4) says the cache key uses **server-computed garment photo hashes**. Nothing stores a photo hash today: `item_photos` has no hash column, and the server never hashes uploads.
7. **Small doc mismatch.** CLAUDE.md R2/R3/R4 and the risk tiers still say `supabase/migrations/`, the anon key and the `wardrobe` bucket. The real layout is `db/migrations/`, Node API and Drive. The ticket correctly uses `db/migrations/**` and `server/**` as High paths. No action in this ticket; worth a follow-up to fix the doc.

### Recommendations
- **R-A: Split the code into three layers and keep `drive.js` generic** (AC4 and AC5; R7).
  - `server/renderFiles.js` (Drive): exports `RENDER_TAG = "tudo-render"` and `storeRenderFile({ drive, folders, userId, renderId, bytes, mimeType })`. It:
    1. Allows only `image/jpeg` or `image/webp`.
    2. Sniffs magic bytes and checks they match the claimed type (JPEG `FF D8 FF`; WebP `RIFF....WEBP`).
    3. Rejects anything over `RENDER_MAX_BYTES` with its own error code (e.g. `render_too_large`), **before** calling `createFile`.
    4. Writes to the user's folder with `appProperties: { app: "tudo-render", renderId, userId }`.
  - Also in that file: `deleteRenderFiles`, mirroring `deleteDriveFiles`, and optionally `renderFilesQuery(folderId)` for a later render sweep.
  - **No re-encode and no image library (D48).** The size check is only a byte count plus a type check.
  - Do not edit `taggedFilesQuery` or `MAX_BYTES`.
- **R-B: `server/renders.js` is the data-access boundary for F-711.4** (AC2 and AC3). Every function uses `withUser`, and none of them call Drive:
  - `findRender(pool, userId, cacheKey)` → the ready row or null.
  - `claimRender(pool, userId, { cacheKey, photoIds, characterId, styleVersion, model, leaseMs })` → `insert … on conflict (user_id, cache_key) do nothing returning *`. If the insert does nothing, return the existing row, or take over a pending row whose lease has expired (`update … where state='pending' and claim_expires_at < now()`). This one atomic claim is what makes D59(6) work: concurrent requests for the same key, even across processes, make exactly one provider call. An in-memory lock alone is not enough.
  - `completeRender(pool, userId, renderId, { driveFileId, bytes, mimeType })` → moves the row from pending to ready only if it is still pending and owned by the caller.
  - `abandonRender(pool, userId, renderId)` → deletes a pending row after a provider failure.
  - Optionally `rendersUsingPhotos(c, userId, photoIds)` for F-711.5's cascade. Leaving it to F-711.5 is fine.
  - Intended F-711.4 order: `findRender` → credit reserve → `claimRender` → provider call → `storeRenderFile` → `completeRender`. If `completeRender` fails, delete the stored Drive file, as `putPhoto` does.
  - None of this goes into `src/data/WardrobeRepo` yet: there is no client code in this ticket. The client method arrives with F-711.6 (R1).
- **R-C: Schema suggestion** (the planner fixes it; AC1 to AC3 and AC5). Table `renders`:
  - `id uuid pk`, `user_id uuid not null`
  - `cache_key text check (~ '^[0-9a-f]{64}$')` (a sha256 of the canonical key string)
  - `state text check in ('pending','ready')`
  - `drive_file_id text`, `mime_type text check in ('image/jpeg','image/webp')`, `bytes int`
  - `photo_ids uuid[] not null check (cardinality between 1 and 4)` (D59(8)), with a GIN index for F-711.5
  - `character_id text not null`, `style_version int not null`, `model text not null`
  - `claim_expires_at timestamptz`, `created_at`, `updated_at`
  - `unique (user_id, cache_key)`
  - Check: `(state='ready') = (drive_file_id is not null and bytes is not null and mime_type is not null)`
  - Check: `bytes between 1 and <RENDER_MAX_BYTES>`, so the bound is enforced in the DB as well as in code (AC5).
  - RLS `enable` + `force` + `owner_only` in the same file, plus a rollback comment, following `suggest_cache`.
  - No FK from the `photo_ids` array is possible. Deleting a render together with its photos happens in app code in F-711.5, inside the same transaction that deletes the photos, because Drive files must also be deleted. A join table with `on delete cascade` would remove link rows but leave render rows and Drive files behind.
  - Do not add the table to backup/restore, same as `suggest_cache`.
- **R-D: One constant for the size bound.** Export `RENDER_MAX_BYTES` (for example 400 KiB = 409600 bytes, or a slightly larger hard cap; see Risks) from `renderFiles.js`, and write the same literal into the migration's check. Add a test that compares the two values, so they cannot drift apart.
- **R-E: Tests** (R8, AC4).
  - Unit:
    - Tag constant: `taggedFilesQuery(id)` does not match `tudo-render`, and `RENDER_TAG !== "tudo"`.
    - `storeRenderFile` with a fake drive: rejects oversize input, rejects a type mismatch, never calls `createFile` when rejecting, sends the right `appProperties` and parent, and does not touch `photoQuota` or `item_photos`.
  - DB:
    - Cross-user read and write blocked.
    - A second claim for the same key returns the existing row.
    - The size check is rejected by the DB.
    - The ready/pending consistency check holds.

### Risks
- **Orphan render files (High-ish).** The sweep skips `tudo-render` by design. A crash between `createFile` and `completeRender`, or a failed cleanup delete, leaves a file that is never collected. Ways to reduce it: tag files with `renderId`, and add a follow-up "render sweep" that deletes `tudo-render` files whose `renderId` has no ready row and that are older than a grace period. That needs a maintenance read policy like `photo_sweep_read`. Log it as a follow-up; it is not in scope here.
- **Size bound vs. a paid provider call.** If the provider returns more than about 400 KB, rejecting on write means the provider call was already paid. Under D59(6) the user gets a refund, but the spend meter keeps the estimate. A 1024×1536 medium JPEG or WebP can exceed 400 KB unless F-711.2 sets `output_format` and `output_compression`. Use a hard cap with margin (for example 512 KiB) and the 400 KB target as the compression setting, or measure first. Coordinate with F-711.2.
- **Stale pending rows.** Without a lease column, a crash during the provider call blocks that cache key for good. `claim_expires_at` plus a takeover path fixes this.
- **Drive storage growth.** Renders are outside photo quotas, and D59 only limits them through credits (13 per render). Nothing caps the number of rendered files per user. That is acceptable under D59, but worth noting.
- **The "hash" in the cache key.** If F-711.4 hashes photos by downloading them on every request, a cache hit is still free in credits but adds Drive reads and latency.

### Open questions (for Ming or the planner)
1. **Where do photo hashes come from (D59(4))?**
   - (a) Add a `sha256` column to `item_photos`, filled at upload, plus a backfill or hash-on-first-use for existing photos. This is a second table change and edges past this ticket's scope.
   - (b) Hash on demand in F-711.4.
   - (c) Use the immutable photo ids, which give the same result because a replace always creates a new id. This needs a D59 amendment.
   - F-711.1 only needs `cache_key` stored as an opaque sha256, but the choice affects F-711.4's cost.
2. **Size bound:** a hard cap of exactly 400 KB, or a target of about 400 KB with a 512 KiB hard reject? And should both JPEG and WebP be allowed?
3. Should the orphan-render sweep be filed now (for example as F-711.5 scope or a new T-ticket), or is accepting orphans for M4 enough?
4. Does the row need a link to the `credit_ops` idempotency record (for example an `op_id`), or does F-711.4 keep that link only in `credit_ops`?
