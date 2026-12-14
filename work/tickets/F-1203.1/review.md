## Attempt 1
Verdict: PASS

Date: 2026-12-14. Reviewer ran every check in the worktree `/home/user/TuDoCuaTui-b-F-1203.1` (branch `ticket/F-1203.1`) against the test Postgres cluster `bc1` (TEST_DATABASE_URL set).

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0.
- `pnpm format:check`: exit 0.
- `pnpm test` (with TEST_DATABASE_URL): exit 0. "Test Files 222 passed (222), Tests 3286 passed (3286)". The BUG-018 flake did not occur in this run.
- DB tests confirmed to run, not skip: verbose re-run of `accounts.db`, `app.db`, `rls.db`, `migrator.db` and `schema.db` gave "Test Files 5 passed, Tests 120 passed", 0 skipped. All 14 `accounts.db.test.ts` tests show as passed (✓).
- `pnpm build`: exit 0.
- These results match impl-log attempt 1: 222 files and 3286 tests.

### Acceptance criteria
- [x] 1. Non-admin gets 403. Evidence: `server/app.test.ts › GET /api/admin/accounts: member token -> 403 forbidden; admin token and owner -> 200` (it also asserts `listForAdmin` is not called) and `server/adminAccountRoutes.test.ts › canAdmin false -> 403 and store not called`. The handler re-checks `canAdmin` (`server/adminAccountRoutes.js`).
- [x] 2. The response holds only allowed fields, and a test fails if an item, photo or Drive field appears. Evidence: `server/accounts.test.ts › keys deep-equal ADMIN_ACCOUNT_FIELDS ... extra columns are dropped`. `server/accounts.db.test.ts › privacy: ...` seeds an item id, item name and brand, a photo id, a render id and two Drive file ids, then asserts that none of them is in `JSON.stringify(page)`. The same test checks every nested key against the forbidden-key regex. `toAdminAccount` maps an explicit allow-list, and the `statsFor` SQL selects only `user_id`, counts, sums and `approved_at`.
- [x] 3. Email and last sign-in are stored on sign-in and only admins can read them (DB test). Evidence: the 7 `accounts.db › touch` tests (create, same-day write leaves xmin unchanged, next day, email rules, UTC+7 boundary, other columns untouched, lock means skip) and `app.db.test.ts › GET /api/auth/me records the account`. Read access is covered by `accounts.db › row level security`:
  - `withUser` for A and for B sees 0 rows, own row included.
  - `account-touch` sees only the caller's row.
  - `photo-sweep`, `render-sweep`, `admin-audit`, `credit-admin` and an empty setting see 0 rows.
  - `withAccountAdmin` sees all rows.

  Write access: `account-touch` as A gets 42501 inserting another user's row and updates 0 rows of B's row. `account-admin` cannot insert, update or delete. `rls.db.test.ts` pins the exact `pg_policies` entries.
- [x] 4. Reading the list makes no Drive call. Evidence: `app.test.ts › GET /api/admin/accounts with a Drive stub that records and throws -> 200, zero Drive calls`. The dispatch in `server/api.js` (the `/api/admin/accounts` branch) passes neither `drive` nor `folders`, and the handler's context type has neither field.
- [x] 5. Works with 0 accounts and with more than one page. Evidence: `accounts.db › empty table -> { accounts: [], nextCursor: null }` and `› 3 accounts ... at limit 2: 2 + cursor, then 1 + null; no duplicates, spec order`.
- Ming verification after merge. These steps go in the PR:
  - Apply `20261214120000_accounts.sql`.
  - As owner, check that `GET /api/admin/accounts` lists the backfilled accounts with `email` null and `lastActiveOn` null.
  - Check that Ming's own row shows the email and today's UTC+7 date after Ming opens the app.
  - Record in ming-todo that email is stored personal data and is not in backup or restore.

Other points checked:
- Migration: one new file. `git diff --name-status` shows only `A 20261214120000_accounts.sql` plus the README bullet, so no applied migration was edited. The timestamp is later than the latest existing migration (`20261213180000`).
- The migration lifts FORCE on the 5 tables for the backfill and restores it afterwards; `migrator.db` asserts that the tables are forced again.
- The `accounts` table has RLS enabled and forced, with no delete policy. The new policies on the other tables are SELECT-only and keyed only on the setting.
- `/me` touch is fail-open (`server/api.js`, `/api/auth/me` branch). It logs `{event, id, code}` only. The test's error message contains the email, and the test asserts that neither the sub nor the email appears in any log line.
- The pool's `connectionTimeoutMillis` of 3000 limits how long `/me` can be delayed when the DB is down.
- The contract for later tickets matches the plan: `lockAccount`/`tryLockAccount` with the key `hashtextextended('account:'||uid,0)`, `statsFor`, `toAdminAccount`, `ADMIN_ACCOUNT_FIELDS`, and `touch` writes only `email`/`last_active_on` (tested).
- A module-boundary guard test covers `withAccountTouch`/`withAccountAdmin`. `computeBalance` is reused, and a parity test confirms the listing creates no grants.
- Scope: every changed file is in the plan's file list. The one exception is `server/ai/credits.test.ts`, which is declared under Out-of-plan files: its import guard adds `accounts.js`, which follows from the plan's `computeBalance` export. Batch bookkeeping under `work/` is not part of the ticket diff.

### Issues
#### Issue 1 — 🟡 should-fix — backfill test covers less than its name says
- **Where**: `server/migrator.db.test.ts`, test `accounts backfill (F-1203.1): one row per user id (location / item / grant / render only, owner with no rows) ...`
- **Expected**: the plan's test row asks for a user who has only a location, one with only an item, one with only a credit grant and one with only a render, plus the owner with no rows.
- **Actual**: only location-only (U1), item-only (U2) and the owner are seeded. The `credit_grants`, `tryon_renders` and `item_photos` branches of the backfill UNION have no test, yet the test name claims grant-only and render-only coverage.
- **Fix instruction** (it can go into a later commit; it does not block):
  - Add a grant-only user and a render-only user. To do that, run the migrations up to the one before `ACCOUNTS`: copy `realDir` without `20261214120000_accounts.sql`, insert into `credit_grants`/`tryon_renders` as admin, then run `realDir`.
  - Or rename the test so it states what it really covers.

### Rules (CLAUDE.md)
No violations found. R2 is met in its `db/migrations/` form: RLS is in the same migration and no applied migration was edited. R4 is met: no Drive call and no Drive or photo ids in the response. R5 is met: counts, bytes and balances are computed per request. R7 is met: the only out-of-plan file is declared. R8 is met: unit and DB tests were added.

### Blockers from review agents
None.

### Nits (do not block)
- The Drive-stub test in `app.test.ts` also stubs `accountStore`, so it shows that the route and handler wiring make no Drive call, but not the real store. That is acceptable because `server/accounts.js` imports no Drive module.
- In `server/accounts.db.test.ts` (row level security), the `account-admin` update/delete loop treats a rejected statement as 0 rows. That is correct, but it does not tell apart a read-only rejection and a policy filter.

### Follow-ups (out of scope)
- Q1: `aiNoticeAccepted` is always null; open a ticket that records acceptance server-side.
- Q2: whether user-facing copy should say that the email is stored (Ming).
- CLAUDE.md R2–R4 still name Supabase paths (plan A10).
- F-1204.2: decide where "other admin" protection gets its data (plan A5).
