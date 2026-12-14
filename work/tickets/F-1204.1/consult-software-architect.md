# Consult — software-architect (F-1204.1)

# Consult: software-architect (F-1204.1, account deletion engine)

Read-only. I read no `.env*` files and ran nothing. I read the existing `consult-database-optimizer.md` for this ticket. I agree with most of it and say below where I differ.

## Findings

1. **The schema already does most of the work.**
   - Tables keyed by user: `items`, `item_photos`, `wear_logs`, `locations`, `ai_settings`, `suggest_cache`, `tryon_renders`, `credit_grants`, `credit_ops`, plus the planned `accounts` (F-1203.1).
   - `ai_spend_ops` has **no user column** (`20261122140000_ai_spend_meter.sql`) and no delete policy, so OQ-32 is already met. The engine must not touch it.
   - `admin_audit` is append-only with guard triggers. It keeps `target_user_id` indefinitely (OQ-29).
   - The composite FKs `(user_id,item_id) on delete cascade` mean deleting `items` also removes `item_photos` and `wear_logs`. Deleting `locations` before `items` would fire `set null` updates, so delete `items` first.
   - `suggest_cache` is missing from the ticket's scope list. It must be included.

2. **Existing deletes go DB first, then Drive, and lean on the sweeps.**
   - `photos.js` (`deleteDriveFiles`) and `renderFiles.js` (`deleteRenderFiles`) commit the row delete, then delete the Drive file as best effort. A failure leaves a tagged file with no row.
   - `photo-sweep.js` (`app=tudo`, no `item_photos` row, older than its grace) and `render-sweep.js` (`app=tudo-render`, no row) remove those leftovers. Both walk every user subfolder.
   - So the AC's "tagged files for the sweep" needs **no new tag**: an `app=tudo` or `app=tudo-render` file with no referencing row is already a sweep candidate.
   - Caveat: the sweeps are manual CLI runs today. M-68 says "Scheduling the sweep is a follow-up in the deployment repo."

3. **In-flight work is already fenced at the DB level.**
   - Upload (`photos.js` ~279-314): the Drive file is created first, then the row is inserted under `withLockedItem`. If the item is gone, the upload deletes its own file.
   - Render (`renders.js` `completeRender`): returns null when the pending row is gone, and the caller deletes the file.
   - `deleteAllRendersOn(client, userId)` already exists "for account deletion, F-104".
   - Per-user in-memory slot counters exist (`inflight.js` `count(userId)`): `photoSlots`, `renderSlots`, `tagSlots`, `suggestSlots` and backup slots in `app.js`. The server is one process, so a runner inside it can read them.

4. **There is one obvious place for a write gate.** In `server/api.js` ~188-192 (`const write = method !== "GET"` and the origin check), every non-GET `/api` request passes one point before routing.
   - This misses one writer: `GET /api/ai/credits` creates monthly and welcome grant rows lazily (`credits.js` ~55-72), under the advisory lock `lockCreditUser` (`creditLock.js`).
   - `POST /api/restore` is a non-GET, so the gate covers it.

5. **The RLS context is split.**
   - `withUser` pins `tudo.maintenance=''`. Every admin or system path has its own wrapper with its own maintenance value (`db.js`).
   - Deleting the user's rows, updating the job row and writing the audit row atomically needs a new combined context: `app.user_id = target` **and** `tudo.maintenance = 'account-deletion'`. Nothing like that exists today, so it is a security-review point.

6. **Re-joining works through lazy grants.**
   - Once `credit_grants` is gone, the next credits call inserts a **pending** welcome row (`on conflict ... do nothing`). Approval is needed again with no new code (OQ-33).
   - The same path also creates an approved monthly grant for the current month. That is a small amount of farmable credit (see Risks).

7. **Drive layout.**
   - Each user folder is tagged `app=tudo-folder,userId`. Photos carry `{app:'tudo', photoId, itemId, userId}`. Renders carry `{app:'tudo-render', renderId, userId}` and live in the same user folder.
   - The README rule is never to delete or trash the folder. The empty folder stays and is reused on re-join.
   - Legacy photos from before T-021 may still sit in the root folder, so a listing of the user folder alone is not complete.

