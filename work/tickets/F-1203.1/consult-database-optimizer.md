# Consult — database-optimizer (F-1203.1)

## Findings (F-1203.1, consult: database)

Facts from the repo:
- There is no users table (D50(1)). D61 OQ-27(b) amends that: email and last sign-in come from the token into a new table. Per-user rows are keyed by `user_id uuid` (the mmlabs `sub`).
- Auth runs on every `/api/*` request (`server/app.js` ~L154, `auth.authenticate`). It returns `userId`, `email`, `isAdmin`. So "write on sign-in" has no sign-in event on the server. The first authenticated request after a token is the hook.
- The pool is small: `max: 5`, `statement_timeout: 5000`. Every DB access is `inTx` (`withUser`, or a `with<Task>` wrapper that sets `tudo.maintenance` and blanks `app.user_id`). Admin wrappers follow one pattern: `withCharacterAdmin`, `withAdminAudit` (read-only), `withCreditAdmin`, `withAiConfigAdmin`.
- Policy pattern: `enable` and `force` RLS, and `current_setting('tudo.maintenance', true) = '<task>'`. The README says a new table must have `enable`, `force` and policies in the same migration, and a catalog test enforces this. A user-keyed table gets `owner_only` unless it is documented as an exception, as `admin_audit` and `credit_settings` are.
- Existing sources for the aggregates:
  - `items`: index `items_user_created_idx (user_id, created_at, id)`.
  - `item_photos`: has `user_id` after T-019, but I saw no index on `user_id` alone (only `item_id`). Verify before relying on it.
  - `tryon_renders`: `unique (user_id, cache_key)`, so the leading column `user_id` is indexed. `bytes` is present for `state = 'ready'`.
  - `credit_grants`: unique partial indexes on `(user_id)` for welcome and `(user_id, period)` for monthly. `approved_at` holds the welcome-approval state.
  - `credit_ops`: unique `(user_id, op_key)`.
- Balance per bucket is computed, never stored (R5). `server/ai/credits.js` has the existing balance logic. Reuse its definition (monthly vs lasting parts, reserved ops) instead of re-deriving it in SQL, or the admin number will drift from the user's number.
- I found no server-side store for "AI notice accepted". `grep -i notice` in `server/` and `db/migrations/` returns nothing. It is probably client-side, per device (D59(7), OQ-22 "saved per device"). See Open questions.

## Recommendations

1. **New table `user_seen`** (migration `2026121xxxxxxx_user_seen.sql`, expand-only):
   `user_id uuid primary key, email text not null check (length(email) between 3 and 320), first_seen_at timestamptz not null default now(), last_seen_on date not null, updated_at timestamptz not null default now()`.
   - Store the last-active **date** (UTC+7 calendar day, matching the credit periods), not a timestamp. The feature list says "date", and a date makes the cheap write below possible.
   - Keep `first_seen_at` as a date too if you want to match the "first-seen date" wording. A `date` default of `current_date` is fine.
   - Add `create index user_seen_email_idx on user_seen (lower(email))` only if the UI searches by email. Skip it in v1.
   - Header: not part of backup/restore, expand-only (an older image ignores it), manual rollback `drop table user_seen;`. F-1204.1 (deletion) must delete the row. Note that in the F-1204 ticket.

2. **RLS: admin-only, no user policy.**
   - `enable` and `force` RLS.
   - `user_seen_read` FOR SELECT `using (current_setting('tudo.maintenance', true) = 'user-admin')`. Use a new value such as `user-admin`, read-only. Do not reuse `admin-audit`, to keep least privilege.
   - `user_seen_upsert` FOR INSERT `with check (current_setting('tudo.maintenance', true) = 'user-seen')`, plus FOR UPDATE with the same `using` and `with check`. This is a separate writer value, so the sign-in path cannot read anyone's email.
   - Add no delete policy now. The deletion engine adds `user-seen` or its own value later.
   - Document in the README that this table is an exception to `owner_only`, like `admin_audit`. Check the catalog test (`owner_only` requirement) and update its allow-list for app-wide/admin tables.
   - Do not use `owner_only` with `app_user_id()`: a user must not read their own row through the app, so there is no leak path. The acceptance test "only readable by admins" is then: as `withUser` for any user it returns 0 rows, and as `user-seen` (writer) a select returns 0 rows too. Only the `user-admin` read wrapper sees rows.
   - Add `withUserSeen(pool, fn)` (read-write, value `user-seen`) and `withUserAdmin(pool, fn)` (read-only, `user-admin`) in `server/db.js` next to `withAdminAudit`. Keep `inTx` unchanged.

