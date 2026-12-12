Status: READY

# Plan — F-711.1: Render storage: table and Drive files

## Scope summary
- `docs/feature-list.md` F-711 (line 354): "**F-711.1 Render storage:** per-user render table (D32 RLS, owner only) with the cache key, plus Drive storage under its own tag (for example `app=tudo-render`), outside `item_photos` quotas. High (migration)."
- `docs/feature-list.md` F-711 (line 357), the reason key derivation is **not** in this ticket: "**F-711.4 Render route:** builds the cache key, then does a cache lookup, a credit reserve, an in-flight dedupe, one provider call, storage and a commit".
- `work/decisions.md` D59(4): "Cache key = sorted server-computed garment photo hashes + character reference id + style version + model, per user, never shared across users (RLS). A hit costs 0 and makes no provider call. [...] Renders live in the user's own Drive folder under the tag `app=tudo-render`, outside `item_photos` quotas, untouched by the photo sweep, stored compressed with no server re-encode (D48), and deleted when an item or photo in their key is removed."
- D59(6): "concurrent requests for the same user and cache key make exactly one provider call." D59(8): "At most 4 garment photos per render".
- Ticket scope: table with "cache key, state (pending/ready), Drive file id, the garment photo ids, character reference id, style version, model, bytes, timestamps; unique per user + cache key; D32 `owner_only` RLS in the same migration"; Drive write/read helpers under `app=tudo-render`; repo functions for F-711.4.
- `CLAUDE.md` R2 (written for Supabase, applied to `db/migrations/` as `db/migrations/README.md` describes): a new migration file, RLS in the same migration, never edit an applied migration.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Migration creates the render table with RLS enabled and an owner-only policy in the same file; no applied migration is edited (R2/D32). | Read `db/migrations/20261212120000_tryon_renders.sql`. `git diff --stat main -- db/migrations` shows only that new file. `server/rls.db.test.ts` › "catalog: every public base table ... has RLS, FORCE and a policy" and "pg_policies: ..." both list `tryon_renders` with `owner_only`. `server/migrator.db.test.ts` › "a later file that leaves tryon_renders unforced fails the guard and rolls back". |
| 2 | A user cannot read or write another user's render rows (DB test). | `server/rls.db.test.ts` › "tryon renders (F-711.1): B cannot select A's row; insert for A -> 42501; update/delete of A's row touch 0 rows". `server/ai/renders.db.test.ts` › "same cache_key for A and B: separate rows, findRender never returns the other user's row". |
| 3 | `(user, cache_key)` is unique; a second insert for the same key is rejected or returns the existing row (DB test). | `server/ai/renders.db.test.ts` › "second claim for the same key returns the existing row (busy), no new row", "claim on a ready key returns ready", "5 concurrent claims -> exactly one claimed", and "raw duplicate insert -> 23505". |
| 4 | Render files are written with the render tag and are not counted in `item_photos` quotas (test). | `server/ai/renderFiles.test.ts` › "writes to the user's folder with appProperties { app: 'tudo-render', renderId, userId }" and "RENDER_TAG is not matched by taggedFilesQuery". `server/photoQuota.db.test.ts` › "render rows do not count toward the stored cap". |
| 5 | Stored size bound is enforced on write (reject over the plan's limit, target ≤ about 400 KB). | `server/ai/renderFiles.test.ts` › "RENDER_MAX_BYTES + 1 -> render_too_large, createFile never called" and "exactly RENDER_MAX_BYTES is stored". `server/ai/renders.db.test.ts` › "completeRender with bytes > RENDER_MAX_BYTES throws, row stays pending" and "DB check rejects bytes above the ceiling (23514); the ceiling is >= RENDER_MAX_BYTES". |

All via `pnpm test` with the test Postgres available (the `*.db.test.ts` files are skipped without it; the reviewer must confirm they ran, not skipped).

## Ming verification after merge
- Applying the migration on the home server happens through the normal deploy (`migrate` service). Ming's step, not this ticket. After deploy, `\d tryon_renders` shows the table, and the deploy log shows no `row level security not forced` error.
- No user-visible change. The OpenAI shared key stays unset (D59(2)).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `db/migrations/20261212120000_tryon_renders.sql` | **New.** Table, checks, indexes, RLS enable+force, `owner_only` policy, rollback header (see Data model). | AC1–3, AC5 backstop | **Yes** (`db/migrations/**`) |
| `server/migrator.js` (lines 111–130) | Add `const TRYON_RENDERS_VERSION = "20261212120000";` and `tryon_renders: TRYON_RENDERS_VERSION` to `RLS_TABLES`. | The runner's RLS guard must cover the new table | **Yes** (`server/**`) |
| `server/ai/renderFiles.js` | **New.** Drive helpers: `RENDER_TAG`, `RENDER_MAX_BYTES`, `RENDER_MIME_TYPES`, `RenderFileError`, `checkRenderBytes`, `storeRenderFile`, `readRenderFile`, `deleteRenderFiles`. | AC4, AC5 | **Yes** |
| `server/ai/renders.js` | **New.** Data access through `withUser`: `checkRenderMeta` (pure), `findRender`, `claimRender`, `completeRender`, `abandonRender`, `listRendersByPhoto`, `deleteRender`, constants `RENDER_LEASE_MS`, `RENDER_DB_MAX_BYTES`. | AC2, AC3, AC5 | **Yes** |
| `server/ai/renderFiles.test.ts` | **New.** Unit tests (fake drive and folder resolver objects). | R8, AC4, AC5 | **Yes** |
| `server/ai/renders.test.ts` | **New.** Unit tests for `checkRenderMeta`. | R8 | **Yes** |
| `server/ai/renders.db.test.ts` | **New.** Real-Postgres tests, owner role (copy the setup of `server/ai/suggestCache.db.test.ts` lines 1–50). | AC2, AC3, AC5 | **Yes** |
| `server/rls.db.test.ts` | Add `tryon_renders` to `READABLE` (line 24), the truncate list (line 52), a seed row per user in `beforeEach` (after line 86), a new isolation case after line 294, the catalog list (lines 325–332) and `row("tryon_renders")` in the pg_policies list (after line 477). Check the maintenance test (lines 482+) still holds: `tryon_renders` must return 0 rows under `withMaintenance`; add it to that loop. | AC1, AC2 | **Yes** |
| `server/schema.db.test.ts` (lines 250–283) | Add `tryon_renders` to the RLS-forced list and to the `user_id uuid NOT NULL` list (both sorted). | Existing catalog test fails otherwise | **Yes** |
| `server/migrator.db.test.ts` (lines 615–787) | Add `const TRYON = "20261212120000_tryon_renders.sql"`. Unlink it in `beforeCredit` (after line 639), because otherwise it would run with the credit tables missing and the guard would fail. Copy it back in the "credit_ops unforced" test (after line 732). Add it to the `forced` lists at lines 694–704. Add a guard test copied from lines 772–786. | AC1 | **Yes** |
| `server/photoQuota.db.test.ts` | Add `tryon_renders` to the `beforeEach` truncate (line 118) and add one test: "render rows do not count toward the stored cap". | AC4 | **Yes** |
| `db/migrations/README.md` (line 27) | Name `tryon_renders` (F-711.1, per-user `owner_only`) among the tables that are not part of backup and restore. | Keep the migration rules doc true | **Yes** (`db/migrations/**`, doc only) |
| `docs/data-model.md` (line 3) | Append one sentence describing `tryon_renders`. | The data-model doc lists every table | No |

Not touched (by design): `server/drive.js` (`MAX_BYTES`, `taggedFilesQuery` unchanged), `server/photos.js`, `server/photoQuota.js`, `server/photo-sweep.js`, `server/backup.js` (it lists its tables explicitly, so the new table stays out of backup), `src/**` (no client code until F-711.6, R1).

## Data model / migration
File `db/migrations/20261212120000_tryon_renders.sql`. It sorts after the latest file, `20261207120000`. No `begin`/`commit`, no `concurrently`, no `create extension` (README rules). `gen_random_uuid()` is already used in `20261110120000_init.sql` and `20261122120000_credit_ledger.sql`.

Header comment, in the `suggest_cache` style:
- F-711.1: per-user try-on renders (D59(4)). The cache key is an opaque sha256 hex, built by F-711.4. The table never stores pixels, only the Drive file id.
- `photo_ids` are the `item_photos` ids that went into the render. Use: F-711.5 deletes renders when a photo or item is removed. There is no FK because an array cannot have one, and deletion has to go through the app because the Drive file must also be deleted.
- Expand-only. Not part of backup and restore.
- `Manual rollback (never run automatically): drop table tryon_renders;`

```sql
create table tryon_renders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  cache_key text not null check (cache_key ~ '^[0-9a-f]{64}$'),
  state text not null check (state in ('pending', 'ready')),
  photo_ids uuid[] not null check (cardinality(photo_ids) between 1 and 4 and array_position(photo_ids, null) is null),
  character_ref_id text not null check (character_ref_id ~ '^[a-z0-9_-]{1,64}$'),
  style_version integer not null check (style_version between 1 and 1000000),
  model text not null check (model ~ '^[a-z0-9._-]{1,64}$'),
  drive_file_id text check (drive_file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  mime_type text check (mime_type in ('image/webp', 'image/jpeg')),
  bytes integer check (bytes between 1 and 1048576),
  claim_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ready_at timestamptz,
  unique (user_id, cache_key),
  check (
    (state = 'ready'   and drive_file_id is not null and mime_type is not null and bytes is not null
                       and ready_at is not null and claim_expires_at is null)
    or
    (state = 'pending' and drive_file_id is null and mime_type is null and bytes is null
                       and ready_at is null and claim_expires_at is not null)
  )
);
create unique index tryon_renders_drive_file_id on tryon_renders (drive_file_id) where drive_file_id is not null;
create index tryon_renders_photo_ids on tryon_renders using gin (photo_ids);

alter table tryon_renders enable row level security;
alter table tryon_renders force row level security;
create policy owner_only on tryon_renders for all
  using (user_id = (select app_user_id()))
  with check (user_id = (select app_user_id()));
```

- `user_id` has no FK, the same as `suggest_cache`.
- `bytes` DB ceiling: 1 MiB (`RENDER_DB_MAX_BYTES = 1048576` in `renders.js`). It is a backstop. The enforced limit is the app constant `RENDER_MAX_BYTES = 409600` (400 KiB) in `renderFiles.js`, so the target can be tuned after F-711.2 measures real output without a new migration. A test asserts `RENDER_MAX_BYTES <= RENDER_DB_MAX_BYTES` and that the DB constraint text contains `1048576`.
- Downgrade: the manual `drop table tryon_renders;` in the header. Expand-only, so the previous image ignores the table.

## API contract
None. No endpoint in this ticket. The route is F-711.4 and serving is F-711.5.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/renderFiles.test.ts` › "RENDER_TAG is 'tudo-render', differs from 'tudo', and taggedFilesQuery(root) does not match it" (assert the query string contains `value='tudo' }` and not `tudo-render`) | AC4, sweep untouched |
| › "writes to the user's folder with appProperties { app: 'tudo-render', renderId, userId }, name `<renderId>.webp` / `.jpg`, parentId = folders.resolve(userId)" | AC4 |
| › "returns { driveFileId, bytes, mimeType } from createFile" | contract for F-711.4 |
| › "RENDER_MAX_BYTES + 1 -> RenderFileError render_too_large; folders.resolve and createFile never called" | AC5 |
| › "exactly RENDER_MAX_BYTES (valid WebP header) is stored" | AC5 boundary |
| › "empty bytes -> render_bad_type; createFile never called" | edge: empty |
| › "claimed image/webp with JPEG magic (and the reverse) -> render_bad_type" | type sniff |
| › "image/png or any other mime -> render_bad_type" | allowlist |
| › "non-uuid userId or renderId -> render_bad_input before any Drive call" | input validation |
| › "drive_not_found from createFile calls folders.forget(userId) and rethrows" | mirrors `photos.js:254` |
| › "readRenderFile passes the id and signal to drive.getMedia" | read helper |
| › "deleteRenderFiles: a failing delete logs { event: 'render_orphan', renderId, code } and continues; never logs the Drive id" | cleanup helper |
| `server/ai/renders.test.ts` › "checkRenderMeta accepts 1–4 distinct uuids, hex64 key, valid character/style/model" | R8 pure validation |
| › "rejects 0 or 5 photo ids, duplicate ids, non-uuid id, upper-case or short key, style 0, model with spaces, empty character id" | edges |
| `server/ai/renders.db.test.ts` › "claim on a new key -> { status: 'claimed', row } with state pending and claim_expires_at ≈ now + lease" | AC3 |
| › "second claim for the same key returns the existing row (busy), no new row" | AC3 |
| › "claim on a ready key returns { status: 'ready' } and the row" | AC3, cache hit |
| › "5 concurrent claims for one key -> exactly one 'claimed', the rest 'busy', one row" | D59(6) |
| › "raw duplicate insert (admin pool) -> 23505" | AC3 constraint |
| › "expired pending row: claim deletes it and returns 'claimed' with a new id; completeRender with the old id returns null" | stale lease, fencing |
| › "completeRender moves pending -> ready (drive_file_id, bytes, mime_type, ready_at set, claim_expires_at null); findRender returns it" | write path |
| › "completeRender on a ready row or another user's id returns null and changes nothing" | owner + state guard |
| › "completeRender with bytes > RENDER_MAX_BYTES throws render_too_large, row stays pending" | AC5 (repo layer) |
| › "abandonRender deletes only a pending row; on a ready row it deletes nothing" | failure path |
| › "findRender returns null for a pending row" | only ready rows are hits |
| › "same cache_key for A and B: separate rows, findRender never returns the other user's row" | AC2, no mixing (D59(4)) |
| › "listRendersByPhoto returns the caller's rows containing that photo id; deleteRender returns the deleted row's drive_file_id" | F-711.5 seams |
| › "DB check rejects bytes above the ceiling (23514); RENDER_MAX_BYTES <= RENDER_DB_MAX_BYTES and pg_get_constraintdef contains 1048576" | AC5 backstop, constant parity |
| › "DB check rejects ready without drive_file_id, pending with drive_file_id, 0 or 5 photo ids, a null element in photo_ids (23514)" | integrity |
| `server/rls.db.test.ts` › "tryon renders (F-711.1): B cannot select A's row; insert for A -> 42501; update/delete of A's row touch 0 rows" (+ list updates) | AC1, AC2 |
| `server/migrator.db.test.ts` › "a later file that leaves tryon_renders unforced fails the guard and rolls back" (+ list updates) | AC1 |
| `server/photoQuota.db.test.ts` › "render rows do not count toward the stored cap": `storedMax: 1`, insert 3 ready `tryon_renders` rows for A through the admin pool, then a photo PUT on A's item returns 200 | AC4 |

Domain-focus edges covered: empty and null fields (empty bytes, null array element, pending/ready nulls), partial failures (expired claims, a failed Drive delete). UTC vs UTC+7 does not apply here: the lease uses DB `now()`, and no day bucket is involved.

## Approach
1. **Migration** as in Data model. Add the `RLS_TABLES` entry in `server/migrator.js`. Update `schema.db.test.ts`, `rls.db.test.ts` and `migrator.db.test.ts` (lists, seed, `beforeCredit` unlink, guard case). R2/D32 are met in the same file.
2. **`server/ai/renderFiles.js`** (`// @ts-check`, JSDoc types like the neighbouring files):
   - `export const RENDER_TAG = "tudo-render"`, `export const RENDER_MAX_BYTES = 400 * 1024`, `export const RENDER_MIME_TYPES = ["image/webp", "image/jpeg"]`, `export class RenderFileError extends Error { code }`.
   - `checkRenderBytes(bytes, mimeType)`, pure:
     - Reject a mime type that is not in the allowlist: `render_bad_type`.
     - Reject `byteLength === 0`: `render_bad_type`.
     - Reject `byteLength > RENDER_MAX_BYTES`: `render_too_large`.
     - Check magic bytes. JPEG is `FF D8 FF`. WebP is `RIFF` at 0–3 and `WEBP` at 8–11. A mismatch is `render_bad_type`.
     - No decoding and no image library (D48).
   - `storeRenderFile({ drive, folders, userId, renderId, bytes, mimeType })`:
     1. Validate uuids with `isUuid` from `server/validate.js`.
     2. Call `checkRenderBytes`.
     3. `folderId = await folders.resolve(userId)`. No root fallback, the same as `photos.js:241-242`.
     4. Call `drive.createFile({ name: \`${renderId}.${ext}\`, mimeType, bytes, parentId: folderId, appProperties: { app: RENDER_TAG, renderId, userId } })`.
     5. On `drive_not_found`, call `folders.forget(userId)` and rethrow.
     6. Return `{ driveFileId, bytes: bytes.byteLength, mimeType }`.
   - `readRenderFile(drive, driveFileId, { signal })` returns `drive.getMedia(driveFileId, { signal })`.
   - `deleteRenderFiles(drive, renders, log)` mirrors `deleteDriveFiles` (`photos.js:82-92`), logs `render_orphan` with `renderId` and `code` only, and is best-effort.
   - Drive errors stay `DriveError`. Mapping them to HTTP codes is F-711.4's job.