## Recommendations

**R-A. Engine shape: a durable job row, plus a runner inside the Node server that wakes on a timer (scheduled sweep). Do not complete at request time.** (AC 3, AC 4)
- Why not request time: an abandoned account never sends another request, and the admin may never reopen the screen. Purging inside an admin request would also be slow, with up to about 1,000 Drive calls.
- Add `server/accountDeletion.js` exposing `createAccountDeletion({ pool, drive, folders, slots, now, log, ownerSub })`.
- `index.js` starts an unref'd interval, for example every 10 minutes plus once 1 minute after boot, that calls `runDue()`. Shutdown clears it.
- Ship the same `runDue` as a CLI (`node server/account-deletion.js [--apply]`, dry run by default like the sweeps) for manual runs.
- Jobs are claimed with `update … set lease_expires_at = $now + 15 min … where state in ('scheduled','purging') and purge_after <= $now and (lease is null or lease < $now) … for update skip locked`, the same lease idea as `tryon_renders.claim_expires_at`.
- Pass `now` in everywhere, as other modules do with `nowIso`, so tests can jump past the 7 days.

**R-B. Job table `account_deletions`** (new migration, High). I agree with the database consult except for one change: use a **partial unique index** `(user_id) where state in ('scheduled','purging')` instead of a user_id primary key. With a PK, an account that re-joins and is deleted a second time could not get a new job.
- Columns: `id`, `user_id`, `state` (`scheduled` | `purging` | `done` | `cancelled`), `requested_by`, `scheduled_at`, `purge_after` with `check (purge_after = scheduled_at + interval '7 days')`, `started_at`, `finished_at`, `attempts`, `lease_expires_at`, `drive_failures int`, and `counts jsonb` holding counts only.
- RLS is forced. Policies key only on `tudo.maintenance = 'account-deletion'`, with no delete policy. A `withUser` session sees 0 rows (test).
- Add `'account-deletion'` to `ADMIN_AUDIT_WRITERS` and `alter policy admin_audit_insert` in the same migration. `adminAudit.db.test.ts` checks that the two match.

**R-C. Purge order: Drive first, then every row deleted in one transaction that also sets `done`.** This differs from the "rows first, then Drive" pattern. Reason: the write gate lifts at the same moment the DB becomes empty, so a re-join can never race the Drive cleanup. (AC 1, AC 3, AC 6)
1. **Claim the job.** Set `state = 'purging'` and `started_at`. Cancel is no longer allowed from here.
2. **Wait for in-flight work** (see R-E).
3. **Drive pass.** It stores nothing and can be repeated safely. The candidates are the union of:
   - `drive_file_id` from the user's `item_photos` and `tryon_renders` rows, read under `withUser`, which covers files left in the root folder; and
   - a listing of the user's folder (`userFolderQuery`, then `taggedFilesQuery` and `renderFilesQuery`).

   Before each delete, check in code that the tag and `appProperties.userId === target`. The DB-row ids are already scoped to the owner by RLS. Treat 404 as success. Never call a folder delete or trash. If a delete fails, count it, then retry with backoff on the next run, up to `attempts` = 5 runs (about 1 hour). After that, carry on.
4. **One transaction (`withAccountPurge(pool, userId, fn)`, the new combined context):**
   - Take `lockCreditUser(userId)` and the photo-quota advisory lock. This serialises against lazy grants and uploads.
   - Delete in this order: `tryon_renders`, `items` (which cascades), `locations`, `suggest_cache`, `ai_settings`, `credit_ops`, `credit_grants`, `accounts`.
   - In the same transaction, insert the `account.delete_completed` audit row (counts only, plus `driveLeftovers`) and set the job to `done`.
   - Any Drive file whose delete failed is now unreferenced and tagged, which is what the existing sweeps remove.

   One transaction suits this size (at most 500 photos). Check that each statement stays under `statement_timeout` 5 s, or raise it locally inside this transaction.
- If a crash happens before step 4, the next claim repeats steps 2-4. A crash during step 4 rolls back. Once the job is `done`, `runDue` skips it, so a repeat does nothing and writes no second audit row.

