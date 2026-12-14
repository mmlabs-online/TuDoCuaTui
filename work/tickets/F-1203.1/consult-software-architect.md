# Consult — software-architect (F-1203.1)

## Consult: F-1203.1 Admin user list API (software architect, read-only)

### Findings

1. **No server-side "sign-in" event.** Every `/api` request carries a bearer token. `server/app.js:154-167` verifies it and passes `{userId, email, isAdmin}` into `handleApi`. `email` is already extracted, and it is verified (`server/identity.js:129,141`). The only call that runs once per app load for every user is `GET /api/auth/me`: `src/App.tsx:78` calls `useAdminRole` → `client.me()`. Today that route is pure (`server/me.js:2` says "no DB, nothing stored (D50)"; `api.js:280-281`).
2. **Admin gate.** `api.js:168-177` already returns 403 for every `/api/admin/*` path when `canAdmin` is false, before route matching. Each handler also re-checks `canAdmin` (pattern in `adminAuditRoutes.js:28`). A GET route needs no audit row: `AUDITED_ADMIN_ROUTES` lists only state-changing routes (`adminAudit.js:19`).
3. **RLS blocks cross-user reads today.** `items`, `item_photos`, `locations`, `wear_logs` and `tryon_renders` have `owner_only`. `credit_grants` has `credit_admin_read` (`credit-admin`), but `credit_ops` has **no admin read** ("No admin access to credit_ops", `20261123120000_credit_admin.sql:6`). An aggregate path therefore needs new SELECT policies keyed on a new `tudo.maintenance` value. The precedent is `render_sweep_read`: the qual compares the setting only. There is one DB role (D24), so column-level grants and SECURITY DEFINER give no extra isolation. The privacy boundary is enforced by the module and by tests, not by Postgres. Name this in the plan.
4. **Indexes for per-page aggregates.** `items (user_id, created_at, id)`, `locations (user_id, …)`, `tryon_renders unique (user_id, cache_key)` and `credit_ops unique (user_id, op_key)` are fine. **`item_photos` has no `user_id` index.** `credit_grants` has only partial unique indexes (welcome, monthly, manual-with-key).
5. **"AI notices accepted" is not on the server.** The only AI notice is stored in browser `localStorage` (`src/features/outfits/tryOnPrefs.ts:5,39-49`, key `tu-do-ai-render-notice-v1`). No server table records it, so this scope item cannot be computed as written. This is a scope gap, not a design choice.
6. **Balance per bucket.** Balance logic is `computeBalance` in `server/ai/credits.js:80-113`: monthly (current UTC+7 period) and lasting (welcome approved + manual), minus live ops. `ledger.balance()` also inserts grants (`ensureGrants`, `credits.js:63-74`). The admin path must not call it, because a read must never create grants.
7. **Backfill precedent.** `20261122120000_credit_ledger.sql:60-80` builds the existing-account set (union of user ids plus `tudo.owner_sub`) by lifting `force row level security` around the read. The new table needs the same backfill, or existing users would be missing from the list.
8. **Doc drift (follow-up, not this diff).** CLAUDE.md R2/R3/R4 still name `supabase/migrations`, the anon key and buckets. The real path is `db/migrations/`, and `.claude/loop.config.md:44` lists `db/migrations/**` and `server/**` as High. The ticket is High, so the plan-approval gate applies.

### Recommendations

**R-a. Where the sign-in write goes (AC "stored on sign-in").** Write in the `/api/auth/me` branch of `api.js`. Keep `me.js` pure and update its D50 comment to cite D61.
- Call `accounts.touch(userId, email, today)` and then return `meBody` as now.
- A failed `touch`, or a null pool, must **not** fail `/me`, because the role drives the UI. Log `{event:"account_touch", id, code}` only: no id, no email.
- `touch` runs in `withUser`, so RLS ties the row to the caller. Use an upsert that only updates when something changed:
  `insert … on conflict (user_id) do update set email=excluded.email, last_active_on=excluded.last_active_on where accounts.email is distinct from excluded.email or accounts.last_active_on is distinct from excluded.last_active_on`.
  This means at most one real write per user per day.
- `touch` writes only the columns it owns, never anything else. F-1204 depends on this.
- Store the **date** in UTC+7, reusing the credit-period day helper. The privacy boundary allows only a date.
- Alternative: touch on every authenticated request in `app.js` with a per-process cache. Last-active is more accurate for tabs left open, but it adds a DB write to the hot path. Default: `/me` only.

**R-b. Migration (`db/migrations/2026121xxxxxx_accounts.sql`, expand-only, RLS in the same file).**
- Table `accounts`:
  - `user_id uuid primary key`
  - `email text null`, with a length check (≤ 320) and no control characters. **Not unique, never used for linking (D50).**
  - `first_seen_on date not null`
  - `last_active_on date null` (null means backfilled, never seen since)
  - `created_at timestamptz default now()`
