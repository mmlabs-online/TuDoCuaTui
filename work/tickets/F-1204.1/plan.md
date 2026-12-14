Status: READY

# Plan — F-1204.1: Account deletion engine (whole scope, one ticket, one PR)

Ming, 2026-12-14 (batch 2026-12-14-1, Q5): "câu 5 không tách". The earlier split is gone. This ticket covers the job
table, write gate, schedule/cancel/status/preview, the runner (server timer + CLI), the Drive pass, the single purge
transaction, the in-flight wait, re-join and the completion audit row. It ships one High migration.

## Scope summary
- `docs/feature-list.md` E12, F-1204 (L553-565):
  > **F-1204.1 Deletion engine (shared with F-104):** removes one account's rows (items, photos, wear logs, locations, renders, AI-notice and per-user settings) and its Drive files (the user's photo folder and `app=tudo-render` files), in an order that survives a crash and can be re-run until done. Drive failures leave tagged files for the existing sweeps. What happens to credit ledger and spend rows is OQ-32.
  > **Safeguards (all required):** The owner's own account, the acting admin's own account and any other admin's account cannot be deleted from this screen (403 and no button). [...] Typed confirmation of the account identifier, not a click; the server checks it again. A grace period before the purge (OQ-31); during it the account is blocked from writing and the deletion can be cancelled. Idempotent: a repeated request does nothing extra; a re-run after a crash finishes the job. An audit entry when scheduled, cancelled and completed, with counts only.
  > **AC (L564):** after completion no row with that user id remains in user-data tables and no Drive file tagged with it remains, except the tagged files the sweep will remove (DB test plus a Drive mock test); deleting one account never touches another account's rows or files (test); deletion is refused while a render or upload for that account is in flight, or waits for it (the plan picks one).
- OQ-31 (L587, D61): "7 days between scheduling and purge, cancellable by the owner; the account cannot write during it."
- OQ-32 (L588, D61): "the user's credit balance and grants are deleted; app-wide spend meter rows are kept without the user id".
- OQ-33 (L589, D61): "A deleted person who signs in again is a new account. [...] the welcome grant needs admin approval again".
- OQ-29 (L591, D61): audit log "kept indefinitely (small table); entries about a deleted account keep only the user id and counts."
- Privacy boundary (L506-508): admin responses never contain photo, render or item contents, photo ids, Drive file ids or item ids.
- Ticket technical note: "Drive README: never delete or trash a user folder." Ticket scope: "Drive files (file by file, never the folder)".
- Ticket "Out of scope": admin route and screen (F-1204.2), the mmlabs Identity account, self-service delete (F-104).

Scope additions flagged (feature list wins; both follow from the listed scope and are not new features):
- `suggest_cache` holds per-user rows but the ticket list does not name it (both consults). It is deleted in the purge.
- `accounts` (F-1203.1, email = personal data) is deleted last in the purge transaction.

## Acceptance criteria → verification
Ticket ACs come first (T1-T6), then the engine criteria they rely on (E1-E8).

| # | Criterion | How the reviewer verifies it |
|---|---|---|
| T1 | After completion no row with that user id remains in user-data tables, and no Drive file for the user remains except tagged files left for the sweep. | `server/accountDeletionRun.db.test.ts › purge: information_schema sweep of every public table with a user_id column -> 0 rows for A (allowlist admin_audit, account_deletions); Drive mock holds no file of A` and `› Drive delete fails for one file 5 runs in a row -> purge completes, that file is still tagged app=tudo/userId=A, no DB row references it, counts.driveLeftovers = 1` |
| T2 | Deleting one account never touches another account's rows or files. | `server/accountDeletionRun.db.test.ts › two seeded users A and B: after A's purge every B row count and the B Drive files are unchanged; the Drive mock throws on any delete of a file whose userId tag is not A` |
| T3 | A re-run after a crash finishes the job; a repeat does nothing extra. | `server/accountDeletionRun.db.test.ts › crash at "claimed", at "drive_done" and inside the purge tx ("purge_deleted"): after the lease expires a re-run reaches the same final state as an uninterrupted run; one more runDue changes nothing (same row counts, no Drive call, still one account.delete_completed row)` |
| T4 | During the grace period the account cannot write: every non-GET `/api` request answers `403 account_deletion_pending`; GET still works; cancel reopens writes. | `server/app.db.test.ts › account deletion gate: scheduled user -> POST /api/items, PATCH /api/items/:id, DELETE /api/items/:id, POST /api/restore -> 403 account_deletion_pending and no row changed; GET /api/items and GET /api/backup -> 200; another user's POST -> 2xx; after cancel the same POST -> 2xx`; `server/app.test.ts › gate: isWriteBlocked true -> 403 for POST, handler not reached; GET never calls isWriteBlocked; isWriteBlocked throws -> 503 db_unavailable; owner never calls isWriteBlocked` |
| T5 | Deletion **waits** for an in-flight render or upload. | `server/accountDeletionRun.db.test.ts › busy(A) > 0 -> runDue returns deferred 1, no Drive call, no row deleted, job stays purging with lease cleared; busy(A) = 0 -> next run completes` and `› pending tryon_renders row of A with claim_expires_at > now -> deferred; after claim_expires_at -> completes`; `server/app.test.ts › createApp busy probe sums photoSlots, backup.slots, tagSlots, suggestSlots, renderSlots, characterSlots for the user` |
| T6 | Re-joining starts empty and needs welcome approval again. | `server/accountDeletionRun.db.test.ts › after purge: GET /api/auth/me creates a new accounts row (first_seen_on = today); GET /api/ai/credits -> welcome "pending"; GET /api/items -> []; creditAdmin pending list contains A; POST /api/items -> 2xx (gate lifted)` |
| E1 | Scheduling is idempotent: a repeated request does nothing extra (one job, one audit row). | `server/accountDeletion.db.test.ts › schedule twice -> scheduled then already_scheduled with the same purgeAfter; one active job; one account.delete_scheduled audit row` and `› two schedules in parallel -> exactly one scheduled, one already_scheduled, one audit row` |
| E2 | Grace is exactly 7 days and cannot be shortened by a bug; the runner never purges before `purge_after`. | `server/accountDeletion.db.test.ts › purgeAfter = scheduledAt + 168 h (now = 2026-12-14T20:00:00Z -> 2026-12-21T20:00:00.000Z)`; `› insert with purge_after = scheduled_at + 1 day -> 23514 check violation`; `server/accountDeletionRun.db.test.ts › runDue at purgeAfter - 1 ms -> nothing claimed; at purgeAfter -> claimed` |
| E3 | Protected accounts cannot be scheduled: owner, the actor itself (admin origin), an account whose latest sign-in carried the admin role; the server checks the typed confirmation. | `server/accountDeletion.db.test.ts › schedule refuses ownerSub (protected/owner), actor = target with origin admin (protected/self), admin_role true (protected/admin), wrong or empty confirm (confirm_mismatch), unknown user (not_found); none writes a job or an audit row` |
| E4 | Cancel works only before the purge starts; audited. | `server/accountDeletion.db.test.ts › cancel from scheduled -> cancelled + one account.delete_cancelled row; again -> not_scheduled, no new row; state purging -> too_late, job unchanged` |
| E5 | The job table is not visible to the person being deleted or any other context. | `server/accountDeletion.db.test.ts › withUser(target) and withUser(other) see 0 account_deletions rows and cannot insert/update (42501 or 0 rows); photo-sweep, render-sweep, admin-audit, credit-admin, account-admin, account-touch see 0 rows; no context can delete a job row` |
| E6 | Engine results, audit rows and logs respect the privacy boundary. | `server/accountDeletion.db.test.ts › preview/status/schedule/cancel results: JSON contains none of the seeded item ids, item names, photo ids, drive_file_ids, render ids; no key matches /drive|file|url|thumb|photoId|itemId|name|brand|note|tag|location|prompt/i`; `server/accountDeletionRun.db.test.ts › account.delete_completed row, job counts and every log line of a run: numbers only, none of those values, no user id or email in logs` |
| E7 | The purge context is narrow: `account-deletion` with `app.user_id` pinned deletes only that user's `accounts`, `credit_grants`, `credit_ops` rows; unpinned it deletes none. | `server/accountDeletion.db.test.ts › purge policies: withAccountPurge(A) deletes A's accounts/credit_grants/credit_ops rows and 0 of B's; withAccountDeletion (app.user_id '') deletes 0; withUser(A) deletes 0 credit rows` |
| E8 | OQ-32: spend meter rows are untouched; audit rows about the user remain. `touch` records the admin role; the F-1203.1 list contract is unchanged. | `server/accountDeletionRun.db.test.ts › ai_spend_ops count and sum for the period equal before/after purge; admin_audit rows targeting A remain`; `server/accounts.db.test.ts › touch with isAdmin true sets admin_role; next touch with isAdmin false the same day clears it; same-day same role writes no new tuple (xmin unchanged)`; existing F-1203.1 `ADMIN_ACCOUNT_FIELDS` tests pass unchanged |