**R-D. Block writes during grace at the request level, with the DB as source of truth and no cache.** (AC 4)
- In `api.js`, right after the origin check: if `write && await deletion.isWriteBlocked(userId)`, answer `403 account_deletion_pending`.
- `isWriteBlocked` is one lookup on the partial index (`state in ('scheduled','purging')`) through the maintenance wrapper. It runs only on non-GET requests, which are rare, so no cache is needed and there are no stale-cache bugs.
- Reads and `GET /api/backup` stay open, so the person can still export their data.
- Lazy grants during grace are allowed. They are serialised against the purge by `lockCreditUser` (R-C step 4).
- Do not add an RLS or trigger guard on every table in v1. I agree with the database consult here.
- The database consult proposed a flag on `accounts`. I recommend against it: that row is deleted and recreated, and putting the flag there makes this engine depend on F-1203.1's sign-in upsert.

**R-E. In-flight renders and uploads: wait.** (AC 5)
- In step 2 the runner defers the job (`attempts + 1`, retry on the next tick, no error) when any of these is true:
  - `photoSlots.count(u)`, `renderSlots.count(u)`, `tagSlots.count(u)`, `suggestSlots.count(u)` or the backup slots count is above 0;
  - a `tryon_renders` row is `pending` with `claim_expires_at > now`.
- Once a lease has expired, the runner deletes the pending row itself.
- Because the gate is closed for 7 days, this almost never fires, so a deletion never fails because of a render. Refusing would leave a half-finished job that needs an operator.
- The DB fences from Finding 3 remain the backstop.
- Test with a held slot or live lease (the runner defers), then release it (the job completes).

**R-F. Re-join.** No new mechanism is needed.
- Deleting `credit_grants` together with `accounts` means the next sign-in builds a fresh `accounts` row and a pending welcome grant.
- Test: purge, then call credits as that user. Expect `welcome: "pending"`, 0 items, and the approval list showing the user again.
- The user folder is reused and is empty.

**R-G. The interface F-1204.2 (and later F-104) calls.** The route only does auth, safeguards and the typed-confirmation check. It never deletes anything inline.
```js
createAccountDeletion({ pool, drive, folders, slots, now, log, ownerSub }) → {
  preview(userId)                      // { items, photos, renders, renderBytes, locations, wearLogs } aggregates only (E12 privacy)
  schedule(userId, { actorUserId })    // { status: 'scheduled'|'already_scheduled', purgeAfter }; refuses ownerSub (defence in depth);
                                       // job insert + audit 'account.delete_scheduled' in ONE tx (F-1202 rule)
  cancel(userId, { actorUserId })      // { status: 'cancelled'|'not_scheduled'|'too_late' }; only from 'scheduled'; audit in same tx
  status(userId)                       // { state, scheduledAt, purgeAfter, finishedAt, counts } — no Drive/item ids
  isWriteBlocked(userId)               // gate (R-D)
  runDue({ limit })                    // timer + CLI; returns { done, deferred, failed } counts
}
```
- The audit action names (`account.delete_scheduled`, `account.delete_cancelled`, `account.delete_completed`) pass the audit table's format check.
- For the completion row, `actor_user_id` is the job's `requested_by`.

**R-H. Tests, one per AC.** Use the `information_schema` sweep from the database consult: zero rows for any `user_id` column, with an allowlist of `admin_audit` and `account_deletions`. Also:
- a Drive mock that rejects deleting any file of another user;
- crash injection after each step, then a re-run;
- `ai_spend_ops` count and sum unchanged;
- gate: POST, PUT and DELETE give 403 while GET still works, cancel reopens writes, and `done` reopens writes.

**R-I. Split the ticket, since the estimate was L.** I agree with the database consult:
- **F-1204.1a:** migration, wrappers, `schedule` / `cancel` / `status` / `preview`, the gate and audit (AC 4).
- **F-1204.1b:** runner, Drive pass, purge transaction, in-flight wait and the re-join test (AC 1, 2, 3, 5, 6).

Both are High and need plan approval.

## Risks