3. **Cheap sign-in write.** On `/api/*` after `authenticate` OK, do an in-process check first and touch the DB at most once per user per UTC+7 day per process:
   - A `Map<userId, 'YYYY-MM-DD'>` (bounded, e.g. 5000 entries, evict oldest). If the stored day equals today, do nothing (no DB call, no pool use).
   - Otherwise run one statement via `withUserSeen`:
     `insert into user_seen (user_id, email, last_seen_on) values ($1,$2,$3) on conflict (user_id) do update set email = excluded.email, last_seen_on = excluded.last_seen_on, updated_at = now() where user_seen.last_seen_on is distinct from excluded.last_seen_on or user_seen.email is distinct from excluded.email`.
   - The `where` makes unchanged rows a no-op with no new tuple version and no WAL. After a restart, the first request of each user does one cheap no-op upsert.
   - Fire after the response is decided, or make it fail-open: a failed or slow write must never turn a request into an error. Log `user_seen_failed` with the code only (no email in logs). Use a short timeout so it cannot hold one of the 5 pool connections.
   - If the token has no email (`email: null`), skip the write and keep the old email. Validate the length and strip control characters before storing.
   - Alternatively write only on `GET /api/auth/me`, which the client calls at sign-in. That is cheaper still, but a user with a long-lived tab would not refresh the date. The per-day in-process write on any `/api` request is better. Pick the `/api` hook and keep `/auth/me` as part of it.

4. **Paged list without a full scan per request.**
   - Page over `user_seen` with keyset pagination: `where (first_seen_at, user_id) > ($cursor)` order by `(first_seen_at, user_id)` with limit N+1. Stable under inserts. Cap the page size (default 25, max 100). An offset would also work at this scale, but keyset is stable. The cursor is opaque base64 of two values, validated.
   - Order key: add `create index user_seen_first_seen_idx on user_seen (first_seen_at, user_id)`. For "last active" ordering, add `(last_seen_on desc, user_id)` only if the UI needs it.
   - Aggregates are computed **only for the page's user ids** (at most 100), via correlated or lateral subqueries or grouped queries with `where user_id = any($1::uuid[])`. This is index-driven by the `user_id` indexes, never a table scan:
     - items: `select user_id, count(*) from items where user_id = any($1) group by user_id`
     - photos: same on `item_photos` (needs a `user_id` index, see 5)
     - renders: `count(*), coalesce(sum(bytes),0)` on `tryon_renders where state = 'ready'`
     - credits: reuse the credits.js computation per page ids (grants + settled ops)
     - welcome approval: from `credit_grants where bucket='welcome'` (`approved_at is null` means pending; no row means not yet seen by the ledger)
   - This gives about 5 indexed queries per page, all `any($1)`, in a read-only admin transaction. The 5 s statement timeout is plenty at this scale.
   - Total count for pagination: `select count(*) from user_seen` is cheap at this size (accounts, not items). Alternatively return `hasMore` from the N+1 row and skip the total. Default: `hasMore` plus `total` from `pg_class.reltuples` is overkill, so use `count(*)` only on the first page. If the UI does not need a total, omit it.
   - No Drive call: the handler gets no `drive` dependency. Test with a throwing/spy Drive stub injected into `handleApi` context.
   - A page that mixes writer and reader wrappers is not allowed (`inTransaction` blocks nesting). The aggregates need the per-user tables, whose policies are `owner_only` or per-command user policies, and `app.user_id` is blank in admin mode, so they would return 0 rows. See Risks.

5. **Indexes to check or add (same migration or a second one):**
   - `item_photos (user_id)`: add if missing. Confirm with the catalog or `\d item_photos`. If the table has `user_id` in a composite index with a leading `user_id`, nothing is needed.
   - `tryon_renders`: already covered by `unique (user_id, cache_key)` (leading `user_id`).
   - `credit_grants`, `credit_ops`: covered by the uniques with `user_id` leading.
   - `user_seen` PK on `user_id` plus the keyset index above.
   - Migration README forbids `create index concurrently`; tables are small, so a plain `create index` is fine.

6. **Reading aggregates across users (the hard part).** User tables are forced RLS with `owner_only` or per-user policies, so an admin transaction sees nothing. Options:
   - (a) Add narrow **SELECT-only** policies on `items`, `item_photos`, `tryon_renders` for `tudo.maintenance = 'user-admin'`, as `photo_sweep_read` and `render_sweep_read` do. Cost: the admin value can then read all columns of those rows at the DB level. The privacy boundary (OQ-26) is then enforced only by the SQL in the handler and the schema test.
   - (b) Safer: `SECURITY DEFINER` functions `admin_user_counts(uuid[])` returning only counts and sums, owned by the migration role, with `set search_path = ''` and `execute` restricted. Policies stay unchanged; admin code can only get aggregates. But the migration README forbids `grant` and `create role`; check that `revoke ... from public` is also allowed (it is not listed as forbidden but `grant` is). A definer function also bypasses FORCE only if the owner is a superuser or has BYPASSRLS, which depends on D24 role setup. Verify on the real roles before choosing this.
   - Default: (a), with column-minimal SQL, plus a DB test that the `user-admin` read policies exist only for SELECT, and a test that the handler's response keys match an allow-list. It matches the existing sweep precedent. Item content never leaves the database in any query (counts only).

