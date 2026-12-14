# Security review — F-1204.1

## Attempt 1

## Security review: F-1204.1 (account deletion engine), attempt 1

**Verdict: no blockers.** The things that matter most hold up. There are 2 should-fix items (grace period, and a protection re-check at purge time) and a few notes. Severity key: 🔴 blocker, 🟡 should-fix, 🟢 note.

**How I reviewed it:** I only had Read, Grep and Glob, no Bash. So I did not run `git diff origin/main...HEAD` and did not run the checks or the `*.db.test.ts` files. I read the listed files directly in /home/user/TuDoCuaTui-b-F-1204.1. I did not open any `.env*` file.

### Findings

**🟡 1. Code can still shorten the 7-day grace.**
- Files: `db/migrations/20261214130000_account_deletions.sql:28`, `:45-47`; `server/accountDeletion.js:350-364`, `:466-477`.
- The check `purge_after = scheduled_at + interval '168 hours'` only fixes the gap between the two columns. `scheduled_at` comes from the app's injectable `now` (`createApp({ now })`, CLI `now = Date.now`), not from the database clock.
- **Risk:** a backdated `now`, or a clock-skew bug, inserts a job that is already due. The runner then claims it on its next tick, comparing against the same app-supplied `$1`.
- The update policy `account_deletions_update` allows any column change while state is `scheduled`/`purging`. So an `UPDATE ... set scheduled_at = X, purge_after = X + 168h` with X in the past passes both the policy and the check. Nothing in the database freezes these values.
- **Fix:**
  - Add a `BEFORE UPDATE` trigger on `account_deletions` that raises 23514 when `user_id`, `requested_by`, `scheduled_at` or `purge_after` changes. The code never needs to change them.
  - Add a database-clock guard. Either add `and purge_after <= now()` to the claim query next to `$1::timestamptz`, or add a `BEFORE INSERT` trigger that rejects `scheduled_at < now() - interval '5 minutes'`.
  - Either guard means the DB tests must use a clock near real time (today's fixed `2026-12-14T20:00Z` would break). If Ming accepts app-clock trust, record that in `work/decisions.md`.

**🟡 2. The runner never re-checks protection before purging.**
- Files: `server/accountDeletion.js:257-291` (`process`), `:338-356`.
- Owner/self/admin protection runs only inside `schedule`.
- **Risk:** `GET /api/auth/me` is not gated, so `touch` can set `admin_role = true` during the 7-day grace (an admin role granted after scheduling). The purge still deletes that account. The same happens if `TUDO_OWNER_SUB` changes while a job is pending. The engine also has `ownerSub` available here, while the CLI passes none.
- The safeguard text says admin accounts "cannot be deleted". Checking only at schedule time leaves a 7-day window.
- **Fix:**
  - In `process()`, before `busy`/Drive, read `readDeletionTarget` in `withAccountDeletion`. If `adminRole` is true, or `ownerSub` is set and `user_id === ownerSub`, defer with code `protected` and never purge.
  - Pass `ownerSub` from the environment in the CLI too, `server/account-deletion.js:71-78`.
  - Add a DB test: schedule, set `admin_role = true`, run `runDue` past the deadline, and check that no row is deleted.

**🟢 3. Files referenced by database rows are deleted without the tag check.**
- File: `server/accountDeletion.js:165-172`, `:184-190`.
- `drive_file_id` values from A's `item_photos`/`tryon_renders` go straight to `deleteFile`. They skip `isOwnFile` and are not checked to be files rather than folders.
- **No current exploit:** `drive_file_id` is only written server-side (`photos.js:310`, `renders.js:130`). Restore does not accept it. The existing per-item deletes (`photos.js:95-98`, `renderFiles.js:92-95`) work the same way.
- **Residual risk:** a corrupted or mis-migrated row holding a folder id would permanently delete that folder and its contents. That breaks the "never a folder" rule and could touch other users.
- **Optional hardening:** keep only refs whose metadata (`mimeType`, `appProperties.userId`) shows a non-folder tagged with A. Untagged legacy root files would then need an explicit allowance.

**🟢 4. A failed Drive listing is counted as one leftover file.**
- File: `server/accountDeletion.js:180-182`.
- `driveLeftovers` is then a mix of failed listings and failed deletes. This is not a security issue, but the audit counts are less exact. A separate `driveListFailed` key, or a comment, would fix it.

**🟢 5. Read-only probes use the read-write purge context.**
- File: `server/accountDeletion.js:165`, `:265`.
- These two probes only read, but they run in `withAccountPurge`, which is read-write and allows deletes and inserts on A's tables.
- A `{ readOnly }` option on `withAccountPurge`, used for both probes, would keep the pinned write context to the single purge transaction.

**🟢 6. A doc comment overstates what is special about the purge context.**
- File: `server/db.js:327`.
- It calls `withAccountPurge` "the only context that pins a user AND sets a maintenance value". F-1203.1's `account-touch` also pins `app.user_id` (`20261214120000_accounts.sql:53-58`).
- The difference is that this is the only pinned context that can **delete** `accounts`/`credit_*`. Reword the comment.

**🟢 7. If the purge keeps failing after the Drive pass, the job gets stuck.**
- File: `server/accountDeletion.js:281-288`.
- This is a reliability point, not a security one. If the purge transaction keeps failing after the Drive pass (for example the 30 s `statement_timeout`), the files are gone and the rows remain. The job stays `purging` and the user stays write-blocked with no limit.
- Consider a `failed` count or alert after N failed purge attempts. Follow-up.

### Your focus questions
- **Who can use the combined purge context?** Only `server/accountDeletion.js`: `withAccountPurge` is called at :165, :197 and :265, and grep shows no other callers outside tests. The user id always comes from the claimed job row (`job.user_id`), never from a request. No HTTP route calls `schedule`, `cancel` or `runDue`. `handler.accountDeletion` is only used in-process by `index.js:82-84`. The one request-path call is `isWriteBlocked(userId)` with the authenticated user id (`api.js:208`).
- **RLS on `account_deletions`:** enabled and forced. Read, insert and update require `tudo.maintenance = 'account-deletion'`. There is no delete policy, and finished jobs (`done`, `cancelled`) cannot be updated. The test at `accountDeletion.db.test.ts:323-351` covers the user, other-maintenance and delete cases. See finding 1 for the columns that are not frozen.
- **The new delete policies:** on `accounts`, `credit_grants` and `credit_ops` they require `account-deletion` plus `user_id = app_user_id()`. `app_user_id()` returns NULL for `''` (`20261114200000_row_level_security.sql:15-16`), so the unpinned context deletes nothing. The test at `:353-363` confirms this, including that the other user's row survives. No existing policy matches `account-deletion` by accident. `admin_audit_insert` is widened to match `ADMIN_AUDIT_WRITERS` (`db.js:45-51`).
- **Write gate:** every `/api/*` request goes through `handleApi` (`app.js:184-225`). After the route match, every non-GET is gated before owner-only checks and routing (`api.js:199-217`). That covers restore, AI POSTs, items, photos and admin writes. If the lookup fails, the gate answers 503 rather than letting the write through.
  - Lazy grant creation on `GET /api/ai/credits` is not gated, as the plan accepts (A4). The purge takes `lockCreditUser` first, so a grant created during grace is deleted. One created after commit is the accepted re-join (OQ-33, Q4).
  - An upload already in flight when the job is scheduled is covered by `busy()` (`app.js:120-128`). The CLI uses `busy = 0`, which the README documents.
- **Drive:** tagged files must carry `app` in (tudo, tudo-render) and `userId === target` (`isOwnFile`). They are only searched in folders that `userFolderQuery` tags with the target. The listing queries exclude the folder mime type (`drive.js:85-111`). `listFiles` requests `appProperties` (`drive.js:540`). See finding 3 for the referenced-file path.
- **Owner/self/admin protection:** `schedule` checks owner and self before the transaction, then `admin_role` under `lockAccount` (`accountDeletion.js:342-356`), and the gate never applies to the owner. The gap at purge time is finding 2. The `admin_role` limitation (Q1) is documented.
- **Audit rows:** counts only. They hold `{ purgeAfter }` for scheduled and cancelled, and `purgeCounts` (fixed integer keys) for completed (`accountDeletion.js:231-242`, `:381-386`, `:405-410`). No email, no item content. Older audit rows about the user hold amounts only.
- **CLI:** it is a dry run by default (`account-deletion.js:79-83`). It prints only `due/purging` or `done/deferred/failed`, uses fixed error strings, and its config errors list variable names only (`drive.js:60`, `:69`).
- **Logs:** they contain only event, request or job number, action, code and counts (`accountDeletion.js:129-135`, `api.js:210-214`). Drive errors are swallowed without logging the id. I found no user id, email or Drive id.

### Follow-ups (out of scope)
- F-104 must exempt its own self-cancel route from the gate (already noted in the plan).
- Alerting for jobs stuck in `purging` (finding 7).
- The Q4 monthly-grant farming on re-join is still an accepted risk.
