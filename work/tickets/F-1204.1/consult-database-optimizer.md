# Consult — database-optimizer (F-1204.1)

F-1204.1 consult: deletion engine for DB and Drive (read-only review; I ran no code and read no `.env*`)

## Findings

**1. User-data tables to clear.** Every table below has `user_id uuid not null`, except `ai_settings`, which has a primary key on `user_id`.

| Table | Notes |
|---|---|
| `items` | Unique on `(user_id, id)`. |
| `locations` | `items.location_id` and `locations.parent_id` use `on delete set null`. |
| `item_photos` | Has `drive_file_id` and a legacy `storage_path`. |
| `wear_logs` | |
| `ai_settings` | Per-user. BYOK was purged in an earlier migration. |
| `suggest_cache` | Primary key `(user_id, day, ...)`. The ticket list does not name it. Include it. |
| `tryon_renders` | `drive_file_id` for ready rows. `pending` rows hold a lease in `claim_expires_at`. |
| `credit_grants` | |
| `credit_ops` | |
| `accounts` | Planned in F-1203.1, with email and last sign-in. It holds personal data. Delete it only as the final step, and keep the "approved" state elsewhere, as described under Risks. |

- `items`, `item_photos` and `wear_logs` are linked by the composite FK `(user_id, item_id)` with `on delete cascade`. Deleting `items` therefore cascades to photos and wear logs.
- Do not rely on the cascade for Drive. Read the `drive_file_id` values first and delete the files before the rows (see section 4).
- App-wide tables with no `user_id`, which the engine must not touch:
  - `credit_settings`
  - `ai_app_keys`
  - `ai_config` and its audit table
  - `character_refs`
- `ai_spend_ops` has no user column at all. It was designed that way (D53) and it has no delete policy. OQ-32 is already met by the schema. The engine must never touch it, and a test should assert this: the row count and sum for the period are unchanged.
- `admin_audit` is append-only, with guard triggers on update, delete and truncate. It has `target_user_id`, but OQ-29 says to keep those entries indefinitely. The engine does not touch it, and it must not try (the trigger would raise).
- The engine should write its own audit row, `account.delete`, with counts only. Add a new writer value to `ADMIN_AUDIT_WRITERS` and an `alter policy admin_audit_insert` in the same migration. `adminAudit.db.test.ts` checks that the two lists match.
- The audit action format is `^[a-z0-9_]{1,32}\.[a-z0-9_]{1,31}$`, so `account.delete` passes.

**2. Drive files.**
- Per-user folder: `TuDoCuaTui/<user_id>/`, tagged `app=tudo-folder` with `userId`.
- Photos: `app=tudo`, and `item_photos.drive_file_id` points at them.
- Renders: `app=tudo-render`, with `userId` and `renderId` in `appProperties`. They live in the render folder, per `renderFiles.js`.
- Drive helpers already in place:
  - `drive.deleteFile(id)`.
  - `userFolderQuery(userId)` in `drive.js`.
  - `taggedFilesQuery` and `renderFilesQuery`, which are folder-scoped, exclude folders and require the tag.
- The README rule is to delete files only and never the folder. Keep to it. Leave the empty user folder behind.
- Two sources of file ids:
  - DB rows (`item_photos.drive_file_id`, `tryon_renders.drive_file_id`).
  - A Drive listing of the user's folder, filtered to the `app=tudo` tag and to files only. The listing catches files that are orphaned in the DB, such as an upload that crashed before its row was written. It is the source for the "tagged files for the sweep" wording in the AC.
- Delete the files before the rows that reference them. If a Drive delete fails, the row stays, so a re-run finds the id again. That is crash safety with no extra state.
- Rendered files already in the folder that fall outside the grace window are covered by the existing sweeps. Use the same folder-scoped listing, and recheck the tag in code as the sweep does.

