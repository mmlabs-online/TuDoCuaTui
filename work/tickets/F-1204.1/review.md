# Review — F-1204.1

## Attempt 1 — 2026-12-14
Verdict: PASS

Reviewed in `/home/user/TuDoCuaTui-b-F-1204.1` on branch `ticket/F-1204.1` at `ee67043`. origin/main (`cbad542`) is an ancestor, so the branch is up to date.

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0
- `pnpm format:check`: exit 0
- `pnpm test` with TEST_DATABASE_URL set to the local bc2 cluster: exit 0, `Test Files 230 passed (230)`, `Tests 3398 passed (3398)`, no skipped tests. BUG-018 did not occur in this run.
- DB tests ran (not skipped): a focused verbose re-run of the 11 touched suites passed 243 of 243 tests with no skips. That covers 16 `accountDeletionRun.db.test.ts` tests, 16 `accountDeletion.db.test.ts` tests and the `app.db.test.ts` gate test.
- `pnpm build`: exit 0
- My results match impl-log.md. The test count is higher than in impl-log.md because main gained F-1203.2's tests.

### Acceptance criteria
- [x] T1 Full purge: `accountDeletionRun.db.test.ts › purge: every public table with a user_id column has 0 rows for A…`. It sweeps information_schema and also checks that the list of tables found equals `USER_TABLES`, so a new user table would fail the test. The test also checks: no Drive file of A is left, the folder is kept, the counts, and one completed audit row. Drive leftovers: `› Drive delete fails: 4 runs deferred … the 5th completes with driveLeftovers 1; the file keeps its tags and has no DB row`.
- [x] T2 Isolation: `› two users: B's rows and Drive files are unchanged; the fake throws on any non-A delete and it never did`. The fake also throws on a folder delete, and `violations` is checked to be empty in both the purge test and this test.
- [x] T3 Crash re-run: `› crash and re-run › crash at claimed / drive_done / purge_deleted`. At `purge_deleted` the rows stay intact (rollback). While the lease is live nothing is claimed. After the lease expires the run reaches the reference state, one more run makes no Drive call, and the snapshot is unchanged, with one completed audit row. Lease takeover: `› a runner whose attempts no longer match…`.
- [x] T4 Write gate: `app.db.test.ts › account deletion gate end to end`. While the deletion is scheduled, PUT/DELETE `/api/items/:id` and POST `/api/restore` answer 403 `account_deletion_pending` and rows are unchanged. GET `/api/items` and `/api/backup` answer 200, another user can still write, and after cancel writes work again. Unit tests in `app.test.ts › account deletion write gate`: the handler is not reached, GET never asks, a throw gives 503 `db_unavailable`, the owner never asks, and cross-site is refused before the gate. Code: `server/api.js:204-217`.
- [x] T5 In-flight wait: `› busy(A) > 0 -> deferred, lease cleared, no Drive call…`, `› a pending render with a live claim -> deferred; after claim_expires_at -> done`, and `› completeRender after the purge returns null; settling a purged credit op is a no-op`. Wiring: `app.test.ts › busy probe…`. Only the photo slot is exercised for real; the other slots are covered by a source check (accepted deviation).
- [x] T6 Re-join: `› re-join through the API`. It checks: a new accounts row with today's first_seen_on, welcome `pending`, `{ items: [] }`, A in the creditAdmin pending list, and PUT returns 2xx.
- [x] E1 Idempotent schedule: `accountDeletion.db.test.ts › schedule › twice -> already_scheduled…` and `› two schedules in parallel…`.
- [x] E2 7-day check: `› constraints › insert with purge_after = scheduled_at + 1 day -> check violation` (23514), `› schedule › scheduled, purgeAfter = now + 168 h…` and `accountDeletionRun.db.test.ts › runDue one ms before purgeAfter claims nothing; at purgeAfter it claims…`.
- [x] E3 Protected accounts and confirmation: `› refuses owner, self (origin admin), admin_role, wrong or empty confirm, unknown user; no job and no audit row`, plus the self-origin and no-email tests.
- [x] E4 Cancel: `› cancel › scheduled -> cancelled…` and `› purging -> too_late, job unchanged`.
- [x] E5 RLS on account_deletions: `› row level security › withUser(target/other) and every other maintenance value see 0 job rows and cannot insert or update; no context deletes a job row`. The migration enables and forces RLS and has no DELETE policy.
- [x] E6 Privacy: `› privacy › results and audit rows contain none of the seeded ids…` and `accountDeletionRun.db.test.ts › log lines of a run carry only event, job number, action, code…`. The completion audit row holds counts only (`purgeCounts`, fixed integer keys).
- [x] E7 Narrow purge context: `› purge policies: withAccountPurge deletes only the pinned user's accounts/credit rows; unpinned deletes 0…`. Wrappers: `db.test.ts › withAccountDeletion / withAccountPurge`.
- [x] E8 OQ-32 and admin marker: `› OQ-32: ai_spend_ops count and sum are unchanged, admin_audit rows targeting A remain` and `accounts.db.test.ts › touch isAdmin true sets admin_role…`. The audit rows are written in the same transaction as the job write: `server/accountDeletion.js:232-242` (completed), `:381` (scheduled) and `:405` (cancelled), each inside its own `withAccountDeletion`/`withAccountPurge` callback.
- [x] Drive deletes never touch folders or another user's files. Candidates are the user's own `drive_file_id` rows plus `isOwnFile`-filtered files (`server/accountDeletion.js:161-193`). Folder queries are used only to find parent folders. The fake rejects folder and foreign deletes, and no violation was recorded.
- [x] The migration does not edit an applied one: under `db/migrations/` the diff only adds `20261214130000_account_deletions.sql`, which sorts after `20261214120000_accounts.sql`, plus one README bullet.
- [x] The timer starts only with DB and Drive and is stopped on shutdown: `server/index.js:82-85` (`pool && drive && app.accountDeletion`) and `:97` (`await stopDeletions?.()` before `pool.end()`). The timer itself is covered by `accountDeletion.test.ts › timer`. The index wiring was verified by reading the code; see Nit 1.