7. **Response schema guard test.** Define the allowed field list as one constant. A test serialises a full response from fixtures that include item names, photo file ids, `drive_file_id` and render rows, and fails if any key outside the allow-list appears, or if any value equals a seeded drive id/item name. Include credit buckets (welcome, monthly, manual) as three numbers, not the grant history (the feature list's "grant history" is beyond this ticket's scope; flag it, see Open questions).

8. **Tests** (one per criterion): non-admin 403 (`canAdmin`); `user_seen` readable only under `user-admin` (as `withUser`, as `user-seen`, as `admin-audit`: 0 rows; `user-seen` cannot select); no Drive call; 0 accounts returns `{ users: [], hasMore: false }`; more than one page (cursor round-trip, no duplicates or gaps with 3 rows and a page size of 2); upsert no-op writes nothing when the day is unchanged (check `xmin` or `pg_stat_user_tables.n_tup_upd` unchanged); email change updates; null email keeps the old one. Migration test: `enable`/`force` RLS, policy list exactly as designed. `db.test.ts` pattern for `withUserSeen` and `withUserAdmin` (begin / read only, set_config, commit).

## Risks
- **Privacy/scope creep:** (6a) widens what the admin DB role can read. Mitigate with the allow-list tests and the read-only wrapper. A new `user-admin` value must not be added to `ADMIN_AUDIT_WRITERS` (it only reads).
- **Pool exhaustion:** the per-request write must stay off the hot path (daily in-process gate, fail-open, timeout). Without the gate that is one write per API request on a pool of 5.
- **Multi-process:** the in-process map is per process. The deployment is one Node process behind Cloudflare Tunnel (D20), so the worst case is one extra no-op upsert per restart; correct either way.
- **Missing accounts:** users who existed before the migration appear only after their next request. The list is incomplete until then (0 accounts initially). Backfill `user_id` rows (no email) from the credit welcome backfill would show email `null`, so make `email` nullable if you backfill, or accept the gap. Default: no backfill, accept the gap, and mention it in the UI/docs.
- **Personal data (D61 amends D50):** email now persists. F-1204.1 must delete the row; the account-deletion tests need to include `user_seen`. Not in backups (document it, like the credit tables; a restore leaves an empty table that refills on traffic).
- Credit balance drift if the SQL re-implements the formula instead of reusing `credits.js`.
- Cursor/keyset on `first_seen_at` with equal timestamps is handled by the `user_id` tiebreak; a malformed cursor must return 400, not 500.

## Open questions (with suggested default)
1. Where is "AI notices accepted" stored? I found nothing server-side (the notice appears to be per device). Default: the endpoint returns `ai_notice_accepted: null` until a server-side record exists, or make F-1203.1 depend on that record (a small `user_flags` or column on `ai_settings`). Ask Ming/orchestrator which ticket stores it. Do not guess "yes".
2. Grant history: the feature list lists "credit balance per bucket and the grant history", the ticket lists only balance per bucket. Default: ticket wins, buckets only; history is a follow-up.
3. Email column nullable? Default: not null; skip the write when the token has no email.
4. Read access to other users' tables: option (a) SELECT-only `user-admin` policies, or (b) definer functions? Default: (a).
5. Sort order of the list: first-seen (stable keyset) or last-active? Default: first-seen ascending, with `last_seen_on desc` offered later.
6. Total count in the response? Default: `hasMore` plus `nextCursor`; `total` omitted unless the UI needs it.
7. Date zone for "last active": UTC+7 calendar day (credit periods) or UTC? Default: UTC+7.
8. Does the owner count as an account in the list? Default: yes, same row, flagged `role` only if cheap; otherwise leave out.

Files referenced: /home/user/TuDoCuaTui-b-F-1203.1/server/db.js, /home/user/TuDoCuaTui-b-F-1203.1/server/app.js, /home/user/TuDoCuaTui-b-F-1203.1/db/migrations/20261213140000_admin_audit.sql, /home/user/TuDoCuaTui-b-F-1203.1/db/migrations/20261122120000_credit_ledger.sql, /home/user/TuDoCuaTui-b-F-1203.1/db/migrations/20261212120000_tryon_renders.sql, /home/user/TuDoCuaTui-b-F-1203.1/db/migrations/README.md, /home/user/TuDoCuaTui-b-F-1203.1/work/decisions.md (D50, D60, D61).