**3. `withUser` and maintenance wrappers (`server/db.js`).**
- `withUser` sets `app.user_id`, so the `owner_only` policy lets the engine delete the target user's rows with a normal per-user transaction. No new RLS policy is needed on the user tables, and the engine never needs a bypass.
- `tudo.maintenance` is set to `''` in `withUser`, so the grace-period check cannot depend on it.
- Admin and system paths each have their own wrapper and value (`credit-admin`, `app-keys`, and so on). The job table needs the same pattern: a `withAccountDeletion` wrapper with the value `account-deletion`.
- The wrapper pins `app.user_id = ''` and uses `readOnly` as a parameter. Add the value to `MAINTENANCE_TASKS` only if it is read-only. Otherwise it is a standalone wrapper, like `withCreditAdmin`.

**4. Deletion job table (crash safety).** Proposed `account_deletions`, one row per user:
- `user_id uuid primary key`. One job per user makes repeat requests idempotent.
- `state text`, one of `scheduled`, `running`, `done`, `cancelled`.
- `scheduled_at`, `purge_after` (= `scheduled_at + interval '7 days'`), `started_at`, `finished_at`.
- `requested_by uuid`. For F-104 this is the user themselves.
- `phase text`, a cursor: `drive_renders`, `drive_photos`, `rows`, `accounts`, `done`.
- `attempts int` and `lease_expires_at timestamptz`. A runner claims the job by setting the lease. A crashed runner's lease expires and the next run takes over. This is the same shape as `tryon_renders.claim_expires_at`.
- `counts jsonb`, small, counts only.
- No file ids, no names, no item content. The privacy boundary applies.
- Each phase is idempotent:
  - Drive phase: list the files, delete each one, and treat "404 / already gone" as success.
  - Rows phase: `delete ... where user_id = $1` in small batches, each in its own transaction.
- The runner loops over the phases. After each phase it updates `phase` in the same transaction as the delete, so a crash replays at most one batch.
- Re-run on a `done` job does nothing (a test asserts this).
- Dedicated driver: add `server/deletion-worker.js`, modeled on `render-sweep.js`. It is a CLI or timer, not part of the request path. A cron or in-process timer picks up due jobs (`purge_after <= now()`, `state in ('scheduled','running')`).
- F-1204.2's admin route only schedules or cancels. It never deletes inline.

**5. RLS for the job table.**
- `enable` plus `force row level security`, as everywhere else.
- No `user_id`-based policy. The person being deleted must not read or touch their own job.
- Policies keyed on `current_setting('tudo.maintenance', true)`:
  - `account_deletion_read`: select when the value is `account-deletion`.
  - `account_deletion_insert`: insert with a check on the value and `state = 'scheduled'`.
  - `account_deletion_update`: update where the state is not `done` or `cancelled`.
- Delete: no policy. History stays, and the row holds only the user id and counts.
- Also: `check (purge_after = scheduled_at + interval '7 days')`, so the grace period cannot be shortened by a bug.
- Cancel is an update to `state = 'cancelled'`, allowed only before `running`.
- Test that a normal `withUser` session sees zero rows in the table.

**6. Blocking writes during the grace period, cheaply.**
- Preferred: one middleware check at the entry of write routes. It runs `select 1 from account_deletions where user_id = $1 and state in ('scheduled','running')` through the maintenance wrapper. Give it a short cache (about 30 s). When the job exists, answer 403 (or 423) for any non-GET `/api` request and for renders, suggest and AI calls.
- A DB-level guard would be stronger, but a trigger on every table is heavy.
- Cheaper hybrid: a `restrictive` RLS policy on the write tables. The policy would need to read the job table, and that table is not user-readable, so it would need a `security definer` helper function. This adds a lookup to every write. I recommend against it for v1.
- Reads can stay allowed, so the user can still see their data during grace.
- On the F-1203.1 `accounts` table, one column would do the same job: `accounts.deletion_scheduled_at`. The auth step already looks the account up (last sign-in, welcome approval), so the check costs no extra query. It needs the F-1203.1 plan to expose it.
- Recommended default: put the flag on `accounts` (read once per request) and use the job table as the source of truth. The middleware consults only the flag. Scheduling and cancelling update both in one transaction.
- Test: during grace, POST, PATCH and DELETE on items, uploads and renders return 403, GET works, and cancel restores writes.