Accepted deviations from impl-log.md: there is no `POST /api/items` route, so the tests use PUT; runDue skips a deferred job for the rest of the same call (tested); onStep is awaited; the busy probe is exercised for the photo slot and the rest is a source check; `getForAdmin` was folded into F-1203.2's `getAccount`. Each one is reasonable and none weakens an AC.

Ming verification after merge (from plan.md, not verified here):
- Apply `20261214130000_account_deletions.sql` after `20261214120000_accounts.sql`.
- After deploy the server log shows `{"event":"account_deletion_runner","code":"started"}` once.
- In the container, `node server/account-deletion.js` exits 0 and prints `due 0 purging 0`.
- Ask each `tudocuatui:admin` holder to open the app once after deploy.
- After F-1204.2 ships: run a test-account deletion end to end and check that the Drive folder is kept and empty.

### Issues
None.

### Scope
Every changed source file is in the plan's file list. `server/test/deletionSeed.ts` is justified under Out-of-plan files (a shared test fixture). The `work/` changes are orchestrator bookkeeping. High paths touched (`db/migrations/**`, `server/**`) were all named in the plan, and the plan was approved by Ming (batch 2026-12-14-1).

### Rules (CLAUDE.md)
No violations found.
- R2: the rule names `supabase/migrations`, but the repo uses `db/migrations` (known doc drift). The migration adds RLS enable + force + policies in the same file and edits no applied migration.
- R4: only own files are deleted, never a folder, and no Drive id appears in results, audit rows or logs.
- R5: `counts` is a historical record and `purge_after` is a deadline fixed by a constraint, so neither is a stored derived value.
- R7: no change outside the plan except the justified fixture.
- R8: unit and DB tests cover the new logic.

### Blockers from review agents
None.

### Nits (do not block)
- 💭 1. No test asserts the `server/index.js:82-85` wiring (no runner without DB or Drive; stopped on shutdown). A cheap addition to `server/index.cli.test.ts` would assert that the existing "no DATABASE_URL" / "no Google env" starts never log `account_deletion_runner`. Until then, Ming's after-merge log check covers it.
- 💭 2. `app.test.ts › busy probe` relies on a fixed 150 ms wait for the upload slot to be taken, which could flake on a slow CI runner. Polling the engine until `busy` is seen would be sturdier.
- 💭 3. `stop()` awaits a whole `runDue` (up to 5 jobs, each with a Drive pass). On shutdown the existing 10 s exit timer bounds this, and an interrupted purge transaction rolls back safely. A stop flag checked between jobs would make shutdown faster.
- 💭 4. When the Drive listing fails, that counts as one failed run and the referenced files are still deleted. This is fine, but untagged-folder orphans are then left only to the sweeps. Worth one line in `server/README.md`.

### Follow-ups (out of scope)
- F-104 must exempt its self-cancel route from the write gate (plan, impl-log).
- Monthly-grant farming on re-join (plan Q4, accepted for v1).
- CLAUDE.md R2/R4 still name the Supabase paths; this doc drift should be fixed in a solo change.

