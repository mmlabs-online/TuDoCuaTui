# Implementation log — F-1204.1

## Attempt 1 — 2026-12-14

Built from the unsplit plan. F-1203.1 (PR #160) is merged and was used as it is: `server/accounts.js` already had `lockAccount`/`tryLockAccount`/`statsFor`/`toAdminAccount`, `server/db.js` had `withAccountTouch`/`withAccountAdmin`, `/api/auth/me` already called `accounts.touch`. Nothing differed from the plan's assumptions except as listed under "Differences from the plan".

### Files touched
| File | Required because |
|---|---|
| `db/migrations/20261214130000_account_deletions.sql` | Job table, `accounts.admin_role`, purge policies, widened `admin_audit_insert` (High) |
| `server/db.js` | `account-deletion` in `ADMIN_AUDIT_WRITERS`; `withAccountDeletion`, `withAccountPurge` (High) |
| `server/ai/adminAudit.js` | Three `account.delete_*` actions (High) |
| `server/accounts.js` | `touch(..., { isAdmin })` writes `admin_role`; `getForAdmin`, `readDeletionTarget`, `deleteAccountRow` (additive only) |
| `server/photos.js` | Export `lockPhotoQuota` and use it at the old call site |
| `server/accountDeletion.js` | New engine (schedule/cancel/status/preview/isWriteBlocked/runDue/dueCounts) and timer |
| `server/account-deletion.js` | New CLI, dry run by default |
| `server/api.js` | Write gate after the origin check; `/me` passes `{ isAdmin }`; new ctx field (additive) |
| `server/app.js` | Builds the default engine with the busy probe; `handler.accountDeletion` |
| `server/index.js` | Starts/stops the timer (only with pool and Drive) |
| `db/migrations/README.md`, `docs/data-model.md`, `server/README.md` | Docs required by the plan |
| Tests (below) | R8 |

### Tests added / changed
- `server/accountDeletion.test.ts` (new): helpers, validation before connect, timer, boundary guard.
- `server/accountDeletion.db.test.ts` (new, 16 tests): schedule/idempotency/parallel/refusals/self origin/no-email confirm, 168 h check, cancel, status, isWriteBlocked, preview, RLS, purge policies, privacy.
- `server/accountDeletionRun.db.test.ts` (new, 16 tests): claim timing, full purge + information_schema sweep + counts + audit, Drive failure x5 handoff, two-user isolation with a throwing Drive guard, crash at claimed / drive_done / purge_deleted, lease mismatch, busy wait, pending render wait, completeRender and credit commit after purge, purge lock, schedule after done, OQ-32, log contents, re-join through the API.
- `server/account-deletion.cli.test.ts` (new).
- `server/db.test.ts`, `server/accounts.db.test.ts`, `server/app.test.ts`, `server/app.db.test.ts`, `server/rls.db.test.ts`, `server/schema.db.test.ts`, `server/migrator.db.test.ts`: updated or extended as planned.
- Unit tests that build `createApp` with a fake pool and send a non-GET (added `accountDeletion: { isWriteBlocked: async () => false }`, one line each, no assertion change): `server/api.test.ts`, `server/ai/routes.test.ts`, `server/ai/tagPhoto.test.ts`, `server/ai/suggestOutfits.test.ts`, `server/ai/adminRoutes.test.ts`, `server/ai/adminCreditRoutes.test.ts`, `server/ai/adminAiConfigRoutes.test.ts`.

### Checks (actual output summary)
Run with `TEST_DATABASE_URL` set to the local test cluster; no test skipped.
- typecheck: `pnpm typecheck` exit 0
- format:check: `All matched files use the correct format.`
- test: `Test Files 227 passed (227)`, `Tests 3362 passed (3362)` (DB suites ran)
- build: `pnpm build` exit 0 (`built in 724ms`)

### Differences from the plan
- Routes: items are written with `PUT /api/items/:id` (there is no `POST /api/items`); the gate tests use PUT, DELETE and `POST /api/restore`.
- `runDue` does not claim a job again within the same call after deferring it (otherwise one call would defer the same job `limit` times); tested.
- `onStep` is awaited (so a test hook can do async work). Production leaves it undefined.
- `getForAdmin(userId, { photoCap })` takes `photoCap` as a function `(userId) => number | null`, the same shape `listForAdmin` uses.
- `confirmationMatches(input, email, userId)`: with an email both sides go through NFC + trim + lower-case; without one the input is trimmed and must equal the user id exactly (uppercase fails).
- The timer logs a `ran` line only when a run did something, plus `started` once and error codes.
- Busy-probe test: a real slow upload holds a photo slot (default engine defers as `busy`). The restore/render/character/tag/suggest slots are not each exercised; a source check asserts the busy sum names all six. If the reviewer wants each slot exercised, `createApp` would need a seam.
- "touch while the purge holds the lock" is tested with `tryLockAccount` on a raw connection inside the `purge_deleted` hook: the in-process transaction guard rejects `touch()`/`isWriteBlocked()` called from inside the purge transaction's async context.
- Re-join test checks `GET /api/items` -> `{ items: [] }` (the real shape).

### Out-of-plan files
- `server/test/deletionSeed.ts` (new test fixture shared by the two DB test files; avoids duplicating about 70 lines of seeding).

### Follow-ups (noticed, not done)
- F-104 needs to exempt its own self-cancel route from the gate (already noted in the plan).
- Monthly-grant farming on re-join (plan Q4) remains accepted.
- `renderRoute.db.test.ts` flake (BUG-018) did not occur in the final run.

### Scope self-check
- Could the diff be smaller? No: each file above is required by the plan; the seed fixture is the only addition.
- Diff size: see `git diff --stat origin/main`.

## Attempt 1 — merge with main
- Merged origin/main (F-1203.2, PR #161) with `--no-ff`. Conflicts: server/accounts.js, server/app.test.ts, work/backlog.md.
- backlog: main's rows; F-1203.1 and F-1203.2 set to MERGED, F-1204.1 IN_PROGRESS.
- Dedup: `getForAdmin` (mine) and `getAccount` (F-1203.2) were the same single-account admin read. Kept `getAccount`; removed `getForAdmin` from server/accounts.js, its db test in server/accounts.db.test.ts (getAccount is already covered there) and the stale stub in server/app.test.ts. `preview` in server/accountDeletion.js now calls `accountStore.getAccount({ userId, photoCap })` and uses `.account`; no behaviour change.
- Checks (TEST_DATABASE_URL set, DB tests run): typecheck, format:check, test, build all exit 0.

## Attempt 2

Scope: only the two security 🟡 blockers (review.md "Blockers from review agents").

### Files touched
- `db/migrations/20261214130000_account_deletions.sql` — edited in place (not applied anywhere yet). Adds trigger `account_deletions_guard`: on insert rejects `scheduled_at < now() - 5 min` (DB clock, 23514); on update rejects any change of `user_id`, `requested_by`, `scheduled_at`, `purge_after` (23514). Rollback comment updated. Required because: security 🟡 1.
- `server/accountDeletion.js` — `process()` re-reads the target before the Drive pass; if owner/admin_role it defers with code `protected` and never purges. Required because: security 🟡 2.
- `server/account-deletion.js` — CLI passes `ownerSub` from `TUDO_OWNER_SUB` (via `toUserId`). Required because: security 🟡 2.
- `server/accountDeletion.db.test.ts` — guard trigger test (past insert, frozen columns, other updates still allowed).
- `server/accountDeletionRun.db.test.ts` — protection re-check test (admin_role set after scheduling; owner changed): deferred, nothing deleted.

### Decision
The guard is an insert-time DB-clock check, not a claim-query `purge_after <= now()` check, so the existing tests (fixed app clock, advanced past the deadline) stay unchanged and the guard is not weakened. Residual: the claim still compares against the app clock.

### Checks
typecheck exit 0; format:check clean; build exit 0; `pnpm test` (TEST_DATABASE_URL set, DB tests ran): first run 3399 passed, 1 failed (my new test used the same actor as `sched()`; fixed); re-run of `server/accountDeletion*` 3 files, 46 tests passed.

### Out-of-plan files
None. Follow-ups: none new.

## Attempt 3 (rework: review-agent blockers, attempt 2)

Files touched:
- `server/accountDeletion.js`: a protected job is now ended as `cancelled` (finished_at, cancelled_by = requested_by, guarded on id + attempts + state purging) with an `account.delete_cancelled` audit row (`new_value: { reason: "protected" }`); the owner check runs even when the accounts row is missing (security finding 5).
- `server/account-deletion.js`: a set but invalid `TUDO_OWNER_SUB` exits 2 with `config error: TUDO_OWNER_SUB` (finding 7).
- `server/accountDeletion.db.test.ts`, `server/accountDeletionRun.db.test.ts`: clocks anchored to `Date.now()` (per test) instead of the fixed 2026-12-14T20:00Z; expected dates are derived (`base + 168 h`). Assertions kept. The protection test now asserts the job is cancelled, isWriteBlocked is false, nothing purged (snapshot equal), and the audit row with reason `protected`, for both the admin_role and owner cases.
- `server/account-deletion.cli.test.ts`: test for the invalid owner variable.
- Migration not touched.

Out-of-plan files: none beyond the above (all within the F-1204.1 account-deletion surface).
Follow-ups: unchanged (finding 6 re-check in purge(), separate migration owner role, decisions.md note on the claim clock).

Checks (final run, after the last edit): typecheck exit 0; format:check exit 0; pnpm test with TEST_DATABASE_URL: Test Files 230 passed, Tests 3401 passed (DB suites ran, 34 tests in the two deletion DB files); build exit 0. No flakes seen.