**7. In-flight renders and uploads.**
- Recommended default: block new work, then refuse until the lease window passes.
  1. Scheduling sets the flag, so no new render or upload can start.
  2. The 7-day grace is far longer than any lease, so nothing is running when the purge starts.
  3. The runner still checks `tryon_renders where state = 'pending' and claim_expires_at > now()` for the user. If any exist, it defers, setting `attempts + 1` and a next-try time, and tries again.
- That means "wait", not "refuse". Pick wait: a refusal would leave the job half-done and need an operator.
- Upload side: a photo upload creates the Drive file, then the row. The write block stops new ones. For one that raced the flag, the folder listing in the Drive phase catches files with no row. Run the Drive listing a second time after the rows are gone, to catch an orphan created during the run.
- A late render completion after the rows are deleted would insert a Drive file for a deleted user. The `renders.js` completion path should update by `(user_id, cache_key)`. If zero rows are updated, delete the Drive file it just created. Check that this path exists, and add it if not.
- Tests: pending lease held, so the runner defers. After the lease expires, the pending row is removed, then the job finishes. A stale `pending` row is already cleaned on the next claim.

**8. Re-joining (OQ-33).**
- After deletion, the user's `credit_grants` welcome row is gone, so a new sign-in would see "no welcome grant" and, under D53, wait for approval. That already gives a new account.
- The risk is the opposite: a missing `accounts` row could be auto-created as approved or as a first sign-in.
- Verify in F-1203.1 that the approval state lives in a row that the engine deletes in the `accounts` phase. Then the next sign-in creates a pending account.
- The welcome-farming guard (D61) works only if the old welcome grant is gone. Both must be deleted together.
- One edge: `credit_grants_welcome_once` is a unique index on `user_id`. After deletion nothing blocks a new grant, so approval is the only gate. That matches OQ-33.

## Recommendations

1. **Split the ticket (architect estimated L; the ticket allows it).** Suggested split:
   - A: migration for `account_deletions` and policies, the `withAccountDeletion` wrapper, the audit writer value, the write-block middleware, and schedule and cancel functions (AC 4, 6).
   - B: the worker, Drive and DB phases, and the in-flight handling (AC 1, 2, 3, 5).
   - Both need a plan-approval gate because they are High risk (`db/migrations`).
2. **Order of work in the worker.** Mark `running`, then:
   1. Renders: Drive files first, then rows.
   2. Photos: Drive files, then rows.
   3. A final listing of the user folder for strays.
   4. Delete the rest: items, locations, wear logs, suggest cache, settings, credit ops and grants.
   5. Delete `accounts`.
   6. Write the `account.delete` audit row and mark `done`, in one transaction.
3. **Write the DB test as a table sweep.** Query `information_schema` for every column named `user_id` and assert zero rows remain for the deleted user. Keep an allowlist of exemptions (`admin_audit`, the job table), so a future table with `user_id` fails the test until someone handles it. This answers "every user-data table" for good.
4. **Isolation test (AC 2).** Two users, delete one, and assert the other's rows and Drive files are unchanged. The Drive mock should reject any delete of a file that does not carry the target's `userId`, folder or id.
5. **Drive safety.** Delete only ids that came from this user's rows or from the user's own folder listing, and recheck the tag and `userId` in code before each delete (as the sweeps do). Never call a folder delete or trash.
6. **Spend meter (AC / OQ-32).** Assert the unchanged `ai_spend_ops` count and sum after a deletion. Do not add a `user_id` column to it.
7. **Add `suggest_cache` and `accounts`** to the ticket scope list. Also mention `ai_settings` explicitly in the test.
8. **Crash test.** Inject a failure after each phase, re-run, and assert the end state is identical to an uninterrupted run. A second re-run changes nothing and writes no second audit row.
9. **Shared API with F-104.** Export `scheduleDeletion(userId, requestedBy)`, `cancelDeletion(userId)` and `runDeletion(jobId)`, so F-1204.2 and F-104 only call them.