### Blockers from review agents (orchestrator, 2026-12-14)
Reviewer verdict above is PASS and security-review.md Attempt 1 has no 🔴. Because this engine deletes data irreversibly and the ticket's safeguards are acceptance criteria (7-day grace; owner/admin accounts cannot be deleted), the orchestrator sends two 🟡 security findings back as a rework before merge:
1. Security 🟡 1 — the 7-day grace can be shortened by code: freeze `user_id`, `requested_by`, `scheduled_at`, `purge_after` on update (trigger) and guard against an app clock in the past (DB clock in the claim query and/or an insert-time check). The migration is not applied anywhere yet, so it may be edited in this branch.
2. Security 🟡 2 — the runner never re-checks protection: before purging, re-read the target; if `admin_role` is true or it is the owner, defer with code `protected` and never purge; pass `ownerSub` in the CLI too; add the DB test (schedule, set admin_role, run past deadline, nothing deleted).

## Attempt 2 — 2026-12-14
Verdict: PASS

Reviewed in `/home/user/TuDoCuaTui-b-F-1204.1` on branch `ticket/F-1204.1` at `ac92b52`. The code under review is `a28cc2e`; `ac92b52` changes only the ticket state. origin/main does not contain `db/migrations/20261214130000_account_deletions.sql`, so editing it in place is allowed: it has not been applied anywhere.

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm build`: exit 0
- `pnpm test` with TEST_DATABASE_URL set (local bc2 cluster). Run 1: exit 1, `Tests 1 failed | 3399 passed (3400)`. The failure was `src/features/outfits/OutfitsModal.test.tsx > try-on: the notice accepted on one card is not shown on another` (`render` was called 1 time, expected 2). This branch changes no file under `src/`. That file passed 3 of 3 solo re-runs (99/99 each), so the failure is a timing flake under full-suite load, not BUG-018. Run 2 of the full suite: exit 0, `Test Files 230 passed (230)`, `Tests 3400 passed (3400)`.
- DB tests ran (not skipped): a verbose run of `server/accountDeletion*` and `server/account-deletion*` passed 51 of 51 tests in 4 files, including both new tests below.
- My results match impl-log.md Attempt 2: 3400 tests, which is 3398 plus the 2 new tests.

### Blockers from attempt 1 (orchestrator, security 🟡)
- [x] 1. The 7-day grace can no longer be shortened by code. Evidence: `db/migrations/20261214130000_account_deletions.sql:50-65` adds the `account_deletions_guard` BEFORE INSERT OR UPDATE trigger. On insert it rejects `scheduled_at < now() - 5 min` using the DB clock (errcode 23514). On update it rejects any change to `user_id`, `requested_by`, `scheduled_at` or `purge_after` (23514). The existing CHECK still ties `purge_after` to `scheduled_at + 168h`, so together they fix the deadline at no earlier than DB now + 7 days minus 5 minutes. The rollback comment was updated. Test: `accountDeletion.db.test.ts > constraints > guard trigger …` covers the past insert, each frozen column (including a shift of both dates by 8 days, which passes the CHECK) and an allowed `attempts` update. It passed. RLS on the table is unchanged.
- [x] 2. The runner re-checks protection before it purges. Evidence: in `server/accountDeletion.js:281-297`, `process()` re-reads the target through `readDeletionTarget` before the Drive pass. If `protectedReason` returns owner or admin, it calls `defer(job, false)`, notes `protected`, and runs no Drive delete and no purge. Owner and admin come first in `protectedReason` with `actorUserId: ""`, so the `self` branch cannot fire. The CLI now passes `ownerSub: toUserId(env.TUDO_OWNER_SUB ?? "") ?? null` at `server/account-deletion.js:76`. `server/index.js:78` already passed it. Test: `accountDeletionRun.db.test.ts > re-checks protection at purge time …` sets `admin_role` after scheduling, then makes A the owner, each time with the clock past the deadline. It gets `deferred: 1`, and the A/B row counts, Drive nodes and completed-audit count are unchanged. It passed. Without the fix the engine would purge and this snapshot would differ, so the test is a real guard.

### Acceptance criteria
The criteria are unchanged from Attempt 1, and all of them are still met. The full suite is green and the Attempt 1 evidence tests still pass. The 7-day grace and the owner/admin protection are now enforced at the DB level and at purge time, as shown above.

### Issues
None.

### Scope
Attempt 2 touches only the files listed in impl-log Attempt 2. All of them are already in the plan's file list, and every change is for one of the two blockers. The working tree also has an uncommitted change to `work/tickets/F-1204.1/security-review.md` that I did not make. It is orchestrator bookkeeping, so the orchestrator should commit or discard it.

### Rules (CLAUDE.md)
No violations found. R2 (doc drift `supabase/` vs `db/`): RLS is unchanged, and the trigger lives in the same unapplied migration. R7: no change outside the plan. R8: both new safeguards have DB tests.

### Blockers from review agents
None. Both attempt 1 security 🟡 items are resolved, as shown above.

### Nits (do not block)
- 💭 1. The protection re-check runs in its own read-only transaction before the Drive pass, not under the account lock inside `purge()`. If `admin_role` flips during the Drive pass, that run still purges. The window is small (one Drive pass), and the check also runs on every claim. If you want it airtight, repeat the check inside the purge transaction after `lockAccount`.
- 💭 2. If `TUDO_OWNER_SUB` is unset or invalid, the CLI silently passes `ownerSub: null`. Scheduling already refuses the owner, so this is defence in depth only. A CLI test asserting that `ownerSub` is forwarded, or failing closed under `--apply`, would lock it in.
- 💭 3. A protected job is deferred on every runner tick and never ends, which logs `protected` each time. That is acceptable for v1 because an admin can cancel it.
- 💭 4. `OutfitsModal.test.tsx › try-on: the notice accepted on one card is not shown on another` flaked once under full-suite load (see Checks). It is unrelated to this ticket and may need its own BUG ticket if it happens again.

### Follow-ups (out of scope)
- The claim query still compares `purge_after` against the app clock (impl-log Attempt 2, Decision). The insert-time DB-clock guard covers the shortening risk. Switching the claim to `now()` would need test-clock changes.
- Possible BUG ticket for the OutfitsModal flake (Nit 4).

### Blockers from review agents (orchestrator, attempt 2)
A 🔴 in security-review.md Attempt 2 turns this PASS into REWORK. Rework attempt 3 (last one allowed) fixes:
1. 🔴 1: the DB tests use a fixed clock of 2026-12-14T20:00Z, which the new insert-time DB-clock guard rejects after 20:05 UTC. Anchor the test clocks to the real time (or the DB now()) and assert relative values.
2. 🟡 2: a protected deferral leaves the job in `purging`. It cannot be cancelled, the admin stays write-blocked, and it purges silently once protection lapses. On `protected`, end the job (state `cancelled`, finished_at, cancelled_by = requested_by or a system id, guarded on id+attempts) and write an audit row with a reason. Test that the job is cancelled and isWriteBlocked is false.
3. 🟢 5 (cheap): check the owner even when the accounts row is missing.
4. 🟢 7 (cheap): the CLI exits 2 with `config error: TUDO_OWNER_SUB` when the variable is set but invalid.

## Attempt 3 — 2026-12-14
Verdict: PASS

Reviewed in `/home/user/TuDoCuaTui-b-F-1204.1` on branch `ticket/F-1204.1` at `20a214c`. The code under review is `5c640a4`; `20a214c` changes only `ticket.md`. Attempt 3 touches only `server/accountDeletion.js`, `server/account-deletion.js`, the two deletion DB test files, `server/account-deletion.cli.test.ts` and impl-log.md. The migration is unchanged.

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm build`: exit 0
- `pnpm test` with TEST_DATABASE_URL set (local bc2 cluster) and OPENAI_API_KEY unset. Run 1: exit 1, `Tests 1 failed | 3400 passed (3401)`. The one failure was `server/ai/renderRoute.db.test.ts > two concurrent redraws of the same render -> 1 fetch`, a 2 s `until()` timeout. This is the known flake BUG-018, and this ticket does not touch that file. The file passed 3 of 3 solo re-runs (29/29 each). Run 2 of the full suite: exit 0, `Test Files 230 passed (230)`, `Tests 3401 passed (3401)`.
- DB tests ran, none skipped: a verbose run of `server/accountDeletion*` and `server/account-deletion*` passed 52 of 52 tests in 4 files.
- My results match impl-log Attempt 3: 3401 tests, which is 3400 plus the new CLI test.