3. **`server/ai/renders.js`**: every function is `fn(pool, userId, ...)` inside `withUser` (`db.js:80`) and also has `user_id = $1` in its SQL, the same as `suggestCache.js`. No Drive calls.
   - `checkRenderMeta({ cacheKey, photoIds, characterRefId, styleVersion, model })`, pure. It throws `RenderFileError("render_bad_input")` and mirrors the DB checks, plus distinct photo ids.
   - `findRender(pool, userId, cacheKey)` → ready row or null (`readOnly: true`).
   - `claimRender(pool, userId, meta, { leaseMs = RENDER_LEASE_MS })`, with `RENDER_LEASE_MS = 5 * 60_000`. All in one `withUser` transaction:
     - (a) `delete from tryon_renders where user_id=$1 and cache_key=$2 and state='pending' and claim_expires_at < now()`
     - (b) `insert ... values (..., 'pending', ..., now() + $n * interval '1 millisecond') on conflict (user_id, cache_key) do nothing returning *`
     - (c) if (b) returned no row, `select * ... where user_id=$1 and cache_key=$2`.
     - Return `{ status: 'claimed' | 'ready' | 'busy', row }`.
     - The unique constraint is the single-flight guard across processes (D59(6)). A takeover gets a new `id`, so a late `completeRender` from the stale holder matches nothing (fencing).
   - `completeRender(pool, userId, renderId, { driveFileId, bytes, mimeType })`:
     - Rejects `bytes > RENDER_MAX_BYTES` or a bad mime type before SQL.
     - `update ... set state='ready', drive_file_id, mime_type, bytes, ready_at=now(), updated_at=now(), claim_expires_at=null where id=$ and user_id=$ and state='pending' returning *`.
     - Returns the row or null. On null, F-711.4 deletes its uploaded file.
   - `abandonRender(pool, userId, renderId)` → `delete ... where id and user_id and state='pending'`. Returns a boolean.
   - `listRendersByPhoto(pool, userId, photoId)` → `select id, drive_file_id from tryon_renders where user_id=$1 and photo_ids @> array[$2::uuid]`. Seam for F-711.5.
   - `deleteRender(pool, userId, renderId)` → `delete ... returning id, drive_file_id`. Seam for F-711.5.
   - Nothing logs cache keys, photo ids or Drive ids.
   - Intended F-711.4 order, documented in the module header (not implemented here): `findRender` → credit reserve → `claimRender` → provider → `storeRenderFile` → `completeRender` (on null or throw, call `deleteRenderFiles`). On provider failure: `abandonRender` plus a refund.
