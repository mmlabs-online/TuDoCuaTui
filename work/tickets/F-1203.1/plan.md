Status: READY

# Plan — F-1203.1: Admin user list API

## Scope summary
- `docs/feature-list.md` E12, F-1203 (L547-551):
  > **F-1203.1 API:** admin-only, paged list of accounts. With no users table (D50), an account is any user id that has rows in items, photos, locations, credit grants or renders; the plan must say how this is computed without a full scan per request. Per account: the fields under "May see" only, read through aggregate queries (counts and sums), never row contents.
  > **Photo storage:** stored photo count against the 500 cap is available now; photo bytes are not stored (OQ-30).
  > **AC:** non-admin 403; the response schema contains only the allowed fields (a test fails if an item, photo or Drive field appears); reading the list makes no Drive call (unless OQ-30 picks the Drive option); works with 0 accounts and with more than one page.
- E12 privacy boundary (L506-508, D61 / OQ-26):
  > *May see:* an account identifier (OQ-27), first-seen and last-active **date**, counts (items, stored photos against the 500 cap, renders), render storage in bytes, credit balance per bucket and the grant history, welcome-approval state, and whether the AI notices were accepted (yes/no).
  > *May not see:* photo or render contents, thumbnails or Drive links; item names, brands, notes, prices, tags or locations; wear logs; outfit suggestions; AI prompts or outputs. [...] A response from an admin route never contains another user's photo id, Drive file id or item id (test).
