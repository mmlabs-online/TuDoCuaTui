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
