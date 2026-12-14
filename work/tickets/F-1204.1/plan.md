Status: READY

# Plan — F-1204.1: Account deletion engine (slice 1 of 2: job table, schedule/cancel/status/preview, write gate)

This plan covers **slice 1** only (see `## Split proposal`). Slice 2 is proposed as **F-1204.1.2** (runner, Drive pass,
purge, in-flight wait, re-join). The whole schema for both slices ships in this slice's single migration, so Ming
approves one High migration and F-1204.1.2 changes code only.

## Scope summary
- `docs/feature-list.md` E12, F-1204 (L553-565):
  > **F-1204.1 Deletion engine (shared with F-104):** removes one account's rows (items, photos, wear logs, locations, renders, AI-notice and per-user settings) and its Drive files (the user's photo folder and `app=tudo-render` files), in an order that survives a crash and can be re-run until done. Drive failures leave tagged files for the existing sweeps. What happens to credit ledger and spend rows is OQ-32.
  > **Safeguards (all required):** The owner's own account, the acting admin's own account and any other admin's account cannot be deleted from this screen (403 and no button). [...] Typed confirmation of the account identifier, not a click; the server checks it again. A grace period before the purge (OQ-31); during it the account is blocked from writing and the deletion can be cancelled. Idempotent: a repeated request does nothing extra; a re-run after a crash finishes the job. An audit entry when scheduled, cancelled and completed, with counts only.
- OQ-31 (L587, D61): "7 days between scheduling and purge, cancellable by the owner; the account cannot write during it."
- OQ-32 (L588, D61): "the user's credit balance and grants are deleted; app-wide spend meter rows are kept without the user id".
- OQ-33 (L589, D61): "A deleted person who signs in again is a new account. [...] the welcome grant needs admin approval again".
- OQ-29 (L591, D61): audit log "kept indefinitely (small table); entries about a deleted account keep only the user id and counts."
- Privacy boundary (L506-508): admin responses never contain photo, render or item contents, photo ids, Drive file ids or item ids.
- Ticket scope: "Crash-safe, idempotent, re-runnable; 7-day grace with writes blocked (OQ-31)." Ticket AC 4: "During the grace period the account cannot write (test)."
- Ticket "Out of scope": admin route and screen (F-1204.2), the mmlabs Identity account, self-service delete (F-104).

**This slice implements:** the deletion job table and all its RLS, the `account-deletion` transaction context, the
engine interface F-1204.2 and F-104 call (`preview`, `schedule`, `cancel`, `status`, `isWriteBlocked`), the write gate
in `api.js` (ticket AC 4), the scheduled/cancelled audit rows, and the server-side admin marker on `accounts` that
F-1204.2 needs to protect other admins. **Slice 2 (F-1204.1.2)** implements ticket AC 1, 2, 3, 5, 6.

Scope additions flagged (feature list wins; both are consequences of the listed scope, not new features):
- `suggest_cache` holds per-user rows and is not named in the ticket list (both consults). It is deleted in slice 2.
- `accounts` (F-1203.1, email = personal data) is deleted last in slice 2.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | (Ticket AC 4) During the grace period the account cannot write: every non-GET `/api` request answers `403 account_deletion_pending`; GET still works; cancel reopens writes. | `server/app.db.test.ts › account deletion gate: scheduled user -> POST /api/items, PATCH /api/items/:id, DELETE /api/items/:id, POST /api/restore -> 403 account_deletion_pending and no row changed; GET /api/items and GET /api/backup -> 200; another user's POST -> 2xx; after cancel the same POST -> 2xx`; `server/app.test.ts › gate: isWriteBlocked true -> 403 for POST, handler not reached; GET never calls isWriteBlocked; isWriteBlocked throws -> 503 db_unavailable; owner never calls isWriteBlocked` |
| 2 | Scheduling is idempotent: a repeated request does nothing extra (one job, one audit row). | `server/accountDeletion.db.test.ts › schedule twice -> scheduled then already_scheduled with the same purgeAfter; one active job; one account.delete_scheduled audit row` and `› two schedules in parallel -> exactly one scheduled, one already_scheduled, one audit row` |
| 3 | Grace is exactly 7 days and cannot be shortened by a bug. | `server/accountDeletion.db.test.ts › purgeAfter = scheduledAt + 168 h (now = 2026-12-14T20:00:00Z -> 2026-12-21T20:00:00.000Z)`; `› insert with purge_after = scheduled_at + 1 day -> 23514 check violation` |
| 4 | Protected accounts cannot be scheduled: owner, the actor itself (admin origin), an account whose latest sign-in carried the admin role; the server checks the typed confirmation. | `server/accountDeletion.db.test.ts › schedule refuses ownerSub (protected/owner), actor = target with origin admin (protected/self), admin_role true (protected/admin), wrong or empty confirm (confirm_mismatch), unknown user (not_found); none writes a job or an audit row` |
| 5 | Cancel works only before the purge starts; audited. | `server/accountDeletion.db.test.ts › cancel from scheduled -> cancelled + one account.delete_cancelled row; again -> not_scheduled, no new row; state purging -> too_late, job unchanged` |
| 6 | The job table is not visible to the person being deleted or any other context. | `server/accountDeletion.db.test.ts › withUser(target) and withUser(other) see 0 account_deletions rows and cannot insert/update (42501 or 0 rows); photo-sweep, render-sweep, admin-audit, credit-admin, account-admin, account-touch see 0 rows; no context can delete a job row` |
| 7 | Engine responses respect the privacy boundary. | `server/accountDeletion.db.test.ts › preview/status/schedule/cancel results: JSON contains none of the seeded item ids, item names, photo ids, drive_file_ids, render ids; no key matches /drive|file|url|thumb|photoId|itemId|name|brand|note|tag|location|prompt/i` |
| 8 | The schema for slice 2 is in place and narrow: the `account-deletion` context with `app.user_id` pinned can delete only that user's `accounts`, `credit_grants`, `credit_ops` rows; unpinned it deletes none. | `server/accountDeletion.db.test.ts › purge policies: set_config(app.user_id = A, tudo.maintenance = 'account-deletion') deletes A's accounts/credit_grants/credit_ops rows and 0 of B's; with app.user_id '' deletes 0; withUser(A) deletes 0 credit rows (no user delete policy)` |
| 9 | `touch` records the admin role; the F-1203.1 list contract is unchanged. | `server/accounts.db.test.ts › touch with isAdmin true sets admin_role; next touch with isAdmin false the same day clears it; same-day same role writes no new tuple (xmin unchanged)`; existing F-1203.1 `ADMIN_ACCOUNT_FIELDS` tests still pass unchanged |