- OQ-27 (L583), answered (b) by D61 (`work/decisions.md` L70): "store email and last sign-in date from the token in a new table (**amends D50(1)**, adds personal data)".
- OQ-30 (D61): "photo count against the 500 cap only in v1".
- Ticket scope: "Store email and last sign-in date from the token in a new table on sign-in (migration, RLS)"; "Admin `GET` paged list: identifier, email, first-seen and last-active dates, counts (items, photos vs 500 cap, renders), render bytes, credit balance per bucket, welcome-approval state, AI notices accepted (yes/no)"; "Aggregate queries only; no Drive call." Technical note: "plan must avoid a full scan per request".
- Scope conflicts flagged (feature list vs ticket):
  - "grant history" is in the May-see list but not in the ticket's field list; F-1203.2 owns "account detail shows the same aggregates and the grant history". This plan: buckets only; grant history goes with the detail endpoint in F-1203.2 (see Assumptions A9).
  - "AI notices accepted" has no server-side record (Blocking question Q1).

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Non-admins get 403 (test). | `server/app.test.ts › GET /api/admin/accounts: member token -> 403 forbidden; admin token and owner -> 200` and `server/adminAccountRoutes.test.ts › canAdmin false -> 403, store never called` |
| 2 | The response schema contains only allowed fields; a test fails if an item, photo or Drive field appears. | `server/accounts.test.ts › toAdminAccount keys deep-equal ADMIN_ACCOUNT_FIELDS (top level and credits)` plus `server/accounts.db.test.ts › response never contains seeded item ids, item names, photo ids, Drive file ids, render ids; no key matches the forbidden-key regex` |
| 3 | Email and last sign-in are stored on sign-in and only readable by admins (DB test). | `server/accounts.db.test.ts › touch creates the row ...`, `› withUser (A or B) sees 0 accounts rows, own row included`, `› account-touch sees only the caller's row`, `› photo-sweep / render-sweep / admin-audit / credit-admin see 0 rows`, `› withAccountAdmin sees all rows`; `server/app.db.test.ts › GET /api/auth/me stores the row` |
| 4 | Reading the list makes no Drive call (test). | `server/app.test.ts › GET /api/admin/accounts with a Drive stub whose every method records and throws -> 200, zero Drive calls` (and the handler's context type has no `drive`/`folders`) |
| 5 | Works with 0 accounts and more than one page (test). | `server/accounts.db.test.ts › empty table -> { accounts: [], nextCursor: null }` and `› 3 accounts (two share a date, one never active) at limit 2: page 1 has 2 + cursor, page 2 has 1 + null, no duplicates, no gaps, order as specified` |

Checks: `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`. The `*.db.test.ts` files skip without Postgres (`dbAvailable`): the reviewer must run them with the test database available and say so in review.md.

## Ming verification after merge
- Apply migration `20261214120000_accounts.sql` on the home server (Ming step, normal deploy) and check once: `GET /api/admin/accounts` as owner lists the backfilled existing accounts (email `null`, `lastActiveOn` `null`) and, after Ming opens the app, Ming's own row shows the email and today's UTC+7 date.
- Record in `work/ming-todo.md` (orchestrator): email is now stored personal data (D61); it is not part of backup/restore.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `db/migrations/20261214120000_accounts.sql` | New: table `accounts`, backfill, RLS + policies, `account_admin_read` SELECT policies on 5 tables, 3 indexes | Store email/last sign-in; cross-user aggregates; no full scan | **Yes** |
| `server/db.js` | Add `withAccountTouch(pool, userId, fn)` (RW) and `withAccountAdmin(pool, fn)` (RO) after `withAdminAudit` (L243-260). Do **not** add either to `ADMIN_AUDIT_WRITERS` (L45-50) or `MAINTENANCE_TASKS` (L40) | Transaction contexts for the new policies | **Yes** |
| `server/accounts.js` | New: the only module with `accounts` SQL and the cross-user aggregate SQL. `createAccountStore`, `touch`, `listForAdmin`, `statsFor`, `toAdminAccount`, `ADMIN_ACCOUNT_FIELDS`, `normalizeEmail`, `encodeCursor`/`decodeCursor`, `lockAccount`/`tryLockAccount` | Module boundary (one place to audit the privacy boundary) | **Yes** |
| `server/adminAccountRoutes.js` | New: `handleAdminAccounts` + `parseAccountsQuery` (pattern: `server/ai/adminAuditRoutes.js` L21-52, `server/ai/adminValidate.js` L56-77) | The admin route | **Yes** |
| `server/ai/credits.js` | Export the existing `computeBalance` (L80-113) unchanged (add `export`), so the admin path reuses the user's formula; no behaviour change | No drift between admin and user balance (R5, consult) | **Yes** |
| `server/api.js` | `match()`: add `GET /api/admin/accounts` (near L85-93). `handleApi`: new ctx field `accounts`; dispatch to `handleAdminAccounts` with `{query, userId, isAdmin, ownerSub, accounts, photoCap, id, log}` (no `drive`, no `folders`); `/api/auth/me` branch (L280-281) awaits `accounts.touch(...)` fail-open, then returns `meBody` unchanged | Route + sign-in hook | **Yes** |
| `server/app.js` | New injectable dep `accountStore = pool ? createAccountStore(pool, { now }) : null` (deps L26-65), passed to `handleApi` as `accounts` (L163-190) | Wiring, testability | **Yes** |
| `server/me.js` | L2 comment only: "no DB (D50)" → "body is the token identity; `/me` also records the account row (D61, `server/accounts.js`)" | Comment would be false | **Yes** |
| `server/accounts.test.ts` | New unit tests (pure functions, store with fake client) | R8 | **Yes** (under `server/**`) |
| `server/accounts.db.test.ts` | New DB tests (real Postgres, owner role, as `server/ai/adminAudit.db.test.ts`) | AC 2, 3, 5 | **Yes** |
| `server/adminAccountRoutes.test.ts` | New handler unit tests | AC 1, query validation | **Yes** |
| `server/app.test.ts` | Add route tests (403, no Drive); update `GET /api/auth/me ... no pool call` (L500-510) to inject a stub `accountStore` and assert `touch` was called once with `(SUB, "me@example.com")` and the pool still saw no call; add "touch throws -> /me still 200" | AC 1, 4; existing test would otherwise fail | **Yes** |
| `server/app.db.test.ts` | Add `/api/auth/me` creates/updates the `accounts` row end to end | AC 3 | **Yes** |
| `server/db.test.ts` | Add wrapper tests for `withAccountTouch` / `withAccountAdmin` (begin vs begin read only, set_config values, commit), following the existing wrapper tests | R8 | **Yes** |
| `server/rls.db.test.ts` | Catalog list (L375-387) adds `accounts`; `pg_policies` expectation (L411-600) adds the new policies; maintenance tests that list "every other table" add `accounts` (0 rows) | Catalog test enforces RLS on every table | **Yes** |
| `server/schema.db.test.ts` | RLS list (L250-267) adds `accounts`; `user_id` column list (L272-287) adds `accounts` (uuid, NOT NULL) | Existing schema test | **Yes** |
| `server/migrator.db.test.ts` | Add `ACCOUNTS = "20261214120000_accounts.sql"` to the `beforeCredit` unlink list (L627-657; the new file needs `credit_grants`/`tryon_renders`); add a backfill test | Existing tests would break; backfill must be tested | **Yes** |
| `db/migrations/README.md` | One bullet for the new migration (exception to `owner_only`, policies, backfill, not in backup) after L36 | README rule (L22-27) | **Yes** |
| `docs/data-model.md` | One sentence in the L3 paragraph: `accounts` table, columns, policies, not in backup | Data model doc | No |

No other files. No client (`src/`) change in this ticket.

## Data model / migration
File `db/migrations/20261214120000_accounts.sql` (latest existing is `20261213180000_ai_config_audit.sql` in this worktree; `main` has nothing later than `20261213120000`; no sibling batch worktree has a `20261214*` file). Expand-only: an older image never reads `accounts` or sets `account-*` values.

Header comment: purpose (F-1203.1, D61 amends D50(1)), personal data (email), not part of backup/restore, F-1204.1 deletes the row last, manual rollback:
```
-- drop policy account_admin_read on items; ... (one per table: items, item_photos, tryon_renders, credit_grants, credit_ops)
-- drop index item_photos_user_idx; drop index credit_grants_user_idx;
-- drop table accounts;
```

Table:
| Column | Type | Null | Default / check |
|---|---|---|---|
| `user_id` | `uuid` | not null | primary key (mmlabs `sub`) |
| `email` | `text` | **null** | `check (email is null or (length(email) between 3 and 320 and email !~ '[[:cntrl:]]'))`. Not unique, never used for linking (D50). Null = backfilled, or the token had no email |
| `first_seen_on` | `date` | not null | UTC+7 calendar day |
| `last_active_on` | `date` | **null** | UTC+7 day of the latest `/api/auth/me`; null = backfilled and not seen since |

Order of statements:
1. `create table accounts (...)`.
2. Backfill (README "RLS rules", precedent `20261122120000_credit_ledger.sql` L58-80): `alter table <t> no force row level security` for `items`, `item_photos`, `locations`, `credit_grants`, `tryon_renders`; then
   ```sql
   insert into accounts (user_id, email, first_seen_on, last_active_on)
   select u, null, coalesce(min(at at time zone 'Asia/Ho_Chi_Minh')::date,
                            (now() at time zone 'Asia/Ho_Chi_Minh')::date), null
     from (select user_id, created_at from items
           union all select user_id, created_at from item_photos
           union all select user_id, created_at from locations
           union all select user_id, created_at from credit_grants
           union all select user_id, created_at from tryon_renders
           union all select nullif(current_setting('tudo.owner_sub', true), '')::uuid, null) s(u, at)
    where u is not null
    group by u;
   ```
   then `force row level security` on the same five tables (the runner fails a file that leaves one unforced). Asia/Ho_Chi_Minh is fixed UTC+7 (no DST), same as `vnToday` (`server/validate.js` L63).
3. `alter table accounts enable row level security; alter table accounts force row level security;`
4. Policies on `accounts` (exception to `owner_only`, like `admin_audit`; documented in README):
   - `accounts_touch_select` FOR SELECT `using (current_setting('tudo.maintenance', true) = 'account-touch' and user_id = (select app_user_id()))`
   - `accounts_touch_insert` FOR INSERT `with check (<same>)`
   - `accounts_touch_update` FOR UPDATE `using (<same>) with check (<same>)`
   - `account_admin_read` FOR SELECT `using (current_setting('tudo.maintenance', true) = 'account-admin')`
   - No DELETE policy (F-1204.1 adds its own `account-delete` value).
   - Effect: a normal `withUser` transaction (maintenance `''`) sees 0 rows, own row included, so "only readable by admins" holds for every user route. The touch context (needed because `INSERT ... ON CONFLICT DO UPDATE` checks SELECT policies on the existing row) sees only the caller's row.
5. Cross-user read for aggregates, SELECT only, qual is the setting comparison only (precedent `render_sweep_read`, `20261213120000_render_sweep_read.sql`):
   `create policy account_admin_read on <t> for select using (current_setting('tudo.maintenance', true) = 'account-admin');` for `items`, `item_photos`, `tryon_renders`, `credit_grants`, `credit_ops`. (`credit_grants` keeps `credit_admin_read`; `credit_ops` gets its first admin read.)
6. Indexes (plain `create index`, README forbids `concurrently`; tables are small):
   - `create index accounts_active_idx on accounts ((coalesce(last_active_on, date '0001-01-01')) desc, user_id);` (keyset order)
   - `create index item_photos_user_idx on item_photos (user_id);` (none today: only `item_photos_item_idx`, `item_photos_one_primary`, `item_photos_drive_file_uq`)
   - `create index credit_grants_user_idx on credit_grants (user_id);` (today only partial uniques)
   - `items` (`items_user_created_idx`), `tryon_renders` (`unique (user_id, cache_key)`), `credit_ops` (`unique (user_id, op_key)`) already lead with `user_id`.

Downgrade: manual, in the header (above). Rolling back the image is safe without dropping anything.

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/admin/accounts` | Query: `limit` (integer 1..50, default 20), `cursor` (opaque string from a previous `nextCursor`). Each at most once; any other param → 400 | 200 `AdminAccountPage` (below), `Cache-Control: no-store` (as `sendJson`) | 200; 400 `invalid_input` `{field, reason}` (`unknown`, `duplicate`, `invalid`); 403 `forbidden`; 405 (Allow: GET); 503 `db_unavailable` | Admin or owner (`canAdmin`, D60). Not owner-only. No audit row (read; `AUDITED_ADMIN_ROUTES` lists only writes) |
| GET | `/api/auth/me` | unchanged | unchanged `{ id, email, role }` | unchanged (a failed touch never changes the status) | any signed-in user; **side effect:** `accounts.touch` |

```ts
type AdminAccountPage = { accounts: AdminAccount[]; nextCursor: string | null };
type AdminAccount = {
  userId: string;                 // uuid (mmlabs sub)
  email: string | null;           // as received in the verified token; null = backfilled / no claim
  firstSeenOn: string;            // 'YYYY-MM-DD', UTC+7
  lastActiveOn: string | null;    // 'YYYY-MM-DD', UTC+7; null = not seen since the migration
  itemCount: number;              // count(items)
  photoCount: number;             // count(item_photos), same source as the stored cap (server/photos.js L219)
  photoCap: number | null;        // photoQuota.storedCap(userId): 500, null for the owner (exempt)
  renderCount: number;            // count(tryon_renders where state = 'ready')
  renderBytes: number;            // coalesce(sum(bytes), 0) over the same rows
  credits: { monthly: number; lasting: number; total: number }; // computeBalance, current UTC+7 period
  welcome: "approved" | "pending" | "none"; // welcome grant: approved_at set / null / no row
  aiNoticeAccepted: boolean | null; // always null in this ticket (Q1)
};
```
- Order: `coalesce(last_active_on, '0001-01-01') desc, user_id asc` (most recently active first; never-seen last).
- Cursor: base64url of `<lastActiveOn or empty>|<userId>`; decode is strict (exact format, valid date or empty, valid uuid), otherwise 400 `{field:"cursor", reason:"invalid"}`.
- `monthly` is 0 for a user whose monthly grant row does not exist yet this month (grants are lazy; the admin read never creates grants: it does not call `ledger.balance()` / `ensureGrants`).
- `ADMIN_ACCOUNT_FIELDS` (frozen, exported from `server/accounts.js`) is exactly the keys above, with `credits` as `["monthly","lasting","total"]`. Any later field needs a plan that updates this constant and the allow-list test.

### Contract for later tickets (F-1203.2, F-1204.1, F-1204.2)
- **Registry.** `accounts` is the account registry (one row per user id). Rows appear by backfill (this migration) and by `touch` on `GET /api/auth/me`. Nothing else inserts.
- **`touch(userId, email)`** (`server/accounts.js`) runs in `withAccountTouch(pool, userId)` and:
  1. `select pg_try_advisory_xact_lock(hashtextextended('account:' || $1::text, 0))`; if false, returns `{ status: "skipped" }` without writing (never waits).
  2. One statement, writing **only** `email` and `last_active_on` on conflict (and `first_seen_on` only on insert):
     ```sql
     insert into accounts (user_id, email, first_seen_on, last_active_on) values ($1, $2, $3, $3)
     on conflict (user_id) do update set
       email = coalesce(excluded.email, accounts.email),
       last_active_on = greatest(coalesce(accounts.last_active_on, excluded.last_active_on), excluded.last_active_on)
     where accounts.last_active_on is null or accounts.last_active_on < excluded.last_active_on
        or (excluded.email is not null and accounts.email is distinct from excluded.email)
     ```
     `$3` = `vnToday(now())`; `$2` = `normalizeEmail(email)` (trim; null if not a string, outside 3..320 chars or containing a control char). Same-day repeat = no new tuple. A later migration that adds columns (e.g. F-1204.1's `deletion_scheduled_at`) is never written by `touch`, so `touch` cannot clear a schedule.
  3. Fail-open: any error is caught in `api.js`, logged as `{ event: "account_touch", id, code }` (no user id, no email), and `/me` returns 200 as before.
- **Lock key** `hashtextextended('account:' || user_id::text, 0)` is exported as `lockAccount(client, userId)` (blocking `pg_advisory_xact_lock`) and `tryLockAccount`. **F-1204.1 must hold `lockAccount` in the transaction that deletes the `accounts` row** (and in the scheduling transaction), so a concurrent `touch` either finishes before it or skips. A `touch` after the delete transaction commits recreates the row as a new account (matches OQ-33).
- **Deletion order.** F-1204.1 deletes the `accounts` row **last**, under its own new maintenance value and a DELETE policy in its own migration; this migration adds no delete path.
- **`statsFor(client, userIds)`** (exported, called inside an `account-admin` transaction) returns `Map<userId, {itemCount, photoCount, renderCount, renderBytes, credits, welcome}>` for at most 50 ids; F-1203.2's detail route and F-1204's "what will be removed" preview reuse it and `toAdminAccount`.
- **Detail endpoint (F-1203.2, not built here).** Expected shape: `GET /api/admin/accounts/:userId` → `{ account: AdminAccount, grants: [{ bucket, amount, period, approvedAt, createdAt }] }`, 404 when no `accounts` row; same allow-list test pattern. It is a `server/**` change, so F-1203.2 is High for that part.
- **Sort.** Only last-active order exists. Sorting by credits or storage cannot use a keyset (computed values). F-1203.2 decides: compute over all accounts below a hard cap, or sort client-side within loaded pages (Assumption A8).
- **Typed confirmation (F-1204.2).** Identifier to type = the stored `email` (compare `lower(trim())`) when not null, else the full `userId`. `email` is not unique: the server must resolve the target by `userId` and only check the typed text against that row.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/accounts.test.ts › normalizeEmail: trims; null for non-string, "", >320 chars, control chars; keeps Vietnamese/unicode local part` | Validation edge cases |
| `server/accounts.test.ts › encodeCursor/decodeCursor round-trip incl. null lastActiveOn; reject bad base64, missing "|", bad date (2026-02-30), bad uuid, extra parts` | Cursor parsing |
| `server/accounts.test.ts › toAdminAccount: Object.keys deep-equals ADMIN_ACCOUNT_FIELDS (top level and credits); extra row columns (name, drive_file_id, item_id) are dropped; aiNoticeAccepted is null` | AC 2 |
| `server/accounts.test.ts › welcome state: no row -> none, approved_at null -> pending, set -> approved` | Mapping |
| `server/adminAccountRoutes.test.ts › canAdmin false -> 403 and store not called; POST -> 405; store null -> 503; store throws -> 503 db_unavailable` | AC 1 |
| `server/adminAccountRoutes.test.ts › parseAccountsQuery: default limit 20; limit 0, 51, 1.5, "abc" -> 400 limit invalid; duplicate limit -> 400; unknown param -> 400 unknown; bad cursor -> 400 cursor invalid` | Validation |
| `server/app.test.ts › GET /api/admin/accounts: member token -> 403 forbidden; admin token -> 200; owner -> 200` | AC 1 |
| `server/app.test.ts › GET /api/admin/accounts with a Drive stub that records and throws -> 200 and zero Drive calls` | AC 4 |
| `server/app.test.ts › GET /api/auth/me calls accountStore.touch once with (SUB, email) and returns the unchanged body; touch rejects -> still 200, log has event account_touch with code only (no sub/email in any log line)` | Hook, fail-open, log hygiene |
| `server/db.test.ts › withAccountTouch: begin, set app.user_id=$1 and tudo.maintenance='account-touch', commit; rejects a non-uuid user id before connecting` / `withAccountAdmin: begin read only, tudo.maintenance='account-admin', app.user_id=''` | Wrappers |
| `server/accounts.db.test.ts › touch creates the row (email, first_seen_on = last_active_on = UTC+7 today)` | AC 3 |
| `server/accounts.db.test.ts › touch twice the same day writes no new tuple (xmin unchanged)` | No hot write |
| `server/accounts.db.test.ts › next day updates last_active_on only; first_seen_on unchanged; an earlier clock never moves it back` | Dates |
| `server/accounts.db.test.ts › changed email updates; null email keeps the stored one; backfilled row (email null) gets the email` | Email |
| `server/accounts.db.test.ts › UTC vs UTC+7: now = 2026-12-14T17:30Z stores 2026-12-15` | Domain focus (UTC+7) |
| `server/accounts.db.test.ts › touch writes only email/last_active_on (a column added in-test via alter table ... add column x is untouched)` | Contract for F-1204.1 |
| `server/accounts.db.test.ts › touch while another tx holds lockAccount -> skipped, no write, no wait` | Purge race contract |
| `server/accounts.db.test.ts › only admins read: withUser(A) and withUser(B) see 0 rows (own included); account-touch for A sees only A; photo-sweep, render-sweep, admin-audit, credit-admin, no setting -> 0 rows; withAccountAdmin sees all` | AC 3 |
| `server/accounts.db.test.ts › account-touch as A cannot insert or update B's row (42501 / 0 rows); account-admin cannot insert, update or delete (read-only tx and no policy)` | AC 3 |
| `server/accounts.db.test.ts › empty table -> { accounts: [], nextCursor: null }` | AC 5 |
| `server/accounts.db.test.ts › 3 accounts (two share last_active_on, one null) at limit 2: 2 + cursor, then 1 + null; union equals all 3, no duplicates, order matches spec` | AC 5 |
| `server/accounts.db.test.ts › aggregates: counts items/photos, ready renders only (pending excluded), render bytes sum, owner photoCap null, other users 500; other users' rows not counted` | Correctness |
| `server/accounts.db.test.ts › credits parity: after ledger.balance(u) and a committed op, admin credits equal ledger.balance(u) {monthly, lasting, total}; listing creates no credit_grants rows` | No drift, read never writes |
| `server/accounts.db.test.ts › privacy: seed two users with item names, item ids, photo ids, drive_file_ids, render ids and render drive ids; JSON.stringify(page) contains none of them; no key matches /drive|file|url|thumb|photoId|itemId|name|brand|note|tag|location|prompt/i` | AC 2 |
| `server/app.db.test.ts › GET /api/auth/me stores the accounts row for the token's sub and email; second call same day leaves it unchanged` | AC 3 end to end |
| `server/rls.db.test.ts` (updated) › catalog includes `accounts`; `pg_policies` lists exactly the new policies (cmd, qual, with_check) | RLS catalog |
| `server/schema.db.test.ts` (updated) › `accounts` forced RLS; `user_id` uuid NOT NULL | Schema |
| `server/migrator.db.test.ts › accounts backfill: users with only a location / only an item / only a credit grant / only a render, plus TUDO_OWNER_SUB with no rows, each get one row with email null, last_active_on null, first_seen_on = earliest created_at in UTC+7; all five tables forced afterwards; empty DB -> 0 rows` | Backfill |
| `server/accounts.test.ts › only server/accounts.js imports withAccountTouch / withAccountAdmin (scan server/**/*.js, excluding tests)` | Boundary guard (RLS widening risk) |

## Approach
1. Migration as specified above; run `pnpm test` with Postgres to confirm migrator, RLS and schema tests (update their expectations in the same commit).
2. `server/db.js`: two wrappers via `inTx`:
   - `withAccountTouch(pool, userId, fn)`: validate `userId` like `withUser` (L92-94); setting SQL `"select set_config('app.user_id', $1, true), set_config('tudo.maintenance', 'account-touch', true)"`, read-write.
   - `withAccountAdmin(pool, fn)`: `"select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)"` with `"account-admin"`, read-only. JSDoc: "Only server/accounts.js calls it."
3. `server/ai/credits.js`: `export` on `computeBalance` only.
4. `server/accounts.js`:
   - pure: `normalizeEmail`, `encodeCursor`, `decodeCursor`, `toAdminAccount`, `ADMIN_ACCOUNT_FIELDS`, `welcomeState`.
   - `lockAccount`, `tryLockAccount`.
   - `statsFor(client, ids)`: four grouped queries with `where user_id = any($1::uuid[])` (items count; item_photos count; tryon_renders `count(*)`, `coalesce(sum(bytes),0)` where `state='ready'`; credit_grants welcome `approved_at` where `bucket='welcome'`), then `computeBalance(client, id, vnMonth(now), nowIso)` per id (≤ 50 short indexed queries in the same read-only transaction). Select only counts/sums/`approved_at`/`user_id`: no content column appears in any SQL.
   - `createAccountStore(pool, { now })` → `{ touch(userId, email), listForAdmin({ cursor, limit, photoCap }) }`. `listForAdmin` = one `withAccountAdmin` transaction: page query (`limit + 1` rows on `accounts_active_idx`), `statsFor(page ids)`, map with `toAdminAccount`, `nextCursor` from the last returned row when `limit + 1` rows came back.
   - Cost per request: one index range read of ≤ 51 rows + 4 grouped index lookups + ≤ 50 balance queries. No full scan.
5. `server/adminAccountRoutes.js`: `handleAdminAccounts(req, res, { query, userId, isAdmin, ownerSub, accounts, photoCap, id, log })` mirroring `handleAdminAudit`: re-check `canAdmin` (defence in depth), 405, 503 when no store, `parseAccountsQuery` → 400, `listForAdmin`, `sendJson`. Logs `{ event: "admin_accounts", id, action: "list", code }` only. `photoCap` is `(uid) => photoQuota.storedCap(uid)`.
6. `server/api.js`: match + dispatch (do not pass `drive`/`folders`); in the `/api/auth/me` branch: `if (accounts) await accounts.touch(userId, email).catch((err) => log({ event: "account_touch", id, code: err?.code ?? "error" }));` then the existing `sendJson`.
7. `server/app.js`: `accountStore` dep and wiring. `server/me.js` comment.
8. README bullet and `docs/data-model.md` sentence.
9. Run all checks.

Rules:
- R1: server-only; no client change. R2: the rule text names `supabase/migrations`; the repo uses `db/migrations/` (see CLAUDE.md drift, Assumption A10); the new table has RLS enable + force + policies in the same migration, no applied migration edited, migration applied by Ming. R3: no secret involved. R4 (photos private): no Drive call, no Drive id in responses. R5: balances, counts and bytes computed per request; nothing derived stored (the dates are observations, not derived). R6: no UI copy. R7: only the files above. R8: unit + DB tests listed. R9: no UI change.
- Privacy boundary: one DB role (D24) means the `account-admin` policies let that context read full rows of five tables; isolation is by module (only `accounts.js` uses the wrapper, guard test), read-only transaction, aggregate-only SQL and the allow-list and privacy tests. Security review should check this explicitly.
- Logs: no user id, email or counts in log lines (existing app convention).

## Specialist input used
- **Table name:** adopted architect's `accounts` (it is the registry F-1204.1 and F-1204.2 build on); rejected `user_seen`.
- **Write hook:** adopted architect's `GET /api/auth/me` only (called once per app load by `useAdminRole`); rejected the database-optimizer's per-request hook with an in-process daily gate: it adds a hot-path step to every `/api` request on a 5-connection pool, a per-process cache, and a wider race surface with the F-1204.1 purge. Alternative recorded in Assumption A2.
- **Backfill:** adopted architect's backfill (the feature list defines an account as "any user id that has rows in items, photos, locations, credit grants or renders"); rejected the database-optimizer's "no backfill, accept the gap". Consequence: `email` and `last_active_on` nullable.
- **RLS on `accounts`:** combined both. Adopted the optimizer's "no user read" (every `withUser` transaction sees 0 rows) via a dedicated `account-touch` value; kept the architect's `user_id = app_user_id()` in the touch policies so the touch context only sees and writes the caller's row (required by `ON CONFLICT DO UPDATE`).
- **Cross-user aggregates:** adopted option (a) SELECT-only setting-keyed policies (both consults, `render_sweep_read` precedent); rejected SECURITY DEFINER (one DB role, D24, no extra isolation; README forbids `grant`).
- **Indexes:** `item_photos (user_id)` (both), `credit_grants (user_id)` (architect), keyset index on last-active (architect).
- **Credits:** adopted "reuse `computeBalance`, never call `ledger.balance()`" (both); implemented by exporting `computeBalance` rather than copying SQL, plus a parity test.
- **Paging:** keyset, limit 1..50 default 20, opaque strict cursor, `nextCursor`, no total (architect; matches `/api/admin/audit`). Optimizer's first-seen order and page size 100 rejected for consistency with the existing admin list and with F-1203.2's "sort by last active".
- **Dates:** UTC+7 calendar days (both).
- **Fail-open logging** without id/email (both). **Allow-list constant + key/value privacy test** (both).
- **Detail endpoint:** deferred to F-1203.2 with the contract above (architect).

## Assumptions
- A1. Email is stored as received in the verified token (`identity.js` L141-142 requires `email_verified`), trimmed, not lowercased; comparisons use `lower()`.
- A2. **Sign-in write location (consults disagreed).** Default: `/api/auth/me` only. Last-active can lag for a tab left open for days without reload (token renewal does not call `/me`). Alternative if Ming wants more accurate activity: touch on any authenticated `/api` request with an in-process per-user-per-day gate (database-optimizer). Switching later changes only `api.js`/`app.js`; the table and the `touch` contract stay.
- A3. Backfilled accounts show `email: null` and `lastActiveOn: null` until their next app load; `first_seen_on` for them is the earliest `created_at` of their rows (UTC+7), or the migration day for the owner with no rows.
- A4. Users created between the migration and the new image get a row on their next `/me` (harmless).
- A5. The owner is listed like any account; `photoCap: null` marks the cap exemption. No role column: other admins cannot be identified server-side (the role travels only in their token). **F-1204.2 safeguard "any other admin's account cannot be deleted" needs a source:** recommended for F-1204.1/.2: an expand migration adding e.g. `admin_seen_on date` written by `touch` when the token has the admin role (the contract allows F-1204 to extend `touch`'s column list in its own plan), or a decision that admins are protected only via the owner check.
- A6. `monthly` shows 0 when the month's grant row does not exist yet (lazy grants); documented in the contract.
- A7. Not part of backup/restore (as the credit tables); a restore leaves `accounts` intact (it is not dumped), a fresh DB starts empty and refills from `/me`.
- A8. F-1203.2 "sort by credits or storage" is not in this API; F-1203.2 plans it (all-accounts aggregate under a hard cap, or client-side sort of loaded pages).
- A9. Grant history: not in this ticket (ticket field list); F-1203.2's detail endpoint returns it.
- A10. CLAUDE.md R2/R3/R4 still name Supabase paths; the real migration path is `db/migrations/` and High paths in `loop.config.md` cover `db/migrations/**` and `server/**`. Doc drift is a follow-up, not in this diff.
- A11. Hotspots with sibling tickets of batch 2026-12-14-1 (not yet on the board as IN_PROGRESS/REVIEW/DONE): F-1204.1 will likely edit `server/db.js`, `server/api.js`, `server/app.js`, `server/accounts.js`, `server/rls.db.test.ts`, `server/schema.db.test.ts`, `server/migrator.db.test.ts`, `db/migrations/README.md`; F-1203.2 may edit `server/api.js` and `server/accounts.js` (detail route). Expect rebases; siblings must use migration timestamps later than `20261214120000`.
- A12. The existing test `GET /api/auth/me ... no pool call` (`server/app.test.ts` L500-510) changes meaning: `/me` now writes through the injected store; the test injects a stub store and still asserts no direct pool call.

## Blocking questions
Status stays READY: each question has a default this plan already implements; Ming can change it without replanning the table or contract.
- Q1. **"AI notices accepted (yes/no)" has no server-side record.** The only AI notice acceptance is browser `localStorage` (`src/features/outfits/tryOnPrefs.ts`, key `tu-do-ai-render-notice-v1`, per device), so the server cannot compute it. **Default:** return `aiNoticeAccepted: null` ("unknown") for every account in this ticket and open a follow-up ticket (T-xxx) that records acceptance server-side (e.g. an `ai_notice_accepted_at` per user, written by a new endpoint when the user accepts, plus the client change), after which the field becomes `true/false`. Alternative rejected: deriving it from "has any `outfit_render` credit op" (inaccurate, duplicates `renderCount`). Needs Ming because it narrows a D61 May-see item.
- Q2. **Tell users their email is now stored?** D61 accepts storing it. **Default:** no UI change in this ticket; Ming decides whether privacy/notice copy should mention it (follow-up).
- Q3. **Sign-in hook (A2).** **Default:** `/api/auth/me` only.

## Split proposal
None. Estimate: about 350 lines of production code and SQL plus tests; one implement/review cycle. If the diff runs over, move the backfill test and the boundary guard test into a follow-up commit on the same branch, not out of the ticket.