4. **Docs**: `db/migrations/README.md` line 27 and `docs/data-model.md` line 3.
5. Run the checks: `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `pnpm test` (with the test DB, and confirm the `*.db.test.ts` files ran), `pnpm build`.

Rules:
- R1: no client change.
- R2/D32: RLS lives in the migration. Applying it is Ming's step.
- R3: no secret involved. The OpenAI key stays unset.
- R4 in its Drive form: files go only in the caller's own folder (via `folders.resolve(userId)`) and are read only through a row the caller owns under RLS.
- R5: nothing derived is stored.
- R7: follow-ups below.
- R8: unit and DB tests listed above.
- D48: no re-encode.

## Specialist input used
- **database-optimizer** adopted:
  - Schema shape: hex key check, `photo_ids uuid[]` with cardinality 1–4 and a GIN index, state/drive-file consistency check, partial unique index on `drive_file_id`.
  - `insert ... on conflict do nothing` as the single-flight claim.
  - Pending reclaim after 5 minutes.
  - The `RLS_TABLES` entry plus updates to the catalog and RLS tests.
  - Keeping the table out of backup and restore.
  - Not reusing the 5 MiB `MAX_BYTES`.
  - A looser DB ceiling (1 MiB) with a 400 KiB app constant (their Open question 1).
  - `credit_ops.kind` gets `render` in F-711.4, as a follow-up and not here.
- **database-optimizer** changed: the reclaim uses `claim_expires_at` instead of an `updated_at` age, so the lease is explicit in the row.
- **software-architect** adopted:
  - Three layers: `drive.js` stays generic, a render file module, and a render data module.
  - Magic-byte sniff and mime allowlist.
  - Size rejection before `createFile`.
  - `claim_expires_at` lease with takeover.
  - The `completeRender` state guard.
  - Folder resolution copied from `putPhoto`.
  - No `WardrobeRepo` change.
  - A constant parity test.
- **software-architect** changed:
  - Files go under `server/ai/` beside `suggestCache.js` instead of the `server/` root.
  - Table name `tryon_renders` (clearer than `renders`).
  - A takeover deletes the expired row and inserts a new one (new id = fence) instead of updating in place.
- **Both** flag the D59(4) "photo hashes" mismatch. Handled as Assumption A1 below. This plan does not decide it and does not diverge from D59.
- Not adopted: a `render_photos` child table (heavier, and `on delete cascade` would orphan Drive files). An `op_id` link to `credit_ops` (architect Open question 4) is left to F-711.4, which can add a column in its own migration if it needs one.

## Assumptions
- **A1 (for Ming, D59(4), not blocking this ticket).** D59(4) says the cache key uses "server-computed garment photo hashes", but no photo hash exists today: `item_photos` has no hash column, and the server never hashes uploads. `item_photos.id` is a fresh `randomUUID()` on every upload or replace (`server/photos.js:236`, `280-288`), so an id always points to the same bytes. The feature list gives key building to F-711.4 (line 357), so **this plan does not build or define the key**. `cache_key` is stored as an opaque sha256 hex and works with any choice. `photo_ids` is stored because the ticket scope names it and F-711.5 needs it for D59(4)'s delete rule, whichever key inputs are chosen. **Before F-711.4 is planned, Ming should choose one:**
  - (a) Add a `sha256` column to `item_photos`, filled at upload, with a backfill. This needs a new High migration ticket.
  - (b) Hash on demand in F-711.4: a Drive download per photo on every request, even on a cache hit.
  - (c) Use the immutable photo ids as the key input. This amends D59(4). Same caching effect, except that a re-upload of identical pixels misses the cache and costs 13 credits.

  Proposed default for F-711.4: (c), recorded as a D59 amendment. Until Ming answers, nothing in this ticket depends on it.
- **A2.** The enforced size limit is `RENDER_MAX_BYTES = 400 KiB` in code. The DB backstop is 1 MiB, so the target can change without a migration. F-705 measured PNG outputs of about 1.7 MB (`work/tickets/F-705/result.md:114`), so F-711.2 must request WebP/JPEG with compression to fit. If real outputs exceed 400 KiB, raising the constant up to 1 MiB is a code-only change. Only WebP and JPEG are accepted. PNG is refused.
- **A3.** Pending lease = 5 minutes. That is well above the expected provider time (6.6–9.4 s in F-705) plus the Drive upload timeout (30 s), so a live request is never taken over, and a crashed one blocks its key for at most 5 minutes.
- **A4.** `character_ref_id` is plain text with no FK, because F-711.3 has no table yet. `style_version` is an integer ≥ 1. `model` is a lowercase model id such as `gpt-image-2.6-flare`.
- **A5.** Item deletion: F-711.5 collects the item's photo ids before deleting, so storing `photo_ids` alone (no item ids) is enough for D59(4)'s "item or photo removed" rule.
- **Hotspots.** No other ticket is `IN_PROGRESS`, `REVIEW` or `DONE` on the board. `server/rls.db.test.ts`, `server/schema.db.test.ts`, `server/migrator.db.test.ts` and `server/migrator.js` are shared catalog files that every migration ticket edits. F-711.4 (the `credit_ops.kind` migration) will touch them next, so expect a rebase if they run in parallel. `server/drive.js` (the ticket's named hotspot) is **not** edited.
- **Size.** About 330 lines of production code plus migration and docs, and about 450 lines of tests. That is above the ~400-line guide, but the work is one cohesive storage layer with no endpoint, and splitting the migration from its repo would leave an untested table. No split proposed.
- **Follow-ups (not in this diff, R7):**
  - (1) F-711.4: add `render` to the `credit_ops.kind` check (`20261122120000_credit_ledger.sql:44`) and the 13-credit price, in a new migration.
  - (2) F-711.5: a render sweep for orphan `tudo-render` files whose `renderId` has no ready row (the photo sweep never lists them). It needs a maintenance read policy.
  - (3) CLAUDE.md R2/R3/R4 and the risk tiers still name `supabase/migrations/`, the anon key and the `wardrobe` bucket. The doc needs a fix (Ming / kit decision).
  - (4) Ming answers A1 before F-711.4.

## Blocking questions
None. The D59(4) hash question (A1) does not change this ticket's schema or code. It must be answered before F-711.4 is planned.

## Split proposal
None.