### Blockers from review agents (orchestrator, attempt 2): verification
- [x] 1. 🔴 The test clocks follow the real time. `server/accountDeletion.db.test.ts:15,24,82` sets `base = nowMs()` (Date.now() truncated to the second) in each `beforeEach`. `server/accountDeletionRun.db.test.ts:24,169-170` resets `T0`/`PURGE_AT` from Date.now() in each `beforeEach`. Every expected date is now computed from these values, for example `at(base + 168 * H)` and `at(base + 24 * H)`. No assertion was dropped: the replaced literals map one to one onto derived values. Grep finds no `2026-12-…` literal left in either DB file. The only one left is in the pure `server/accountDeletion.test.ts:74-85`, which tests the `toDeletionStatus` mapper and never touches the DB. Every insert in these files uses `scheduled_at` = the test clock, which starts at the real time and only moves forward, so the DB `now() - 5 min` guard no longer depends on the date the tests run. The crash-recovery loop resets `clock = T0` within the same test, which takes seconds, well inside the 5-minute window. `app.db.test.ts` schedules through the app's default `now = Date.now`.
- [x] 2. 🟡 A protected job is now cancelled and audited instead of left in `purging`. `server/accountDeletion.js:257-272` `cancelProtected` sets `state = 'cancelled'`, `finished_at`, `cancelled_by = requested_by` and `lease_expires_at = null`. The update is guarded on `id`, `attempts` and `state = 'purging'`, and the audit row is written only when that update hits a row. The audit is `account.delete_cancelled` with `oldValue.purgeAfter` and `newValue { reason: "protected" }`. Both the cancelled row and the audit row are allowed by the existing CHECKs, the update policy and the trigger (no frozen column changes). The caller is at `:311`. Test: `accountDeletionRun.db.test.ts:218-247` `expectEnded` checks the admin_role case first and then the owner case after a fresh schedule. For each it asserts that the snapshot is unchanged (nothing purged), the latest job is `cancelled` with `cancelled_by = OWNER_A` and a non-null `finished_at`, `isWriteBlocked(A)` is false, and the n-th `account.delete_cancelled` audit row carries `reason: "protected"`. It passed.
- [x] 3. 🟢 The owner check now runs when the accounts row is missing. `server/accountDeletion.js:302-309` no longer short-circuits on `target &&` and passes `adminRole: target?.adminRole ?? false`. `protectedReason` checks the owner first, so a missing row with `userId === ownerSub` now returns `owner` and the job is cancelled. No test covers the missing-row case (Nit 1). The code path is one line, and `protectedReason`'s owner branch has a unit test.
- [x] 4. 🟢 The CLI exits 2 on an invalid `TUDO_OWNER_SUB`. `server/account-deletion.js:68-73` prints `config error: TUDO_OWNER_SUB` and returns 2 when the variable is set but `toUserId` rejects it. This happens before any pool or Drive client is created, and the message does not echo the value. An unset or empty variable still means `ownerSub = null`. Test: `account-deletion.cli.test.ts › a set but invalid TUDO_OWNER_SUB exits 2 …` asserts exit 2 and that the only stderr line is exactly that message. It passed.