- **New combined RLS context** (`app.user_id` plus a maintenance value in one transaction). This is new privilege plumbing, so it needs a security review. Only `accountDeletion.js` may call it; enforce that with the existing scoping test.
- **Sweeps are not scheduled.** Drive leftovers stay until someone runs the sweeps. The AC is met in code, but in production it depends on a Ming / deployment-repo step.
- **F-1203.1 coupling.** If the `accounts` upsert runs on every request, it is a write to a user table during grace and during the purge. It must take the same advisory lock (or `lockCreditUser`) or skip blocked users. Otherwise a row can reappear in the middle of the purge, which would break AC 1. The two plans must align.
- **Monthly-grant farming.** A re-join in the same month gets a fresh approved monthly grant (60 credits). The risk is low because deletion is admin-only and has a 7-day grace. Accept it for now, or have the purge write a marker that skips the monthly grant for that period.
- **Credit refunds against deleted `credit_ops` rows** from an AI call still in flight must behave as "nothing to refund" and not throw. Verify this in `credits.js`.
- **Drive deletes are permanent.** The `userId` check before each delete and the isolation test are the guard. Also expect Drive rate limits on about 1,000 calls, so use backoff.
- **In-memory per-user state survives deletion** (photo quota counters, rate limiter, folder cache). It is harmless; mention it in the plan.

## Open questions (suggested defaults)

1. **How does the runner run?** Default: a timer inside the server (every 10 minutes) plus a CLI. Alternative: cron in the deployment repo, like the sweeps.
2. **When is the Drive pass given up?** Default: after 5 runs (about 1 hour), purge the rows and leave the leftovers to the sweeps.
3. **Should leftovers get an extra tag?** Default: no. "Tagged and unreferenced" is already the sweep's rule, and a PATCH to add a tag could fail just like the delete.
4. **Status code during grace.** Default: `403 account_deletion_pending`. The Vietnamese copy and banner belong to F-1204.2 or F-104 (R6).
5. **Where does the write-block flag live?** Default: the job table only, looked up on writes. Not on `accounts`.
6. **Can a purge be cancelled once it has started?** Default: no. Cancel is only allowed from `scheduled`.
7. **Who can cancel?** Default: admin or owner, through F-1204.2. When F-104 ships, the user can cancel their own deletion.
8. **Should the monthly grant on re-join be blocked?** Default: accept it for v1 and record it as a follow-up.
9. **Statement timeout for the purge transaction.** Default: `set local statement_timeout = '30s'` inside that transaction only.

## Key files

- /home/user/TuDoCuaTui-b-F-1204.1/server/db.js
- /home/user/TuDoCuaTui-b-F-1204.1/server/api.js (gate at ~188-192)
- /home/user/TuDoCuaTui-b-F-1204.1/server/photos.js (upload fence ~279-314, `deleteDriveFiles`)
- /home/user/TuDoCuaTui-b-F-1204.1/server/ai/renders.js (`completeRender`, `deleteAllRendersOn`)
- /home/user/TuDoCuaTui-b-F-1204.1/server/ai/renderFiles.js
- /home/user/TuDoCuaTui-b-F-1204.1/server/ai/credits.js (lazy grants ~55-72)
- /home/user/TuDoCuaTui-b-F-1204.1/server/ai/creditLock.js
- /home/user/TuDoCuaTui-b-F-1204.1/server/inflight.js
- /home/user/TuDoCuaTui-b-F-1204.1/server/app.js (slot counters ~69-106)
- /home/user/TuDoCuaTui-b-F-1204.1/server/index.js (timer start and shutdown)
- /home/user/TuDoCuaTui-b-F-1204.1/server/photo-sweep.js
- /home/user/TuDoCuaTui-b-F-1204.1/server/render-sweep.js
- /home/user/TuDoCuaTui-b-F-1204.1/server/drive.js
- /home/user/TuDoCuaTui-b-F-1204.1/db/migrations/20261213140000_admin_audit.sql
- /home/user/TuDoCuaTui-b-F-1204.1/db/migrations/20261122140000_ai_spend_meter.sql
- /home/user/TuDoCuaTui-b-F-1204.1/work/tickets/F-1204.1/consult-database-optimizer.md