- Policies:
  - `accounts_user_select/insert/update`: `user_id = app_user_id()`. The upsert needs SELECT on the existing row under RLS. The user can read only their own row.
  - No user delete.
  - `account_admin_read` on `accounts`, `items`, `item_photos`, `tryon_renders`, `credit_grants`, `credit_ops`, `using (current_setting('tudo.maintenance', true) = 'account-admin')`. The qual is the setting only (render_sweep_read rule).
- Indexes: `item_photos (user_id)`, `credit_grants (user_id)`, and the keyset index `accounts ((coalesce(last_active_on,'0001-01-01')) desc, user_id)`.
- Backfill: the union of user ids from items, item_photos, locations, credit_grants and tryon_renders, plus `tudo.owner_sub`. Lift and restore FORCE as in the credit_ledger file. Set `email` null and `first_seen_on` to the earliest known `created_at` (falling back to today).
- Not part of backup or restore. Update the migrations README and `docs/data-model.md`. The file header records the manual rollback.

**R-c. Module boundaries.**
- `server/db.js`: add `withAccountAdmin(pool, fn)`, read-only, value `account-admin`. Do **not** add it to `ADMIN_AUDIT_WRITERS`.
- `server/accounts.js`: the only module with `accounts` SQL and the cross-user aggregate SQL. Exports:
  - `createAccountStore(pool, {now})` with `touch()` and `listForAdmin({cursor, limit})`
  - an internal `statsFor(userIds[])`, so detail (F-1203.2) and the deletion preview (F-1204) reuse it
  - a pure `toAdminAccount(row)` serializer and the frozen constant `ADMIN_ACCOUNT_FIELDS`
- `server/adminAccountRoutes.js`: these are not AI, so put them in `server/`, not `server/ai/`. The query parser follows `parseAuditQuery`: unknown or duplicate params give 400.
- `api.js`: route `GET /api/admin/accounts`. The handler context is `{query, userId, isAdmin, ownerSub, accounts, id, log}`. **No `drive` and no `folders` are passed**, so it cannot reach Drive by construction.
- `app.js`: `accountStore = pool ? createAccountStore(pool,{now}) : null`, injectable for tests.
- Aggregate SQL shape: a `page` CTE of `limit+1` rows from `accounts`, then a scalar or lateral `count(*)`/`sum()` per table filtered by `user_id`. Credits use a set-based copy of `computeBalance` for the current period, read-only, and never create grants. Only aggregates leave the DB, apart from `user_id`, `email` and the dates.

**R-d. Response contract (AC "only allowed fields").**
```
{ accounts: [{ userId, email, firstSeenOn, lastActiveOn,
               itemCount, photoCount, renderCount, renderBytes,
               credits: { monthly, lasting, total },
               welcome: "approved"|"pending"|"none",
               aiNoticeAccepted: boolean|null }],
  nextCursor: string|null, photoCap: 500 }
```
- `photoCount` counts `item_photos` rows, the same source as the stored cap.
- `renderCount` and `renderBytes` count `state='ready'` rows only.
- The owner is exempt from the cap. Either show `photoCap` for everyone with an `exempt` flag, or leave it out per row. Keep it simple: a top-level `photoCap`.

Tests:
1. A unit test on `toAdminAccount`: `Object.keys` deep-equals `ADMIN_ACCOUNT_FIELDS` exactly, nested `credits` too. Any extra key fails.
2. A DB/route test that seeds a known item id, item name, photo id, Drive file id, render id and render Drive file id for two users. It then asserts that `JSON.stringify(response)` contains none of those strings, and that no key matches `/drive|file|url|thumb|^photoId|^itemId|name|brand|note|tag|location|prompt/i`. This is the D61 "never contains another user's photo id, Drive file id or item id" test.

**R-e. Paging contract (AC "0 accounts and more than one page").**
- `GET /api/admin/accounts?limit=1..50` (default 20) and `&cursor=<opaque>`.
- Keyset order: `coalesce(last_active_on, '0001-01-01') desc, user_id asc`.
- The cursor is base64url of `<date>|<uuid>`, strictly validated: a bad cursor gives 400 `invalid_input`.
- Fetch `limit+1` rows to compute `nextCursor`.
- Tests:
  - an empty DB returns `{accounts:[], nextCursor:null}`
  - 3 accounts, two with the same date, at `limit=2` give 2+1 rows with no duplicates and no gaps
  - `limit=0`, `limit=51` and unknown params give 400
- Each request costs one indexed page read plus per-user aggregates for at most 50 users. No full scan.

**R-f. Other AC tests.**
- **403:** a member token gets 403 on `/api/admin/accounts`. Admin and owner get 200. Also call the handler directly with `canAdmin` false (defense in depth).
- **No Drive call:** build the app with a Drive mock whose every method records and throws, call the route, and assert zero calls.
- **DB, "only admins read":**
  - user B under `withUser(B)` sees 0 rows of A
  - with no setting, 0 rows
  - `withAccountAdmin` sees all rows
  - A under `withUser(A)` cannot insert or update a row for B (42501)
  - `/me` creates the row, and a second `/me` the same day does not change it
  - a changed email updates the row