Checks: `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`. The `*.db.test.ts` files skip without
Postgres, so the reviewer must run them against the test database and say so in review.md.

## Ming verification after merge
- Apply migration `20261214130000_account_deletions.sql` on the home server (normal deploy, after F-1203.1's `20261214120000_accounts.sql`).
- After deploy the server log shows `{"event":"account_deletion_runner","code":"started"}` once (the timer only starts when both the DB and Drive are configured). No job exists until F-1204.2 (or F-104) schedules one.
- In the container, `node server/account-deletion.js` (dry run) exits 0 and prints `due 0 purging 0`.
- Admin accounts other than the owner are only recognised after they open the app once on the new image (Q1). Ask each `tudocuatui:admin` holder to open the app once after deploy.
- After F-1204.2 ships: delete a test account, wait 7 days (or run the CLI with `--apply` after the deadline), then check in Drive that the test user's folder is still there and empty, apart from any files the sweeps will remove.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `db/migrations/20261214130000_account_deletions.sql` | New: table `account_deletions`, indexes, RLS + policies; `accounts.admin_role`; `accounts` read/delete policies for `account-deletion`; purge delete policies on `credit_grants`/`credit_ops`; `alter policy admin_audit_insert` adding `account-deletion` | Job state, grace, gate, purge | **Yes** |
| `server/db.js` | Add `"account-deletion"` to `ADMIN_AUDIT_WRITERS` (L45-50). Add `withAccountDeletion(pool, fn, { readOnly })` (`app.user_id = ''`) and `withAccountPurge(pool, userId, fn)` (`app.user_id = userId`, read-write) after `withAdminAudit` (L250-260). Not in `MAINTENANCE_TASKS` (L40) | Transaction contexts | **Yes** |
| `server/accountDeletion.js` | New: the only module with `account_deletions` SQL and the only caller of both wrappers. `createAccountDeletion` (preview/schedule/cancel/status/isWriteBlocked/runDue/dueCounts), `startAccountDeletionTimer`, pure helpers `confirmIdentifier`, `confirmationMatches`, `protectedReason`, `toDeletionStatus`, `isOwnFile`, `purgeCounts`, constants `GRACE_HOURS = 168`, `LEASE_MINUTES = 15`, `DRIVE_MAX_FAILED_RUNS = 5` | The engine | **Yes** |
| `server/account-deletion.js` | New CLI `node server/account-deletion.js [--apply] [--limit 1..20]`, dry run by default (pattern: `server/render-sweep.js` L1-27, `parseArgs`, exit codes 0/1/2) | Manual run / finish a stuck job | **Yes** |
| `server/ai/adminAudit.js` | Add `ACCOUNT_DELETE_SCHEDULED: "account.delete_scheduled"`, `ACCOUNT_DELETE_CANCELLED: "account.delete_cancelled"`, `ACCOUNT_DELETE_COMPLETED: "account.delete_completed"` to `ADMIN_AUDIT_ACTIONS` (L8-16). No route entry (routes are F-1204.2) | `recordAudit` rejects unknown actions | **Yes** |
| `server/accounts.js` (from F-1203.1) | `touch(userId, email, { isAdmin })` also writes `admin_role` (SQL below). New: store method `getForAdmin(userId, { photoCap })` → `AdminAccount \| null`; client helpers `readDeletionTarget(client, userId)` → `{ email, adminRole } \| null` and `deleteAccountRow(client, userId)` → row count (callers pass their own transaction, so `accounts` SQL stays in this module, per F-1203.1 plan L40) | Admin marker (Q1); preview; purge | **Yes** |
| `server/photos.js` | Export `lockPhotoQuota(c, userId)` wrapping the existing advisory lock SQL at L283 and use it there (no behaviour change) | Purge serialises with an upload's recount | **Yes** |
| `server/api.js` | New ctx field `accountDeletion`; write gate right after the origin check (L188-192); `/api/auth/me` branch passes `{ isAdmin }` to `accounts.touch` | T4; Q1 | **Yes** |
| `server/app.js` | New injectable dep `accountDeletion` (default `undefined`). The default engine is built **in the body** after `aiContext` (L87-111), because it needs `photoQuota`, the slots and `drive`: `createAccountDeletion({ pool, drive, accountStore, ownerSub, photoCap, busy, now, log })` when `pool`, else `null`. `busy(u)` = sum of `photoSlots`, `backup.slots`, `characterSlots`, and `aiContext?.tagSlots/suggestSlots/renderSlots` `.count(u)`. Pass to `handleApi` (L163-190). Expose it on the returned handler as `handler.accountDeletion` so `index.js` can start the timer | Wiring, in-flight probe | **Yes** |
| `server/index.js` | `const app = createApp({...})` (L69-80); `const stopDeletions = pool && drive && app.accountDeletion ? startAccountDeletionTimer({ engine: app.accountDeletion, log }) : null`; `shutdown()` (L86-97) awaits `stopDeletions?.()` before `pool.end()` | Runner on a timer | **Yes** |
| `server/accountDeletion.test.ts` | New unit tests (pure helpers, engine with a fake pool, timer with fake timers, boundary guard) | R8 | **Yes** |
| `server/accountDeletion.db.test.ts` | New DB tests: schedule/cancel/status/preview/RLS/policies/privacy | E1-E7 | **Yes** |
| `server/accountDeletionRun.db.test.ts` | New DB tests: runner, Drive mock, crash re-runs, in-flight wait, re-join, OQ-32 | T1-T3, T5, T6, E2, E6, E8 | **Yes** |
| `server/account-deletion.cli.test.ts` | New CLI tests (pattern: `server/render-sweep.cli.test.ts`) | R8 | **Yes** |
| `server/accounts.test.ts`, `server/accounts.db.test.ts` (from F-1203.1) | `admin_role` touch tests, `getForAdmin`, `readDeletionTarget`, `deleteAccountRow`; update the touch fake-client SQL expectation | E8 | **Yes** |
| `server/db.test.ts` | `withAccountDeletion` and `withAccountPurge` wrapper tests (pattern: `withCreditAdmin` L285-316) | R8 | **Yes** |
| `server/app.test.ts` | `start()` helper (L30-46) takes an optional `accountDeletion`, default stub `{ isWriteBlocked: async () => false }`; gate tests; `/me` touch passes `{ isAdmin }`; busy-probe test | T4, T5 | **Yes** |
| `server/app.db.test.ts` | End-to-end gate test with a real DB | T4 | **Yes** |
| `server/ai/adminAudit.db.test.ts` | No code change expected (L129-144 derives from `ADMIN_AUDIT_WRITERS`); listed because it must pass | Writer list = policy | **Yes** |
| `server/rls.db.test.ts` | Catalog (L375-387) adds `account_deletions`; `pg_policies` list (L411+) adds the new policies and the widened `admin_audit_insert` (L419); the maintenance "0 rows on other tables" lists add `account_deletions` | Catalog test | **Yes** |
| `server/schema.db.test.ts` | RLS list (L250-267) and `user_id` column list (L272-287) add `account_deletions` (uuid, NOT NULL) | Schema test | **Yes** |
| `server/migrator.db.test.ts` | Add `ACCOUNT_DELETIONS = "20261214130000_account_deletions.sql"` to the `beforeCredit` unlink list (L638-658): the file needs `admin_audit`, `accounts`, `credit_*` | Existing tests break otherwise | **Yes** |
| Unit test files that build `createApp` with a fake pool and send a non-GET request (candidates: `server/api.test.ts`, `server/backup.test.ts`, `server/ai/routes.test.ts`, `server/ai/tagPhoto.test.ts`, `server/ai/suggestOutfits.test.ts`, `server/ai/creditsRoute.test.ts`, `server/ai/characterRoutes.test.ts`, `server/ai/adminRoutes.test.ts`, `server/ai/adminCreditRoutes.test.ts`, `server/ai/adminAiConfigRoutes.test.ts`, `server/ai/adminAuditRoutes.test.ts`) | **Only if it fails** after the gate lands: pass `accountDeletion: { isWriteBlocked: async () => false }` to its `createApp` call. One line per file, no assertion change; list the touched files in impl-log.md | The gate adds a DB lookup before routing, and fake pools cannot answer it | **Yes** |
| `db/migrations/README.md` | One bullet after L36 (after F-1203.1's bullet) | README rule | **Yes** |
| `server/README.md` | New section "Account deletion (F-1204.1)" after the photo sweep section (L137+): what the timer does, the CLI, a dry-run-first runbook in the same `docker compose ... exec` form as L151-152, and the fact that the CLI cannot see the server's in-memory upload slots | Runbook | No |
| `docs/data-model.md` | One sentence in the L3 paragraph: `account_deletions`, `accounts.admin_role`, not in backup | Data model doc | No |

No `src/` change (no UI in this ticket; copy and banner are F-1204.2 / F-104). No change to `server/ai/credits.js`,
`server/ai/renders.js` or `server/ai/renderRoute.js` (verified below; tests only).

## Data model / migration
File `db/migrations/20261214130000_account_deletions.sql`. It sorts after `20261214120000`; F-1203.1 owns `20261214120000_accounts.sql`, which must be applied first because this file alters `accounts`. Expand-only: an older image never reads the table, never sets `account-deletion`, and `touch` from F-1203.1's image leaves `admin_role` at its default.

Header comment: purpose (F-1204.1, D61 OQ-29/31/32/33), the purge uses the pinned context (`app.user_id` = target + `account-deletion`), not part of backup/restore, manual rollback:
```
-- alter policy admin_audit_insert on admin_audit with check (current_setting('tudo.maintenance', true) in ('app-keys', 'credit-admin', 'character-admin', 'ai-config-admin'));
-- drop policy credit_grants_account_purge on credit_grants; drop policy credit_ops_account_purge on credit_ops;
-- drop policy accounts_deletion_read on accounts; drop policy accounts_deletion_delete on accounts;
-- alter table accounts drop column admin_role;
-- drop table account_deletions;
```

1. Table:
```sql
create table account_deletions (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  state text not null default 'scheduled' check (state in ('scheduled', 'purging', 'done', 'cancelled')),
  requested_by uuid not null,
  scheduled_at timestamptz not null,
  purge_after timestamptz not null,
  started_at timestamptz,
  finished_at timestamptz,
  cancelled_by uuid,
  attempts integer not null default 0 check (attempts >= 0),
  lease_expires_at timestamptz,
  drive_failures integer not null default 0 check (drive_failures >= 0),
  counts jsonb check (counts is null or (jsonb_typeof(counts) = 'object' and octet_length(counts::text) <= 1024)),
  check (purge_after = scheduled_at + interval '168 hours'),
  check ((state in ('done', 'cancelled')) = (finished_at is not null)),
  check ((state = 'cancelled') = (cancelled_by is not null))
);
create unique index account_deletions_active_uq on account_deletions (user_id) where state in ('scheduled', 'purging');
create index account_deletions_due_idx on account_deletions (purge_after) where state in ('scheduled', 'purging');
create index account_deletions_user_idx on account_deletions (user_id, id desc);
```
   - `168 hours`, not `7 days`: exact and independent of the session time zone (UTC vs UTC+7, domain focus). `scheduled_at` comes from the app's injectable `now`, not `now()`, so tests control it.
   - `drive_failures` counts runs whose Drive pass had at least one failed delete. No column holds file ids, names or item content.
2. `alter table account_deletions enable row level security; ... force row level security;`
3. Policies on `account_deletions` (narrow named policies like `admin_audit`; no `owner_only`, because the person being deleted must not see or change the job):
   - `account_deletions_read` FOR SELECT `using (current_setting('tudo.maintenance', true) = 'account-deletion')`
   - `account_deletions_insert` FOR INSERT `with check (current_setting('tudo.maintenance', true) = 'account-deletion' and state = 'scheduled')`
   - `account_deletions_update` FOR UPDATE `using (current_setting('tudo.maintenance', true) = 'account-deletion' and state in ('scheduled', 'purging')) with check (current_setting('tudo.maintenance', true) = 'account-deletion')` (terminal rows are frozen)
   - No DELETE policy (history stays; counts only).
4. `alter table accounts add column admin_role boolean not null default false;`: true when the account's latest `/api/auth/me` token carried `tudocuatui:admin` (Q1).
5. Policies on `accounts` (F-1203.1 left delete to this ticket):
   - `accounts_deletion_read` FOR SELECT `using (current_setting('tudo.maintenance', true) = 'account-deletion')` (existence, email for the confirmation check, `admin_role`).
   - `accounts_deletion_delete` FOR DELETE `using (current_setting('tudo.maintenance', true) = 'account-deletion' and user_id = (select app_user_id()))`. It only works inside `withAccountPurge`; with `app.user_id = ''`, `app_user_id()` is null and nothing matches.
6. Purge delete policies (since F-706.5, `credit_grants` and `credit_ops` have per-command user policies with **no delete policy**, `20261123120000_credit_admin.sql` L53-80, so `owner_only` cannot be relied on there):
   - `credit_grants_account_purge` FOR DELETE `using (current_setting('tudo.maintenance', true) = 'account-deletion' and user_id = (select app_user_id()))`
   - `credit_ops_account_purge` FOR DELETE, same expression.
   - `items`, `item_photos`, `wear_logs`, `locations`, `ai_settings`, `suggest_cache`, `tryon_renders` keep `owner_only` (`for all`, `user_id = app_user_id()`). That policy already lets the pinned context delete, so they need no change.
7. `alter policy admin_audit_insert on admin_audit with check (current_setting('tudo.maintenance', true) in ('app-keys', 'credit-admin', 'character-admin', 'ai-config-admin', 'account-deletion'));`

`ai_spend_ops` (no user column, D53), `admin_audit` (append-only, OQ-29), `character_refs`, `credit_settings`, `ai_app_keys` and `ai_config` (app-wide, no `user_id`) are not touched. Downgrade is manual (see the header). Rolling back the image is safe without dropping anything.

## API contract
No new HTTP endpoint (F-1204.2 adds them). Changed behaviour:

| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| any non-GET | `/api/**` | unchanged | `403 { error: "account_deletion_pending" }` when the caller has a `scheduled` or `purging` job | 403 `account_deletion_pending`; 503 `db_unavailable` when the gate lookup fails | every signed-in user except the owner (the owner skips the lookup and can never be scheduled) |
| GET | `/api/auth/me` | unchanged | unchanged | unchanged | side effect: `touch` also writes `admin_role` |

Gate order in `handleApi`: admin 403 → match/404 → 405 → origin 403 → **deletion gate** → owner-only 403 → routing. GET requests are never gated. That includes lazy credit grants on `GET /api/ai/credits`, `GET /api/backup` and the `/api/auth/me` touch. The gate has no exempt routes in this ticket; F-104 will need to exempt its own self-cancel route (noted for F-104).

### Engine interface (for F-1204.2 and F-104) — `server/accountDeletion.js`
```ts
createAccountDeletion({ pool, drive, accountStore, ownerSub, photoCap, busy, now, log, onStep? }) => {
  preview(userId, { actorUserId, origin }): Promise<null | {
    account: AdminAccount;                 // F-1203.1 shape via accountStore.getForAdmin (counts, render bytes, credits; no ids)
    protected: null | "owner" | "self" | "admin";
    confirmIdentifier: string;             // stored email when not null, else the full userId (F-1203.1 contract)
    job: DeletionStatus | null;            // latest job of any state
  }>;                                      // null = no accounts row
  schedule(userId, { actorUserId, origin, confirm }): Promise<
    | { status: "scheduled"; purgeAfter: string }
    | { status: "already_scheduled"; state: "scheduled" | "purging"; purgeAfter: string }
    | { status: "protected"; reason: "owner" | "self" | "admin" }
    | { status: "confirm_mismatch" }
    | { status: "not_found" }>;
  cancel(userId, { actorUserId }): Promise<{ status: "cancelled" | "not_scheduled" | "too_late" }>;
  status(userId): Promise<DeletionStatus | null>;
  isWriteBlocked(userId): Promise<boolean>;
  runDue({ limit?: number }): Promise<{ done: number; deferred: number; failed: number }>;   // limit default 5, max 20
  dueCounts(): Promise<{ due: number; purging: number }>;                                   // CLI dry run
}
type DeletionStatus = { state: "scheduled" | "purging" | "done" | "cancelled"; scheduledAt: string; purgeAfter: string;
                        finishedAt: string | null; counts: Record<string, number> | null };   // ISO-8601 UTC instants
startAccountDeletionTimer({ engine, log, intervalMs = 600_000, firstDelayMs = 60_000, setTimeout?, clearTimeout? })
  => () => Promise<void>   // stop: clears the timer and awaits a run in progress
```
- `origin: "admin" | "self"`. `admin` (F-1204.2) refuses the actor's own account (`self`). `self` (F-104) requires `actorUserId === userId` and throws otherwise. Both refuse `ownerSub` (`owner`) and `admin_role = true` (`admin`).
- An invalid `userId`/`actorUserId` (not a canonical uuid, `toUserId`) or an unknown `origin` throws before any query. F-1204.2 validates input first and answers 400.
- `confirm` is compared in JS as `normalize("NFC").trim().toLowerCase()` on both sides. The other side is the email read **inside the scheduling transaction** (under `lockAccount`), or the exact `userId` when the email is null. Empty/non-string → `confirm_mismatch`.
- Audit rows (counts only, OQ-29), each in the same transaction as its job write: `account.delete_scheduled` (`newValue: { purgeAfter }`) and `account.delete_cancelled` (`oldValue: { purgeAfter }`) with actor = `actorUserId`; `account.delete_completed` (`newValue: counts`) with actor = `requested_by`. Target = `userId` in all three.
- `counts` keys (integers only): `items, photos, wearLogs, locations, renders, suggestCache, aiSettings, creditOps, creditGrants, accounts, driveDeleted, driveLeftovers`.
- `onStep(step)` is a test-only hook called at `"claimed"`, `"drive_done"` and `"purge_deleted"` (the last one inside the purge transaction, before the audit row). A throw from it simulates a crash. Production leaves it undefined.
- **How F-1204.2 tells another admin apart (F-1203.1 A5):** `preview(...).protected === "admin"` comes from `accounts.admin_role`, which `touch` sets from the verified token's role on every `/me`. `schedule` enforces it again (defence in depth). Limitation in Q1.
- **Contract for F-1204.2:** answer 403 for `protected`, hide the button when `preview.protected` is set, never delete inline (only `schedule`/`cancel`), validate ids and answer 400 before calling, and show `job.state`/`purgeAfter`/`counts` from `status`. F-1204.2 has no runner to wait for: purge ships here.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/accountDeletion.test.ts › confirmIdentifier: email when set, userId when email null` | Helper |
| `server/accountDeletion.test.ts › confirmationMatches: case and surrounding spaces ignored; NFD "Nguyễn"-style local part equals its NFC form; "", null, number, whitespace-only -> false; userId must match exactly when email is null` | Vietnamese diacritics, empty/null (domain focus) |
| `server/accountDeletion.test.ts › protectedReason: owner beats self beats admin; ownerSub null -> no owner protection; origin self with actor !== target throws` | Safeguards |
| `server/accountDeletion.test.ts › toDeletionStatus: maps a row to ISO strings; finishedAt/counts null; drops id, requested_by, cancelled_by, lease fields` | Privacy / shape |
| `server/accountDeletion.test.ts › isOwnFile: true only for appProperties.app in (tudo, tudo-render) and userId === target; folder tag, other user, missing tags -> false` | T2 (pure guard) |
| `server/accountDeletion.test.ts › purgeCounts: integers only, fixed key set, octet length < 1024` | E6 |
| `server/accountDeletion.test.ts › schedule/cancel/status/isWriteBlocked reject a non-uuid or uppercase-variant userId and a bad actorUserId before pool.connect; runDue rejects limit 0 / 21 / non-integer` | Validation |
| `server/accountDeletion.test.ts › timer: first run after firstDelayMs, then every intervalMs; a tick while a run is in progress is skipped; a run that throws logs code only and the timer continues; stop() clears and awaits the run in progress; timers are unref'd` | Runner timer |
| `server/accountDeletion.test.ts › only accountDeletion.js (besides db.js) mentions withAccountDeletion / withAccountPurge or queries account_deletions (scan server/**/*.js, excluding tests)` (pattern: `server/ai/creditAdmin.test.ts` L92-93) | Boundary guard |
| `server/db.test.ts › withAccountDeletion: begin, tudo.maintenance='account-deletion', app.user_id='', commit; readOnly -> begin read only; nested in withUser rejects` | Wrapper |
| `server/db.test.ts › withAccountPurge: rejects a non-uuid before connect; sets app.user_id = userId and tudo.maintenance='account-deletion'; read-write; rollback on throw` | Wrapper |
| `server/accountDeletion.db.test.ts › schedule: scheduled, purgeAfter = now + 168 h (now = 2026-12-14T20:00:00Z -> 2026-12-21T20:00:00.000Z); job row has requested_by = actor; one account.delete_scheduled row with target and { purgeAfter }` | E2, audit |
| `server/accountDeletion.db.test.ts › schedule twice -> already_scheduled, same purgeAfter, one job, one audit row` | E1 |
| `server/accountDeletion.db.test.ts › two schedules in parallel -> one scheduled, one already_scheduled, one audit row` | E1 (lock + partial unique index) |
| `server/accountDeletion.db.test.ts › schedule refuses owner / self (origin admin) / admin_role / confirm mismatch / unknown user; no job, no audit row` | E3 |
| `server/accountDeletion.db.test.ts › origin self: actor = target schedules (F-104 path)` | Shared engine |
| `server/accountDeletion.db.test.ts › insert with purge_after = scheduled_at + 1 day -> check violation; update of a cancelled or done row -> 0 rows` | E2, frozen terminal rows |
| `server/accountDeletion.db.test.ts › cancel: scheduled -> cancelled (finished_at, cancelled_by set) + one audit row; repeat -> not_scheduled; purging -> too_late; never scheduled -> not_scheduled` | E4 |
| `server/accountDeletion.db.test.ts › status: null when none; latest job after cancel then re-schedule` | Interface |
| `server/accountDeletion.db.test.ts › isWriteBlocked: true for scheduled and purging, false for none/cancelled/done, false for another user` | Gate source |
| `server/accountDeletion.db.test.ts › preview: account counts equal F-1203.1 aggregates; protected reasons; confirmIdentifier; job; null for unknown user` | Interface |
| `server/accountDeletion.db.test.ts › RLS: withUser(target/other) and every other maintenance value see 0 job rows and cannot insert or update; no context deletes a job row` | E5 |
| `server/accountDeletion.db.test.ts › purge policies: withAccountPurge(A) deletes only A's accounts/credit_grants/credit_ops rows; withAccountDeletion deletes 0; withUser(A) deletes 0 credit rows` | E7 |
| `server/accountDeletion.db.test.ts › privacy: seed item names/ids, photo ids, drive_file_ids, render ids; JSON of preview/status/schedule/cancel contains none; no forbidden key` | E6 |
| `server/accountDeletionRun.db.test.ts › runDue before purgeAfter claims nothing; at purgeAfter claims (state purging, started_at, attempts 1, lease = now + 15 min)` | E2, claim |
| `server/accountDeletionRun.db.test.ts › purge: information_schema user_id sweep -> 0 rows for A (allowlist admin_audit, account_deletions); Drive mock has no file of A; user folder never deleted or trashed; job done with counts; one account.delete_completed row (actor = requested_by, counts)` | T1, audit |
| `server/accountDeletionRun.db.test.ts › Drive candidates = drive_file_id of A's item_photos and tryon_renders (legacy root files included) plus app=tudo / app=tudo-render files in A's subfolder(s) whose userId tag is A; a 404 counts as deleted` | T1 |
| `server/accountDeletionRun.db.test.ts › Drive delete fails (403/500) -> run deferred, drive_failures + 1, no row deleted; on the 5th failed run the purge proceeds and counts.driveLeftovers = failed files, which keep their tags and have no DB row` | T1 (sweep handoff) |
| `server/accountDeletionRun.db.test.ts › two users: B's rows and Drive files unchanged; Drive mock throws on any delete of a non-A file and the test asserts it never threw` | T2 |
| `server/accountDeletionRun.db.test.ts › crash via onStep at claimed / drive_done / purge_deleted -> rows intact after purge_deleted (rollback); re-run after lease expiry ends in the same state as an uninterrupted run; one more runDue: no Drive call, no row change, one completed audit row` | T3 |
| `server/accountDeletionRun.db.test.ts › a second runner while the lease is live claims nothing; a runner whose attempts no longer match the row aborts the purge tx without changes` | T3 (lease) |
| `server/accountDeletionRun.db.test.ts › busy(A) > 0 -> deferred, lease cleared, no Drive call; busy(A) = 0 -> done` | T5 |
| `server/accountDeletionRun.db.test.ts › pending tryon_renders row with claim_expires_at > now -> deferred; expired -> done (row deleted with the rest)` | T5 |
| `server/accountDeletionRun.db.test.ts › completeRender after the purge returns null (renderRoute L237-248 then deletes its file); credits settle of a purged op is a no-op` | In-flight leftovers (architect finding 3) |
| `server/accountDeletionRun.db.test.ts › touch while the purge tx holds lockAccount -> skipped; isWriteBlocked true while purging, false after done` | F-1203.1 race contract |
| `server/accountDeletionRun.db.test.ts › re-join: /api/auth/me -> new accounts row; GET /api/ai/credits welcome "pending"; GET /api/items []; creditAdmin pending list contains A; POST /api/items 2xx` | T6 |
| `server/accountDeletionRun.db.test.ts › schedule after a done job creates a second job; it purges again` | Re-join then delete again |
| `server/accountDeletionRun.db.test.ts › ai_spend_ops count and sum unchanged; admin_audit rows targeting A remain` | E8 / OQ-32 |
| `server/accountDeletionRun.db.test.ts › log lines of a run contain only event, job id, action, code and numbers (no user id, email, Drive id)` | E6 |
| `server/account-deletion.cli.test.ts › no args -> dry run prints "due N purging M", claims nothing, exit 0; --apply runs runDue with busy = 0 and prints done/deferred/failed; bad --limit -> exit 2 with usage; missing DATABASE_URL or Drive config -> exit 2; a failed job -> exit 1` | CLI |
| `server/accounts.db.test.ts › touch isAdmin true -> admin_role true; same day isAdmin false -> false; same day same role -> xmin unchanged` | E8 |
| `server/accounts.db.test.ts › getForAdmin: AdminAccount for a known user (keys = ADMIN_ACCOUNT_FIELDS), null for unknown; readDeletionTarget / deleteAccountRow inside withAccountDeletion / withAccountPurge` | Preview, purge |
| `server/app.test.ts › gate: POST with isWriteBlocked true -> 403 account_deletion_pending and route handler not reached; GET -> isWriteBlocked not called; throws -> 503 db_unavailable, log has code only; owner token -> not called; cross-site POST -> 403 forbidden_origin before the gate` | T4 |
| `server/app.test.ts › GET /api/auth/me passes { isAdmin } to accountStore.touch` | Q1 wiring |
| `server/app.test.ts › busy probe: holding a photo slot / render slot / backup slot for A -> engine busy(A) = 1; B unaffected` | T5 wiring |
| `server/app.db.test.ts › account deletion gate end to end (scheduled -> writes 403 and unchanged rows, reads 200, other user unaffected; cancel -> writes 2xx)` | T4 |
| `server/rls.db.test.ts`, `server/schema.db.test.ts`, `server/migrator.db.test.ts` (updated) | Catalog, schema, migrator |

Drive mock: an in-memory fake with `listFiles({ q })`, `deleteFile(id)` and `rootFolderId`. It answers the exact query strings from `subfoldersQuery`/`userFolderQuery`/`taggedFilesQuery`/`renderFilesQuery`, records deletes, can fail chosen ids, and throws on a folder delete (pattern: the fakes in `server/render-sweep.db.test.ts`).

## Approach
Size: about **800 lines of production code and SQL** (migration ~110, `accountDeletion.js` ~450, CLI ~90, `db.js` ~40, `accounts.js` ~50, `api.js`/`app.js`/`index.js`/`photos.js`/`adminAudit.js` ~60) plus **about 1,500 lines of tests**. That is roughly twice one normal cycle, which Ming accepted. Build it as one ticket and one PR, in the order below. Each step is one commit `F-1204.1: ...` that leaves the checks green, so the reviewer can read the PR commit by commit.

**Step 1 — Schema.** Write the migration as above. Update `rls.db.test.ts`, `schema.db.test.ts` and `migrator.db.test.ts`. Add the `db/migrations/README.md` bullet and the `docs/data-model.md` sentence.

**Step 2 — Contexts and audit actions.** In `server/db.js`, add `"account-deletion"` to `ADMIN_AUDIT_WRITERS`. Add `withAccountDeletion(pool, fn, { readOnly = false } = {})` through `inTx` with `"select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)"` (copy of `withCreditAdmin`). Add `withAccountPurge(pool, userId, fn)`: `toUserId(userId)` first, then `set_config('tudo.maintenance', 'account-deletion', true), set_config('app.user_id', $1, true)`, read-write. JSDoc on both: "Only server/accountDeletion.js calls it." **Security review point:** `withAccountPurge` is the only context that combines a pinned user with a maintenance value. Add the three action constants to `server/ai/adminAudit.js`. Add the `db.test.ts` wrapper tests.

**Step 3 — `accounts.js` additions (F-1203.1).**
   ```sql
   insert into accounts (user_id, email, first_seen_on, last_active_on, admin_role) values ($1, $2, $3, $3, $4)
   on conflict (user_id) do update set
     email = coalesce(excluded.email, accounts.email),
     last_active_on = greatest(coalesce(accounts.last_active_on, excluded.last_active_on), excluded.last_active_on),
     admin_role = excluded.admin_role
   where accounts.last_active_on is null or accounts.last_active_on < excluded.last_active_on
      or (excluded.email is not null and accounts.email is distinct from excluded.email)
      or accounts.admin_role is distinct from excluded.admin_role
   ```
   `touch(userId, email, { isAdmin = false } = {})` with `$4 = isAdmin === true` (the verified token role only; `ownerSub` protects the owner). Add `getForAdmin(userId, { photoCap })`: one `withAccountAdmin` tx with the row, `statsFor(client, [userId])` and `toAdminAccount`. Add `readDeletionTarget(client, userId)` (`select email, admin_role from accounts where user_id = $1`) and `deleteAccountRow(client, userId)` (`delete from accounts where user_id = $1`, returns rowCount). `ADMIN_ACCOUNT_FIELDS` stays unchanged (`admin_role` is not in the list response).

**Step 4 — Engine: schedule / cancel / status / preview / isWriteBlocked.**
   - `schedule`: validate → `protectedReason` for owner/self → `withAccountDeletion` tx: `lockAccount(client, userId)` (F-1203.1 contract) → `readDeletionTarget` (null → `not_found`; `adminRole` → `protected/admin`) → `confirmationMatches` (→ `confirm_mismatch`) → `insert ... on conflict (user_id) where state in ('scheduled','purging') do nothing returning purge_after` with `scheduled_at = $now`, `purge_after = $now + interval '168 hours'`. No row → select the active job → `already_scheduled` (no audit). Otherwise `recordAudit(...)` as the last statement → `scheduled`.
   - `cancel`: one tx: `update ... set state = 'cancelled', finished_at = $now, cancelled_by = $actor where user_id = $1 and state = 'scheduled' returning purge_after`. 0 rows → `select state` of the active job: `purging` → `too_late`, else `not_scheduled`. 1 row → `recordAudit` → `cancelled`.
   - `status`: read-only tx, latest row by `id desc`, `toDeletionStatus`.
   - `isWriteBlocked`: read-only tx, `select exists (select 1 from account_deletions where user_id = $1 and state in ('scheduled','purging'))` (partial unique index). No cache (architect R-D); it runs on non-GET requests only.
   - `preview`: `accountStore.getForAdmin` (null → null), then a read-only `withAccountDeletion` tx with `readDeletionTarget` and the latest job.
   - Logs: `{ event: "account_deletion", job?, action, code }` only. No user id, email or counts in logs (app convention).

**Step 5 — Write gate and wiring.** In `server/api.js`, after L192:
   ```js
   if (write && accountDeletion && !isOwner(userId, ownerSub)) {
     let blocked;
     try { blocked = await accountDeletion.isWriteBlocked(userId); }
     catch (err) { log({ event: "account_deletion_gate", id, code: err?.code ?? "error" }); return sendError(res, 503, "db_unavailable"); }
     if (blocked) { log({ event: "account_deletion_gate", id, code: "blocked" }); return sendError(res, 403, "account_deletion_pending"); }
   }
   ```
   `/api/auth/me` calls `accounts.touch(userId, email, { isAdmin })`. In `server/app.js`, build the engine in the body after `aiContext` with the `busy` probe, pass it to `handleApi`, and set `handler.accountDeletion`. Fix fake-pool unit tests only where they fail (rule in the files table). Add the gate tests to `app.test.ts` and `app.db.test.ts`.

**Step 6 — Runner: claim, in-flight wait, Drive pass.** `runDue({ limit })` loops up to `limit` jobs:
   - **Claim** (`withAccountDeletion` tx): `update account_deletions set state = 'purging', started_at = coalesce(started_at, $now), lease_expires_at = $now + interval '15 minutes', attempts = attempts + 1 where id = (select id from account_deletions where state in ('scheduled','purging') and purge_after <= $now and (lease_expires_at is null or lease_expires_at < $now) order by purge_after limit 1 for update skip locked) returning id, user_id, requested_by, attempts, drive_failures`. No row → stop. Then `onStep?.("claimed")`.
   - **In-flight wait (decision: wait, not refuse).** Defer when `busy(userId) > 0`, or when a read in `withAccountPurge` finds `tryon_renders` with `state = 'pending' and claim_expires_at > $now`. Deferring sets `lease_expires_at = null` and leaves the state `purging`, with no error. The next tick (10 min) retries. In practice this is rare, because the gate has blocked new writes for 7 days.
   - **Drive pass** (stateless, repeatable; skipped with a `drive_not_configured` defer when `drive` is null, so no purge runs without Drive). Candidates are (a) the `drive_file_id` of A's `item_photos` and `tryon_renders` rows, read in `withAccountPurge`. These are A's own references and cover legacy root files. Add (b) files from `taggedFilesQuery` and `renderFilesQuery` in each folder returned by `userFolderQuery(drive.rootFolderId, userId)`, kept only when `isOwnFile(f, userId)` (page budget and seen-token guard as in `render-sweep.js` L69-86). Delete one by one with `drive.deleteFile` (404 already counts as success, `drive.js` L517-530). Never delete or trash a folder: folder queries are only used to find parents, and file queries exclude the folder mime type. If any delete fails: `drive_failures = drive_failures + 1`, clear the lease and defer, until `drive_failures` reaches `DRIVE_MAX_FAILED_RUNS` (5, about 50 min). From then on the purge proceeds and counts `driveLeftovers`; the leftover files keep their tags and lose their rows, so the existing sweeps remove them. Then `onStep?.("drive_done")`.

**Step 7 — Purge transaction.** One `withAccountPurge(pool, userId)` tx with `set local statement_timeout = '30s'`:
   1. `select attempts, state from account_deletions where id = $job for update`; abort unless `state = 'purging' and attempts = $claimed` (another runner took over).
   2. `lockCreditUser(c, userId)` (`server/ai/creditLock.js` L5), `lockPhotoQuota(c, userId)`, `lockAccount(c, userId)`, in this order (credits first, as `credits.js` does).
   3. Count `item_photos` and `wear_logs`, then delete `tryon_renders`, `items` (cascades photos and wear logs), `locations`, `suggest_cache`, `ai_settings`, `credit_ops`, `credit_grants`, then `deleteAccountRow`. Collect counts from the `rowCount` values, then `onStep?.("purge_deleted")`.
   4. `recordAudit(account.delete_completed, purgeCounts(...))` with actor = `requested_by`; `update account_deletions set state = 'done', finished_at = $now, counts = $counts, lease_expires_at = null`.
   The gate lifts exactly when the DB becomes empty. A crash anywhere before commit rolls back, and the re-run repeats the Drive pass (404s count as success) and the purge.

   Verified, no code change: `credits.js` `settle` updates `where ... state = 'reserved'` (L144-149), so a purged op makes it a no-op. `completeRender` returns null when the pending row is gone (`renders.js` L116-120), and `renderRoute.js` L237-248 then deletes the stored file. Tests cover both.

**Step 8 — Timer, CLI, docs.** `startAccountDeletionTimer`: an unref'd `setTimeout` chain with the first run after 1 min, then every 10 min. It skips a tick when a run is still going, logs `{ event: "account_deletion_runner", code, done, deferred, failed }`, and swallows errors (code only). `stop()` clears the timer and awaits the current run. `server/index.js` wires it (only when `pool && drive`) and awaits `stop()` in `shutdown()` before `pool.end()`. The existing 10 s exit timer still bounds it. The CLI `server/account-deletion.js` creates a pool and Drive client like `render-sweep.js` (L320-340). Dry run prints `dueCounts()`. `--apply` runs `runDue({ limit })` with `busy = () => 0` (the CLI cannot see the server's in-memory slots; the DB render lease still counts) and prints done/deferred/failed. It prints counts and job ids only. Add the `server/README.md` section. Run all checks.

Rules: R1: server-only, no client change. R2: the rule text names `supabase/migrations`, but the repo uses `db/migrations/` (doc drift noted by F-1203.1 A10). RLS enable + force + policies are in the same migration, no applied migration is edited, and applying is Ming's step. R3: no secret. R4: Drive deletes only files whose reference is the user's own row or whose `userId` tag is the user; never a folder, never another user's file (T2); no Drive id in results, audit or logs. R5: nothing derived is stored (`purge_after` is a fixed deadline checked equal to `scheduled_at + 168 h`; `counts` is a historical record of what was deleted, not a live value; `admin_role` is an observation). R6: no UI copy; the error code is English. R7: files above only. R8: unit + DB tests listed. R9: no UI. Privacy boundary: engine results, audit rows and job counts carry counts, dates and the identifier only (E6).

## Specialist input used
- **Write-block flag: job table only (architect R-D), not `accounts.deletion_scheduled_at` (database-optimizer §6).** Reason: the `accounts` row is deleted and recreated, some active users have no `accounts` row until their next `/me` (F-1203.1 A4), and a flag would make the gate depend on F-1203.1's upsert. Alternative recorded: a flag on `accounts` written in the schedule/cancel transaction would save one indexed lookup per non-GET request. Switch only if the lookup shows up in latency.
- **Cache on the gate: none (architect).** Rejected the optimizer's 30 s cache: non-GET requests are rare, and a cache would let writes through for 30 s after scheduling.
- **Job identity: `id` PK + partial unique index on `user_id` for active states (architect R-B).** Rejected the optimizer's `user_id` primary key, because a person who re-joins and is deleted again could not get a second job. Alternative recorded: `user_id` PK with "reset the row on re-schedule" (loses history).
- **Purge order: Drive pass first (stateless, repeatable), then every row in one transaction that also writes the completion audit row and sets `done` (architect R-C).** Rejected the optimizer's per-phase cursor with batched row deletes (`phase` column). With one transaction the gate lifts at the same moment the DB becomes empty, so a re-join can never race the Drive cleanup and no `phase` state is needed. Alternative recorded: phased batches if one transaction exceeds the 30 s `statement_timeout` for very large accounts (500 photos is the cap, so this is not expected).
- **State names** `scheduled | purging | done | cancelled` (architect); the optimizer's `running` is renamed.
- **Contexts:** one maintenance value `account-deletion` (both consults), in two wrappers: unpinned for scheduling, and pinned (`app.user_id` = target) for the purge (architect §5: new combined context, security-review point). Added: delete policies on `credit_grants`/`credit_ops` (neither consult noticed they have none).
- **`check (purge_after = scheduled_at + ...)`** (both), written as `168 hours`.
- **Audit:** writer value + `alter policy` in the same migration (both). Action names are `account.delete_scheduled/_cancelled/_completed` (architect), not the single `account.delete` (optimizer), because F-1204 requires an entry for each.
- **Interface:** architect R-G (`preview/schedule/cancel/status/isWriteBlocked/runDue`), extended with `origin`, `confirm`, `protected` and `dueCounts`. The optimizer's `scheduleDeletion/cancelDeletion/runDeletion` names are not used. Preview is limited to the F-1203.1 aggregates (items, photos, renders, render bytes, credits). The architect's `locations`/`wearLogs` preview counts are rejected because they are not in the E12 "May see" list (they do appear in the completion counts, which are audit, not a response).
- **In-flight: wait, not refuse (both).**
- **Runner: in-process timer + CLI, dry run by default (architect R-A).** Cron in the deployment repo is the recorded alternative.
- **Split:** both consults recommended one. Ming overruled it on 2026-12-14 ("câu 5 không tách"), so the size is handled through the step order above.
- **`ai_spend_ops` untouched with a count/sum test (both)**; **`suggest_cache` included (both)**.

## Assumptions
- A1. **Depends on F-1203.1 (not merged; plan at `/home/user/TuDoCuaTui-b-F-1203.1/work/tickets/F-1203.1/plan.md`).** This plan uses its "Contract for later tickets" (L156 and around): the `accounts` registry, `touch`, `lockAccount(client, userId)` (held here in the scheduling transaction and in the purge transaction), `tryLockAccount` in `touch`, `statsFor`/`toAdminAccount`/`ADMIN_ACCOUNT_FIELDS`, `withAccountAdmin` only inside `accounts.js`, `accounts.js` as the only module with `accounts` SQL (hence `readDeletionTarget`/`deleteAccountRow` there), and the typed-confirmation rule (email `lower(trim())`, else `userId`). If F-1203.1 changes those names, adapt here before implementing. This branch must be rebased on F-1203.1 after it merges, and the migration must sort after `20261214120000_accounts.sql`.
- A2. The touch/purge race rule from F-1203.1 (touch uses `tryLockAccount` and skips) holds: a `/me` during the purge transaction is skipped, and one after commit creates a new account (OQ-33).
- A3. Hotspots with open tickets of batch 2026-12-14-1: F-1203.1 (`server/accounts.js`, `server/api.js`, `server/app.js`, `server/db.js`, `server/app.test.ts`, `server/rls.db.test.ts`, `server/schema.db.test.ts`, `server/migrator.db.test.ts`, `db/migrations/README.md`, `docs/data-model.md`); F-1203.2 (may add a single-account read to `accounts.js`; if it lands first with the same purpose as `getForAdmin`, reuse it instead of adding a second); F-1204.2 (`server/api.js`, `server/app.js`, `server/ai/adminAudit.js` routes). Expect rebases. Any sibling migration needs a timestamp other than `20261214130000`.
- A4. During grace, `GET /api/ai/credits` may create lazy grant rows (architect R-D). The purge transaction serialises with them through `lockCreditUser` and deletes them.
- A5. In-memory per-user state survives deletion (quota counters, limiter, folder-id cache). This is harmless: the user's Drive folder is never deleted, so a re-joined user reuses it.
- A6. The job table is not part of backup/restore (not visible under `withUser`).
- A7. An admin who uses F-104 self-delete would be refused (`protected/admin`) until the role is removed. Acceptable for v1.
- A8. `schedule` needs an `accounts` row. Users with data but no row yet get `not_found` until their next app load (the F-1203.1 backfill covers all existing users).
- A9. Once the runner claims a due job it is `purging`, and `cancel` answers `too_late` even while the job is deferred for in-flight work or Drive failures. The 7-day cancel window has passed by then.
- A10. One server instance (home server, D20). The lease plus `for update skip locked` and the `attempts` check keep it safe if the CLI runs at the same time. The CLI's `--apply` cannot see the server's in-memory upload slots (documented in `server/README.md`); the gate makes such uploads practically impossible after 7 days.
- A11. Without Drive configured (local dev without Drive env), the server timer does not start and the CLI exits 2, so a purge never deletes rows while leaving untagged-for-sweep files behind.
- A12. Implementation order and size: about 800 production lines in one PR (see Approach). If the review cycle is too long, the reviewer can read it commit by commit; no scope moves out of the ticket.

## Blocking questions
Status stays READY: each question has a default this plan already implements.
- Q1. **How to recognise other admins (F-1203.1 A5: no server source).** Default: `accounts.admin_role`, written by `touch` from the verified token on each `/api/auth/me`. A granted role makes the account protected; a removed role makes it unprotected after their next app load. Limitation: an admin who has not opened the app since the deploy is not yet recognised (Ming step: ask admins to open the app once). Alternatives: (a) protect only owner + self and treat admin protection as a UI rule; (b) a server config list of protected user ids (`TUDO_PROTECTED_SUBS`).
- Q2. **Deploy order (simpler now).** The runner ships in this ticket, so a scheduled account can no longer get stuck write-blocked with no purge. The only remaining order is the normal one: F-1203.1's migration, then this ticket's migration and image, then F-1204.2 (which already depends on F-1204.1). Default: deploy in that order; F-1204.2 may be built in parallel.
- Q3. **Status code during grace.** Default `403 account_deletion_pending`. Vietnamese copy and the banner belong to F-1204.2 / F-104 (R6).
- Q4. **Monthly-grant farming on re-join** (a re-join in the same month gets a fresh monthly grant; architect risk). Default: accept for v1; a follow-up ticket if Ming wants a marker.

## Split proposal
None. Ming decided on 2026-12-14 not to split ("câu 5 không tách"). The ticket covers every acceptance criterion in one PR, built in the eight commit-sized steps under `## Approach`.