## Risks

- **High path.** The migration needs Ming's approval at the plan gate. Never edit an applied migration.
- **Dependency on F-1203.1.** Both the write-block flag and the re-join behaviour rely on the shape of the `accounts` table. Align the two plans first, or the job table carries a copy of the flag.
- **Drive deletes are permanent.** A wrong id means data loss. Guard with the tag and `userId` check, and the isolation test.
- **`cascade` and `set null`.** Deleting `locations` before `items` triggers `set null` updates on items (`update` on user rows). Delete in the order above, or delete `items` first.
- **Lease/clock skew.** The 7-day grace is long enough that clock skew does not matter. A short lease on the job does matter. Keep it above the longest Drive phase batch.
- **Large accounts.** Up to 500 photos plus renders means roughly a thousand Drive calls. Batch the deletes and respect Drive rate limits (retry with backoff on 403/429, as `drive.js` may already do).
- **Credit and spend consistency.** Spend rows with state `reserved` for a deleted user's in-flight call can be settled later by the provider path. That path uses `ai_spend_ops` only, not `credit_ops`, so nothing breaks. A refund against a deleted `credit_ops` row would no-op. Check that a missing row is treated as "nothing to refund" and does not throw.
- **Audit trail.** The `account.delete` row keeps `target_user_id`. That is a pseudonymous id, kept by OQ-29.

## Open questions (with suggested defaults)

1. **Who can cancel during grace?** Default: admin or owner only (OQ-31 says "cancellable by the owner"). For F-104, the user themselves can cancel.
2. **What does the user see during grace?** Default: reads still work; a banner and 403 on writes with a clear Vietnamese message (UI in F-1204.2 or F-104, not in this ticket).
3. **Where does the write-block flag live?** Default: `accounts.deletion_scheduled_at` if F-1203.1 plans the table in time, otherwise a lookup of the job table with a 30 s cache.
4. **Immediate purge for operator emergencies?** Default: no. Keep 7 days. Ming can lower `purge_after` by hand in the DB.
5. **Is the in-flight policy "wait" or "refuse"?** Default: wait (defer the job until pending leases expire). A deletion never fails because of a render.
6. **Does `suggest_cache` count as user data?** Default: yes, delete it.
7. **Is the empty user Drive folder removed?** Default: no (README rule). It stays and is reused if the person re-joins with the same user id. Confirm that reuse is acceptable under OQ-33 ("starts empty"). It is empty, so yes.
8. **Does the mmlabs Identity account stay?** Default: yes, as the ticket says. The person can sign in again as a new, pending account.
9. **Should F-104 be scheduled with this ticket?** Default: no. Ming decides (OQ-34). Build the shared engine API only.

Key files:
- `/home/user/TuDoCuaTui-b-F-1204.1/server/db.js`
- `/home/user/TuDoCuaTui-b-F-1204.1/server/drive.js`
- `/home/user/TuDoCuaTui-b-F-1204.1/server/ai/renders.js`
- `/home/user/TuDoCuaTui-b-F-1204.1/server/ai/renderFiles.js`
- `/home/user/TuDoCuaTui-b-F-1204.1/db/migrations/20261122140000_ai_spend_meter.sql`
- `/home/user/TuDoCuaTui-b-F-1204.1/db/migrations/20261213140000_admin_audit.sql`
- `/home/user/TuDoCuaTui-b-F-1204.1/db/migrations/20261212120000_tryon_renders.sql`
- `/home/user/TuDoCuaTui-b-F-1204.1/db/migrations/20261122120000_credit_ledger.sql`