### Risks
- **RLS widening.** The `account-admin` policies let that DB context read full wardrobe rows. The only guard is "one module, read-only transaction, aggregate-only SQL, tests". Mitigation: the wrapper is called from `accounts.js` only. Add a test or grep check that no other file imports `withAccountAdmin`, and that the response tests in R-d exist. Ask security review to check this explicitly.
- **Drift between the copied balance SQL and `computeBalance`.** Mitigation: a parity DB test that the admin `credits` equals `ledger.balance(u)` with `welcome` mapped, after `balance` has created grants. Better: extract a shared SQL builder in `credits.js`.
- **Monthly shows 0** for users who have not touched AI this month: the grant row does not exist yet. Document this in the contract.
- **Stale last-active** for long-open tabs, because token renewal does not call `/me`. Acceptable as a date in v1; see the R-a alternative.
- **Deploy window.** Users created by the old image between the migration and the new image get no row until their next `/me`. This is harmless.
- **Personal data.** `email` is new stored PII (D61 accepts it). It must never appear in logs or audit values, and F-1204 must purge it.

### How F-1203.2 and F-1204.1 build on this
- **F-1203.2 (screen):**
  - Client in `src/data/adminAccounts.ts`, typed from the R-d contract and using the same field list.
  - Account detail and grant history need `GET /api/admin/accounts/:userId`: a thin route over `statsFor([id])` plus the grant list (bucket, amount, dates, approved). Grant rows contain no item data. Reuse the same serializer and allowlist test.
  - Approve and add-credit link to the existing routes.
  - The pending list could show the email by joining `accounts`. That is a follow-up, not part of .1.
- **F-1204.1 (deletion engine):**
  - `accounts` is the registry: it gives the target existence check and the typed email confirmation (the OQ-27 rationale). The "what will be removed" preview reuses `statsFor`.
  - The grace period (OQ-31) arrives as an expand migration adding `deletion_scheduled_at`, and is enforced by a write check on every write. Because `touch` never writes other columns, it cannot clear a schedule.
  - The engine deletes the `accounts` row **last**, so a crash leaves the account listable and the run can be repeated.
  - A later sign-in recreates the row as a new account, which matches OQ-33.
  - F-1204 adds its own `account-delete` policy. F-104 self-delete decides then whether a user may delete their own row.

### Open questions (with suggested defaults)
1. **"AI notices accepted" has no server source** (Finding 5).
   - Default: return `aiNoticeAccepted: null` ("unknown") in v1 and open a follow-up ticket for an explicit server record. That would be an `ai_notice_accepted_at` column written when the user accepts, which needs a client change and is outside .1 under R7.
   - Alternative: derive it from "any `credit_ops` row of kind `outfit_render`". It is inaccurate and duplicates `renderCount`.
   - This conflicts with the ticket scope, so record it in `work/decisions.md` or the plan.
2. **Sort by credits or storage (F-1203.2 asks for it).** Keyset over computed aggregates means a full scan.
   - Default: .1 supports only `sort=lastActive` (plus `firstSeen` if it is cheap). The screen offers those, and sorting by credits or storage becomes an F-1203.2 decision: accept an all-accounts aggregate below a hard cap, or add stored counters later.
3. **Where to record sign-in.** Default: `GET /api/auth/me` only (R-a).
4. **Detail endpoint in .1 or .2.** Default: .2, reusing `statsFor` and the serializer from .1.
5. **Date timezone.** Default: UTC+7, matching credit periods.
6. **Backfilled `last_active_on`.** Default: null (unknown), sorted last.
7. **Tell users their email is stored?** Default: no new UI in .1. Ask Ming whether the existing AI notice or privacy copy should mention it.

Relevant files: /home/user/TuDoCuaTui-b-F-1203.1/server/api.js, /home/user/TuDoCuaTui-b-F-1203.1/server/app.js, /home/user/TuDoCuaTui-b-F-1203.1/server/me.js, /home/user/TuDoCuaTui-b-F-1203.1/server/identity.js, /home/user/TuDoCuaTui-b-F-1203.1/server/db.js, /home/user/TuDoCuaTui-b-F-1203.1/server/ai/adminAudit.js, /home/user/TuDoCuaTui-b-F-1203.1/server/ai/adminAuditRoutes.js, /home/user/TuDoCuaTui-b-F-1203.1/server/ai/adminValidate.js, /home/user/TuDoCuaTui-b-F-1203.1/server/ai/credits.js, /home/user/TuDoCuaTui-b-F-1203.1/db/migrations/20261122120000_credit_ledger.sql, /home/user/TuDoCuaTui-b-F-1203.1/db/migrations/20261123120000_credit_admin.sql, /home/user/TuDoCuaTui-b-F-1203.1/db/migrations/20261213120000_render_sweep_read.sql, /home/user/TuDoCuaTui-b-F-1203.1/db/migrations/20261212120000_tryon_renders.sql, /home/user/TuDoCuaTui-b-F-1203.1/src/features/outfits/tryOnPrefs.ts, /home/user/TuDoCuaTui-b-F-1203.1/src/features/admin/useAdminRole.ts