### Acceptance criteria
The criteria are unchanged from Attempt 1, and all of them are still met. The full suite is green on run 2 and the Attempt 1 evidence tests still pass (E3 schedule refusals, T4 write gate, CLI exits, runner and crash recovery). The only behaviour change is at purge time: a job whose account became protected now ends as `cancelled`. Before, it was deferred forever. This matches the Safeguards ("cannot be deleted", "an audit entry when … cancelled") and the gate contract (only `scheduled`/`purging` block writes).

### Issues
None.

### Scope
Every file changed in attempt 3 is in the plan's file list, and each change is for one of the 4 blockers. The working tree also has an uncommitted change to `work/tickets/F-1204.1/security-review.md` that I did not make (orchestrator bookkeeping).

### Rules (CLAUDE.md)
No violations found. R7: nothing outside the 4 items. R8: items 1, 2 and 4 have tests. For item 3, see Nit 1.

### Blockers from review agents
None remaining. The 4 attempt 2 items are resolved as shown above.

### Nits (do not block)
- 💭 1. No test covers a protected owner whose accounts row is missing (item 3). Deleting A's accounts row before `runDue` with `ownerSub = A` and asserting `expectEnded` would lock this in.
- 💭 2. The test title `re-checks protection at purge time … -> deferred protected` still says "deferred". `runDue` also counts a protected cancellation as `deferred: 1`, because `process()` returns `"deferred"`. Renaming the title, or adding a `cancelled` count later, would make the report clearer.
- 💭 3. The protection check runs after the busy, render-pending and `drive_not_configured` defers. A protected job with no Drive configured is deferred rather than cancelled until Drive is set up. This is harmless.
- 💭 4. `accountDeletionRun.db.test.ts:544` compares `first_seen_on` with `Date.now() + 7 h` computed after the request. It could flake exactly at Vietnam midnight. This is unrelated to the clock rework.
- 💭 5. Attempt 2's Nit 1 still applies: the re-check is not under the account lock inside `purge()`.

### Follow-ups (out of scope)
- As in Attempt 2: the claim still compares against the app clock (decisions.md note), and a separate migration owner role.
- The BUG-018 renderRoute flake hit again in full-suite run 1.