Checks: `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`. The `*.db.test.ts` files skip without
Postgres: the reviewer must run them with the test database and say so in review.md.

## Ming verification after merge
- Apply migration `20261214130000_account_deletions.sql` on the home server (normal deploy, after F-1203.1's `20261214120000_accounts.sql`).
- Nothing else is reachable yet: no route calls `schedule` until F-1204.2. Do **not** deploy F-1204.2 before F-1204.1.2 (see Blocking question Q3).
- Admin accounts other than the owner are only recognised after they open the app once on the new image (Q2). Ask each `tudocuatui:admin` holder to open the app once after deploy.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `db/migrations/20261214130000_account_deletions.sql` | New: table `account_deletions`, indexes, RLS + policies; `accounts.admin_role` column; `accounts` read/delete policies for `account-deletion`; delete policies on `credit_grants`/`credit_ops` for slice 2; `alter policy admin_audit_insert` adding `account-deletion` | Job state, grace, gate, schema for slice 2 | **Yes** |
| `server/db.js` | Add `"account-deletion"` to `ADMIN_AUDIT_WRITERS` (L45-50); add `withAccountDeletion(pool, fn, { readOnly })` after `withAdminAudit` (L250-260): `tudo.maintenance = 'account-deletion'`, `app.user_id = ''`. Not in `MAINTENANCE_TASKS` (L40) | Transaction context | **Yes** |
| `server/accountDeletion.js` | New: the only module with `account_deletions` SQL. `createAccountDeletion`, pure helpers `confirmIdentifier`, `confirmationMatches`, `protectedReason`, `toDeletionStatus`, constant `GRACE_HOURS = 168` | The engine interface | **Yes** |
| `server/ai/adminAudit.js` | Add `ACCOUNT_DELETE_SCHEDULED: "account.delete_scheduled"`, `ACCOUNT_DELETE_CANCELLED: "account.delete_cancelled"` to `ADMIN_AUDIT_ACTIONS` (L8-16). No route entry (routes are F-1204.2) | `recordAudit` rejects unknown actions | **Yes** |
| `server/accounts.js` (from F-1203.1) | `touch(userId, email, { isAdmin })` also writes `admin_role` (SQL below); new store method `getForAdmin(userId, { photoCap })` → `AdminAccount \| null` (one `withAccountAdmin` tx: the `accounts` row + `statsFor(client, [userId])` + `toAdminAccount`) | Admin marker (Q2); preview reuses the F-1203.1 aggregates without importing `withAccountAdmin` elsewhere | **Yes** |
| `server/api.js` | New ctx field `accountDeletion`; write gate right after the origin check (L188-192); `/api/auth/me` branch passes `{ isAdmin }` to `accounts.touch` | AC 1; Q2 | **Yes** |
| `server/app.js` | New injectable dep `accountDeletion = pool ? createAccountDeletion({ pool, accountStore, ownerSub, photoCap: (u) => photoQuota.storedCap(u), now, log }) : null` (deps L47-65; built after `photoQuota` L71), passed to `handleApi` (L163-190) | Wiring, testability | **Yes** |
| `server/accountDeletion.test.ts` | New unit tests (pure helpers, engine with a fake pool, boundary guard) | R8 | **Yes** |
| `server/accountDeletion.db.test.ts` | New DB tests (real Postgres) | AC 2-8 | **Yes** |
| `server/accounts.test.ts`, `server/accounts.db.test.ts` (from F-1203.1) | Add the `admin_role` touch tests and `getForAdmin` tests; update the touch fake-client SQL expectation | AC 9 | **Yes** |
| `server/db.test.ts` | `withAccountDeletion` wrapper tests (pattern: `withCreditAdmin` L285-316) | R8 | **Yes** |
| `server/app.test.ts` | `start()` helper (L30-46) takes an optional `accountDeletion`, default stub `{ isWriteBlocked: async () => false }`; gate tests; `/me` touch test asserts `{ isAdmin }` passed | AC 1 | **Yes** |
| `server/app.db.test.ts` | End-to-end gate test with real DB | AC 1 | **Yes** |
| `server/ai/adminAudit.db.test.ts` | No code change expected (L129-144 derives from `ADMIN_AUDIT_WRITERS`); listed because it must pass | Writer list = policy | **Yes** |
| `server/rls.db.test.ts` | Catalog (L375-387) adds `account_deletions`; `pg_policies` list (L411+) adds the new policies and the widened `admin_audit_insert` (L419); maintenance "0 rows on other tables" lists add `account_deletions` | Catalog test | **Yes** |
| `server/schema.db.test.ts` | RLS list (L250-267) and `user_id` column list (L272-287) add `account_deletions` (uuid, NOT NULL) | Schema test | **Yes** |
| `server/migrator.db.test.ts` | Add `ACCOUNT_DELETIONS = "20261214130000_account_deletions.sql"` to the `beforeCredit` unlink list (L638-658; the file needs `admin_audit`, `accounts`, `credit_*`) | Existing tests break otherwise | **Yes** |
| Unit test files that build `createApp` with a fake pool and send a non-GET request (candidates: `server/api.test.ts`, `server/backup.test.ts`, `server/ai/routes.test.ts`, `server/ai/tagPhoto.test.ts`, `server/ai/suggestOutfits.test.ts`, `server/ai/creditsRoute.test.ts`, `server/ai/characterRoutes.test.ts`, `server/ai/adminRoutes.test.ts`, `server/ai/adminCreditRoutes.test.ts`, `server/ai/adminAiConfigRoutes.test.ts`, `server/ai/adminAuditRoutes.test.ts`) | **Only if it fails** after the gate lands: pass `accountDeletion: { isWriteBlocked: async () => false }` to its `createApp` call. One line per file, no assertion change; list the touched files in impl-log.md | The gate adds a DB lookup before routing; fake pools cannot answer it | **Yes** |
| `db/migrations/README.md` | One bullet after L36 (after F-1203.1's bullet) | README rule | **Yes** |
| `docs/data-model.md` | One sentence in the L3 paragraph: `account_deletions`, `accounts.admin_role`, not in backup | Data model doc | No |

No `src/` change (no UI in this ticket; copy and banner are F-1204.2 / F-104).

## Data model / migration
File `db/migrations/20261214130000_account_deletions.sql` (later than `20261214120000`; F-1203.1 owns `20261214120000_accounts.sql`, which must be applied first: this file alters `accounts`). Expand-only: an older image never reads the table, never sets `account-deletion`, and `touch` from F-1203.1's image leaves `admin_role` at its default.

Header comment: purpose (F-1204.1, D61 OQ-29/31/32/33), slice 2 uses the pinned context (app.user_id = target + `account-deletion`), not part of backup/restore, manual rollback:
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
   - `168 hours`, not `7 days`: exact and independent of the session time zone (UTC vs UTC+7 domain focus). `scheduled_at` is set from the app's injectable `now`, not `now()`, so tests control it.
   - Columns used only by slice 2 (`started_at`, `attempts`, `lease_expires_at`, `drive_failures`, `counts`) are created now so slice 2 needs no `alter table`. They hold no file ids, names or item content.
2. `alter table account_deletions enable row level security; ... force row level security;`
3. Policies on `account_deletions` (narrow named policies like `admin_audit`; no `owner_only`: the person being deleted must not see or change the job):
   - `account_deletions_read` FOR SELECT `using (current_setting('tudo.maintenance', true) = 'account-deletion')`
   - `account_deletions_insert` FOR INSERT `with check (current_setting('tudo.maintenance', true) = 'account-deletion' and state = 'scheduled')`
   - `account_deletions_update` FOR UPDATE `using (current_setting('tudo.maintenance', true) = 'account-deletion' and state in ('scheduled', 'purging')) with check (current_setting('tudo.maintenance', true) = 'account-deletion')` (terminal rows are frozen)
   - No DELETE policy (history stays; counts only).
4. `alter table accounts add column admin_role boolean not null default false;` — true when the account's latest `/api/auth/me` token carried `tudocuatui:admin` (Q2).
5. Policies on `accounts` (F-1203.1 left delete to this ticket):
   - `accounts_deletion_read` FOR SELECT `using (current_setting('tudo.maintenance', true) = 'account-deletion')` (existence, email for the confirmation check, `admin_role`).
   - `accounts_deletion_delete` FOR DELETE `using (current_setting('tudo.maintenance', true) = 'account-deletion' and user_id = (select app_user_id()))` — only usable when slice 2 pins `app.user_id`; with `app.user_id = ''` `app_user_id()` is null and nothing matches.
6. Purge delete policies for slice 2 (finding not in either consult: since F-706.5 `credit_grants` and `credit_ops` have per-command user policies with **no delete policy**, `20261123120000_credit_admin.sql` L53-80, so `owner_only` cannot be relied on there):
   - `credit_grants_account_purge` FOR DELETE `using (current_setting('tudo.maintenance', true) = 'account-deletion' and user_id = (select app_user_id()))`
   - `credit_ops_account_purge` FOR DELETE, same expression.
   - `items`, `item_photos`, `wear_logs`, `locations`, `ai_settings`, `suggest_cache`, `tryon_renders` keep `owner_only` (`for all`, `user_id = app_user_id()`), which already allows the pinned context to delete; no change.
7. `alter policy admin_audit_insert on admin_audit with check (current_setting('tudo.maintenance', true) in ('app-keys', 'credit-admin', 'character-admin', 'ai-config-admin', 'account-deletion'));`

`ai_spend_ops` (no user column, D53) and `admin_audit` (append-only, OQ-29) are not touched. Downgrade: manual, in the header. Rolling back the image is safe without dropping anything.

## API contract
No new HTTP endpoint (F-1204.2 adds them). Changed behaviour:

| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| any non-GET | `/api/**` | unchanged | `403 { error: "account_deletion_pending" }` when the caller has a `scheduled` or `purging` job | 403 `account_deletion_pending`; 503 `db_unavailable` when the gate lookup fails | every signed-in user except the owner (owner skips the lookup; the owner can never be scheduled) |
| GET | `/api/auth/me` | unchanged | unchanged | unchanged | side effect: `touch` also writes `admin_role` |

Gate order in `handleApi`: admin 403 → match/404 → 405 → origin 403 → **deletion gate** → owner-only 403 → routing. GET requests (including lazy credit grants on `GET /api/ai/credits`, `GET /api/backup`, `/api/auth/me` touch) are never gated. The gate has no exempt routes in this ticket; F-104 will need to exempt its own self-cancel route (noted for F-104).

### Engine interface (for F-1204.2 and F-104) — `server/accountDeletion.js`
```ts
createAccountDeletion({ pool, accountStore, ownerSub, photoCap, now, log }) => {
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
  // F-1204.1.2 adds: runDue({ limit }): Promise<{ done: number; deferred: number; failed: number }>
}
type DeletionStatus = { state: "scheduled" | "purging" | "done" | "cancelled"; scheduledAt: string; purgeAfter: string;
                        finishedAt: string | null; counts: Record<string, number> | null };   // ISO-8601 UTC instants
```
- `origin: "admin" | "self"`. `admin` (F-1204.2): refuses the actor's own account (`self`). `self` (F-104): requires `actorUserId === userId`, otherwise throws. Both refuse `ownerSub` (`owner`) and `admin_role = true` (`admin`).
- Invalid `userId`/`actorUserId` (not a canonical uuid, `toUserId`) or unknown `origin` throws before any query; F-1204.2 validates input first and answers 400.
- `confirm`: compared in JS as `normalize("NFC").trim().toLowerCase()` on both sides against the email read **inside the scheduling transaction** (under `lockAccount`), or the exact `userId` when the email is null. Empty/non-string → `confirm_mismatch`.
- Audit rows (counts only, OQ-29): `account.delete_scheduled` (`newValue: { purgeAfter }`), `account.delete_cancelled` (`oldValue: { purgeAfter }`), actor = `actorUserId`, target = `userId`, in the same transaction as the job write. Slice 2 adds `account.delete_completed` with counts.
- **How F-1204.2 tells another admin apart (F-1203.1 A5):** `preview(...).protected === "admin"`, from `accounts.admin_role`, which `touch` sets from the verified token's role on every `/me`. `schedule` enforces it again (defence in depth). Limitation in Q2.
- F-1204.2 must answer 403 for `protected`, show "no button" from `preview.protected`, and never delete inline.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/accountDeletion.test.ts › confirmIdentifier: email when set, userId when email null` | Helper |
| `server/accountDeletion.test.ts › confirmationMatches: case and surrounding spaces ignored; NFD "Nguyễn"-style local part equals its NFC form; "", null, number, whitespace-only -> false; userId must match exactly when email is null` | Vietnamese diacritics, empty/null (domain focus) |
| `server/accountDeletion.test.ts › protectedReason: owner beats self beats admin; ownerSub null -> no owner protection; origin self with actor !== target throws` | Safeguards |
| `server/accountDeletion.test.ts › toDeletionStatus: maps a row to ISO strings; finishedAt/counts null; drops id, requested_by, cancelled_by, lease fields` | Privacy / shape |
| `server/accountDeletion.test.ts › schedule/cancel/status/isWriteBlocked reject a non-uuid or uppercase-variant userId and a bad actorUserId before pool.connect` | Validation |
| `server/accountDeletion.test.ts › only accountDeletion.js (besides db.js) mentions withAccountDeletion or queries account_deletions` (pattern: `server/ai/creditAdmin.test.ts` L92-93) | Boundary guard |
| `server/db.test.ts › withAccountDeletion: begin, tudo.maintenance='account-deletion', app.user_id='', commit; readOnly -> begin read only; nested in withUser rejects` | Wrapper |
| `server/accountDeletion.db.test.ts › schedule: scheduled, purgeAfter = now + 168 h (now = 2026-12-14T20:00:00Z -> 2026-12-21T20:00:00.000Z); job row has requested_by = actor; one account.delete_scheduled row with target and { purgeAfter }` | AC 3, audit |
| `server/accountDeletion.db.test.ts › schedule twice -> already_scheduled, same purgeAfter, one job, one audit row` | AC 2 |
| `server/accountDeletion.db.test.ts › two schedules in parallel -> one scheduled, one already_scheduled, one audit row` | AC 2 (lock + partial unique index) |
| `server/accountDeletion.db.test.ts › schedule refuses owner / self (origin admin) / admin_role / confirm mismatch / unknown user; no job, no audit row` | AC 4 |
| `server/accountDeletion.db.test.ts › origin self: actor = target schedules (F-104 path)` | Shared engine |
| `server/accountDeletion.db.test.ts › schedule after a done job (state set to done by the DB owner) creates a second job` | Partial unique index (re-join then delete again) |
| `server/accountDeletion.db.test.ts › insert with purge_after = scheduled_at + 1 day -> check violation; update of a cancelled row -> 0 rows` | AC 3, frozen terminal rows |
| `server/accountDeletion.db.test.ts › cancel: scheduled -> cancelled (finished_at, cancelled_by set) + one audit row; repeat -> not_scheduled; purging -> too_late; never scheduled -> not_scheduled` | AC 5 |
| `server/accountDeletion.db.test.ts › status: null when none; latest job after cancel then re-schedule` | Interface |
| `server/accountDeletion.db.test.ts › isWriteBlocked: true for scheduled and purging, false for none/cancelled/done, false for another user` | Gate source |
| `server/accountDeletion.db.test.ts › preview: account counts equal F-1203.1 aggregates; protected reasons; confirmIdentifier; job; null for unknown user` | Interface |
| `server/accountDeletion.db.test.ts › RLS: withUser(target/other) and every other maintenance value see 0 job rows and cannot insert or update; no context deletes a job row` | AC 6 |
| `server/accountDeletion.db.test.ts › purge policies (pinned context via set_config) delete only A's accounts/credit_grants/credit_ops rows; unpinned deletes 0; withUser(A) deletes 0 credit rows` | AC 8 |
| `server/accountDeletion.db.test.ts › privacy: seed item names/ids, photo ids, drive_file_ids, render ids; JSON of preview/status/schedule/cancel contains none; no forbidden key` | AC 7 |
| `server/accountDeletion.db.test.ts › ai_spend_ops count and sum unchanged by schedule/cancel` | OQ-32 guard |
| `server/accounts.db.test.ts › touch isAdmin true -> admin_role true; same day isAdmin false -> false; same day same role -> xmin unchanged` | AC 9 |
| `server/accounts.db.test.ts › getForAdmin: AdminAccount for a known user (keys = ADMIN_ACCOUNT_FIELDS), null for unknown` | Preview source |
| `server/app.test.ts › gate: POST with isWriteBlocked true -> 403 account_deletion_pending and route handler not reached; GET -> isWriteBlocked not called; throws -> 503 db_unavailable, log has code only; owner token -> not called; cross-site POST -> 403 forbidden_origin before the gate` | AC 1 |
| `server/app.test.ts › GET /api/auth/me passes { isAdmin } to accountStore.touch` | Q2 wiring |
| `server/app.db.test.ts › account deletion gate end to end (scheduled -> writes 403 and unchanged rows, reads 200, other user unaffected; cancel -> writes 2xx)` | AC 1 |
| `server/rls.db.test.ts`, `server/schema.db.test.ts`, `server/migrator.db.test.ts` (updated) | Catalog, schema, migrator |

## Approach
1. Migration as above. Run the DB tests and update `rls.db.test.ts`, `schema.db.test.ts`, `migrator.db.test.ts` expectations in the same commit.
2. `server/db.js`: add `"account-deletion"` to `ADMIN_AUDIT_WRITERS`; `withAccountDeletion(pool, fn, { readOnly = false } = {})` via `inTx` with `"select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)"` (copy of `withCreditAdmin`). JSDoc: "Only server/accountDeletion.js calls it." Slice 2 adds the pinned variant.
3. `server/ai/adminAudit.js`: two action constants.
4. `server/accounts.js` (F-1203.1): `touch(userId, email, { isAdmin = false } = {})`:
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
   `$4 = isAdmin === true` (the verified token role only; the owner is protected by `ownerSub`). Add `getForAdmin(userId, { photoCap })` to `createAccountStore`. `ADMIN_ACCOUNT_FIELDS` unchanged (`admin_role` is not in the list response).
5. `server/accountDeletion.js`:
   - `schedule`: validate → `protectedReason` for owner/self → `withAccountDeletion` tx: `lockAccount(client, userId)` (F-1203.1 contract: held in the scheduling transaction); `select email, admin_role from accounts where user_id = $1` (none → `not_found`; `admin_role` → `protected/admin`); `confirmationMatches` (→ `confirm_mismatch`); `insert ... on conflict (user_id) where state in ('scheduled','purging') do nothing returning purge_after` with `scheduled_at = $now`, `purge_after = $now + interval '168 hours'`; no row → select active job → `already_scheduled` (no audit); else `recordAudit(...)` as the last statement → `scheduled`.
   - `cancel`: one tx: `update ... set state = 'cancelled', finished_at = $now, cancelled_by = $actor where user_id = $1 and state = 'scheduled' returning purge_after`; 0 rows → `select state` of the active job: `purging` → `too_late`, else `not_scheduled`; 1 row → `recordAudit` → `cancelled`.
   - `status`: read-only tx, latest row by `id desc`, `toDeletionStatus`.
   - `isWriteBlocked`: read-only tx, `select exists (select 1 from account_deletions where user_id = $1 and state in ('scheduled','purging'))` (partial unique index). No cache (architect R-D): runs on non-GET requests only.
   - `preview`: `accountStore.getForAdmin` (null → null), then a read-only `withAccountDeletion` tx for `admin_role`, email and the latest job.
   - Logs: `{ event: "account_deletion", id?, action, code }` only; no user id, email or counts in logs (app convention).
6. `server/api.js`: after L192:
   ```js
   if (write && accountDeletion && !isOwner(userId, ownerSub)) {
     let blocked;
     try { blocked = await accountDeletion.isWriteBlocked(userId); }
     catch (err) { log({ event: "account_deletion_gate", id, code: err?.code ?? "error" }); return sendError(res, 503, "db_unavailable"); }
     if (blocked) { log({ event: "account_deletion_gate", id, code: "blocked" }); return sendError(res, 403, "account_deletion_pending"); }
   }
   ```
   `/api/auth/me`: `accounts.touch(userId, email, { isAdmin })`.
7. `server/app.js` wiring; adjust fake-pool unit tests only where they fail (rule in the files table).
8. README bullet, `docs/data-model.md` sentence. Run all checks.

Rules: R1 server-only, no client change. R2: the rule text names `supabase/migrations`; the repo uses `db/migrations/` (doc drift noted by F-1203.1 A10); RLS enable + force + policies in the same migration; no applied migration edited; applying is Ming's step. R3: no secret. R4: no Drive call and no Drive id anywhere in this slice. R5: nothing derived stored (`purge_after` is a fixed deadline, checked equal to `scheduled_at + 168 h`; `admin_role` is an observation). R6: no UI copy; the error code is English. R7: files above only. R8: unit + DB tests listed. R9: no UI. Privacy boundary: engine results carry counts, dates and the identifier only (AC 7).

## Specialist input used
- **Write-block flag — job table only (architect R-D), not `accounts.deletion_scheduled_at` (database-optimizer §6).** Reason: the `accounts` row is deleted and recreated, some active users have no `accounts` row until their next `/me` (F-1203.1 A4), and a flag would make this engine depend on F-1203.1's upsert. Alternative recorded: a flag on `accounts` written in the schedule/cancel transaction would save one indexed lookup per non-GET request; switch only if the lookup shows up in latency.
- **Cache on the gate — none (architect).** Rejected the optimizer's 30 s cache: non-GET requests are rare; a cache would let writes through for 30 s after scheduling.
- **Job identity — `id` PK + partial unique index on `user_id` for active states (architect R-B).** Rejected the optimizer's `user_id` primary key: a person who re-joins and is deleted again could not get a second job. Alternative recorded: `user_id` PK with "reset the row on re-schedule" (loses history).
- **Purge order (for slice 2) — Drive pass first (stateless, repeatable), then every row in one transaction that also writes the completion audit row and sets `done` (architect R-C).** Rejected the optimizer's per-phase cursor with batched row deletes (`phase` column): the gate lifts at the same moment the DB becomes empty, so a re-join can never race the Drive cleanup, and no `phase` state is needed. Alternative recorded: phased batches if one transaction exceeds the local `statement_timeout` for very large accounts (500 photos is the cap, so not expected).
- **State names** `scheduled | purging | done | cancelled` (architect); optimizer's `running` renamed.
- **Context:** one maintenance value `account-deletion` (both); unpinned in this slice; slice 2 pins `app.user_id` for the purge (architect §5: new combined context, security-review point). Added: delete policies on `credit_grants`/`credit_ops` (neither consult noticed they have none).
- **`check (purge_after = scheduled_at + ...)`** (both), as `168 hours`.
- **Audit:** writer value + `alter policy` in the same migration (both); action names `account.delete_scheduled/_cancelled/_completed` (architect), not the single `account.delete` (optimizer), since F-1204 requires an entry for each.
- **Interface:** architect R-G (`preview/schedule/cancel/status/isWriteBlocked/runDue`), extended with `origin`, `confirm` and `protected`; optimizer's `scheduleDeletion/cancelDeletion/runDeletion` names not used. Preview limited to the F-1203.1 aggregates (items, photos, renders, render bytes, credits); the architect's `locations`/`wearLogs` counts rejected: they are not in the E12 "May see" list.
- **In-flight: wait, not refuse (both)** — slice 2.
- **Runner: in-process timer + CLI, dry run by default (architect R-A)** — slice 2; cron in the deployment repo is the alternative.
- **Split** into two slices (both).
- **`ai_spend_ops` untouched with a count/sum test (both)**; **`suggest_cache` included (both)**.

## Assumptions
- A1. **Depends on F-1203.1 (not merged; plan at `/home/user/TuDoCuaTui-b-F-1203.1/work/tickets/F-1203.1/plan.md`).** This plan uses its "Contract for later tickets": the `accounts` registry, `touch`, `lockAccount(client, userId)` (held here in the scheduling transaction, and in slice 2's purge transaction), `statsFor`/`toAdminAccount`/`ADMIN_ACCOUNT_FIELDS`, `withAccountAdmin` only inside `accounts.js`, and the typed-confirmation rule (email `lower(trim())`, else `userId`). If F-1203.1 changes those names, adapt here before implementing. This branch must be rebased on F-1203.1 after it merges; the migration must sort after `20261214120000_accounts.sql`.
- A2. The touch/purge race rule from F-1203.1 (touch uses `tryLockAccount` and skips) is what slice 2 relies on; this slice only reads `accounts`.
- A3. Hotspots with open tickets of batch 2026-12-14-1: F-1203.1 (`server/accounts.js`, `server/api.js`, `server/app.js`, `server/db.js`, `server/app.test.ts`, `server/rls.db.test.ts`, `server/schema.db.test.ts`, `server/migrator.db.test.ts`, `db/migrations/README.md`, `docs/data-model.md`); F-1203.2 (may add a single-account read to `accounts.js` — if it lands first with the same purpose as `getForAdmin`, reuse it instead of adding a second); F-1204.2 (`server/api.js`, `server/app.js`, `server/ai/adminAudit.js` routes). Expect rebases. Any sibling migration needs a timestamp other than `20261214130000`.
- A4. `GET /api/ai/credits` may create lazy grant rows during grace (architect R-D); slice 2 serialises them with `lockCreditUser` in the purge transaction.
- A5. In-memory per-user state (quota counters, limiter, folder cache) survives deletion; harmless.
- A6. The job table is not part of backup/restore (not user-visible under `withUser`).
- A7. An admin who uses F-104 self-delete would be refused (`protected/admin`) until the role is removed; acceptable for v1.
- A8. `schedule` needs an `accounts` row; users with data but no row yet get `not_found` until their next app load (F-1203.1 backfill covers all existing users).

## Blocking questions
Status stays READY: each question has a default this plan already implements.
- Q1. **Split.** Default: accept the split below; this ticket is slice 1; F-1204.1.2 is added to the board after F-1204.1 and before F-1204.2.
- Q2. **How to recognise other admins (F-1203.1 A5: no server source).** Default: `accounts.admin_role`, written by `touch` from the verified token on each `/api/auth/me` (role granted → protected; role removed → unprotected after their next app load). Limitation: an admin who has not opened the app since the deploy is not yet recognised (Ming step: ask admins to open the app once). Alternatives: (a) protect only owner + self and treat admin protection as a UI rule; (b) a server config list of protected user ids (`TUDO_PROTECTED_SUBS`).
- Q3. **Deploy order.** Without F-1204.1.2 a scheduled account stays write-blocked past 7 days and is never purged. Default: F-1204.2 may be built in parallel but must not be deployed before F-1204.1.2 is merged.
- Q4. **Status code during grace.** Default `403 account_deletion_pending`; Vietnamese copy and banner belong to F-1204.2 / F-104 (R6).
- Q5. **Monthly-grant farming on re-join** (a re-join in the same month gets a fresh monthly grant, architect risk). Default: accept for v1; follow-up ticket if Ming wants a marker.

## Split proposal
Both consults estimate L and recommend a split. This plan covers **slice 1 = F-1204.1** (~350 lines of production code and SQL plus tests).

**Proposed F-1204.1.2 — Deletion runner and purge** (High: `server/**`; no migration, the schema is in slice 1; depends on F-1204.1).
- Scope:
  - `db.js`: `withAccountPurge(pool, userId, fn)` — `app.user_id = userId` and `tudo.maintenance = 'account-deletion'` in one read-write transaction; only `accountDeletion.js` calls it (guard test). Security review point.
  - `accountDeletion.js`: `runDue({ limit })`. Claim: `update account_deletions set state = 'purging', started_at = coalesce(started_at, $now), lease_expires_at = $now + 15 min, attempts = attempts + 1 where id = (select id ... where state in ('scheduled','purging') and purge_after <= $now and (lease_expires_at is null or lease_expires_at < $now) order by purge_after limit 1 for update skip locked)`.
  - In-flight **wait**: defer (release the lease, no error) while `photoSlots/renderSlots/tagSlots/suggestSlots/backup.slots .count(userId) > 0` or a `tryon_renders` row is `pending` with `claim_expires_at > $now`; delete expired pending rows.
  - Drive pass (stateless, repeatable): candidates = `drive_file_id` of the user's `item_photos` and `tryon_renders` rows (covers legacy root-folder photos) ∪ the user folder listing via `userFolderQuery` + `taggedFilesQuery` / `renderFilesQuery`. Before each delete check in code: not a folder, tag `app` in (`tudo`, `tudo-render`), `appProperties.userId === userId`. 404 = success; backoff on 403/429; never delete or trash a folder. Failures increment `drive_failures`; after 5 runs (~1 h) continue anyway: leftovers are tagged and unreferenced, which the existing sweeps remove.
  - Purge transaction (`withAccountPurge`, `set local statement_timeout = '30s'`): `lockCreditUser(userId)`, the photo-quota lock, `lockAccount(client, userId)`; delete `tryon_renders`, `items` (cascades photos and wear logs), `locations`, `suggest_cache`, `ai_settings`, `credit_ops`, `credit_grants`, `accounts`; `recordAudit(account.delete_completed, counts + driveLeftovers)` with actor = `requested_by`; set `done`, `finished_at`, `counts`.
  - `index.js`: unref'd interval every 10 min plus one run 1 min after boot; cleared on shutdown. CLI `server/account-deletion.js [--apply]`, dry run by default (like `render-sweep.js`).
  - Check `credits.js` refunds of a deleted `credit_ops` row are a no-op, and `renders.js` `completeRender` deletes its Drive file when the pending row is gone (architect finding 3).
- ACs (ticket AC 1, 2, 3, 5, 6 plus OQ-32):
  1. After completion no row with that user id remains in any table with a `user_id` column (an `information_schema` sweep; allowlist `admin_audit`, `account_deletions`), and no Drive file for the user remains except tagged, unreferenced files after a simulated Drive failure (DB test + Drive mock).
  2. Deleting one account never touches another account's rows or Drive files (two seeded users; the Drive mock rejects any delete of a file whose `userId` differs).
  3. A crash injected after the claim, after the Drive pass and inside the purge transaction, then a re-run, ends in the same state as an uninterrupted run; a further run changes nothing and writes no second `account.delete_completed` row.
  4. With an upload or render slot held, or a live pending render lease, the job is deferred; after release it completes.
  5. Re-joining: after the purge, `/api/auth/me` creates a new `accounts` row, `GET /api/ai/credits` shows `welcome: "pending"`, 0 items, and the user appears in the approval list.
  6. `ai_spend_ops` row count and sum for the period are unchanged; `admin_audit` rows about the user remain.
  7. A `touch` during the purge transaction is skipped (holds `lockAccount`); writes reopen when the job is `done`.
- Question for Ming: accept F-1204.1.2 as described? **Default: yes**, added to the board right after F-1204.1, plan-approval gate (High).
