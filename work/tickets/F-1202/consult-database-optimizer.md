# Consult — database-optimizer — F-1202 (2026-12-13, batch 2026-12-13-1)

## Findings
- `server/db.js` `inTx` forbids nested transactions (AsyncLocalStorage guard). Every admin path is its own wrapper with one fixed maintenance value: `withAppKeys` ('app-keys'), `withCreditAdmin` ('credit-admin'), `withCharacterAdmin` ('character-admin'). These wrappers set `tudo.maintenance` and blank `app.user_id`. So the audit insert must run on the SAME `client` inside each existing wrapper, and the audit policy must accept those values.
- Write sites: `appKeys.js` replace (line ~77, inside `withAppKeys`) and delete (~100); `creditAdmin.js` `updateSettings`, `approveWelcome`, `addManual` (each already in one `withCreditAdmin` tx); `characterStore.js` `commit` (`withCharacterAdmin`). Routes in `adminRoutes.js`, `adminCreditRoutes.js` and `characterRoutes.js` only call these stores. The actor is currently not passed to the stores.
- Pattern to copy: `character_refs` migration (RLS enable and force, maintenance-value policies, no delete policy). `credit_grants_guard` is the immutability trigger precedent (errcode 23514).
- No existing audit table. DB tests live in `server/*.db.test.ts`, for example `appKeys.db.test.ts` and `rls.db.test.ts`. `adminCreditRoutes.test.ts` is the route-level test.

## Recommendations
1. Migration `db/migrations/<ts>_admin_audit.sql` (expand-only, with a manual rollback comment):
   - Columns: `id bigint generated always as identity primary key`, `created_at timestamptz not null default now()`, `actor_user_id text not null` (the same type as the user id columns elsewhere), `action text not null check (action ~ '^[a-z0-9_.]{1,64}$')`, `target_user_id text null`, `old_value jsonb null`, `new_value jsonb null`.
   - Add checks that bound the size of the jsonb values (`pg_column_size` or `octet_length(...::text) <= 2048`).
   - Index: the identity `id` is monotonic, so latest-first paging is `order by id desc`, with keyset `where id < $cursor limit n+1`. Optionally add `(target_user_id, id desc)`, but not in this ticket.
   - `enable` and `force row level security`.
   - Policies: `admin_audit_insert` for insert with check `tudo.maintenance in ('app-keys','credit-admin','character-admin','admin-audit')`. `admin_audit_read` for select using `= 'admin-audit'`. No update or delete policy.
2. Guard trigger: `before update or delete` for each row, plus `before truncate` for each statement. It raises 23514 'admin_audit is append-only'. Use `set search_path = ''`, as `credit_grants_guard` does. Also `revoke update, delete, truncate on admin_audit from <app role>`, if the app role is not the table owner. Owner hand-correction needs `disable trigger` in the same tx (same note as the credit migration).
3. Reads: add `withAdminAudit(pool, fn, {readOnly})` in `db.js` with the value 'admin-audit'. Put the audit SQL in one module, `server/ai/adminAudit.js`, exporting `recordAudit(client, {actor, action, target, old, new})` (insert only) and `listAudit(pool, {before, limit})`. Cap the limit at 50 and return `nextBefore`. Add `GET /api/admin/audit` behind the same owner/admin gate (F-1200 claim).
4. Same-transaction writes: thread `actorUserId` into each store method (for example `replace(provider, key, actor)`). Call `recordAudit(client, ...)` as the last statement in the existing `fn`. Then an audit failure rolls back the action, and the action's failure writes no audit row. Record only when something changed: for `addManual` skip `replay` and `grant_key_mismatch`, and for `approveWelcome` skip `already_approved` and `not_found`.
5. Content rules (store what has already been checked and no more):
   - Key replace or delete: action `ai_key.replaced` or `ai_key.deleted`, `new_value = {provider}` only. Never store the hint, ciphertext or old hint. Hard-code the shape in `recordAudit` callers, not pass-through of request bodies.
   - Settings: old and new `{welcomeAmount, monthlyAmount}`. To capture old, `select ... for update` before the update inside the same tx.
   - Approve: `target_user_id`, `new = {amount}`. Manual: target, `{amount}` (omit `grant_key` or keep it, since it is an idempotency key, not a secret).
   - Character generate: `{id, version}` only, with no drive file id, no bytes and no prompt.
6. Tests:
   - DB test (`adminAudit.db.test.ts`): update, delete and truncate all fail, including with the maintenance value set. Insert with no or wrong maintenance value fails. Select as a normal user (`withUser`) returns 0 rows.
   - Per-route tests: a fake or real pool where an audit insert error makes the route return a failure and leaves the action unchanged (rollback). The actor equals the token user id, and the row exists per action.
   - Key test: no row contains the key or hint substrings.
   - Unit test for paging: order, cursor and the limit cap. UI test at 390px and in dark mode.

## Risks
- The audit policy must list every maintenance value, so a later admin wrapper (F-1201, F-1203, F-1204) must add its value, or the new action will fail. Prefer a single named constant or list, and a test that iterates the wrappers.
- An ordering gap: identity ids can commit out of order, so a latest-first page may briefly miss an in-flight row. This is acceptable for an admin view.
- `statement_timeout` is 5s: keep the paging query on the `id` index.
- Key delete is an admin action not in the ticket's list. It is cheap to audit and I recommend including it (see the open question).
- Migration is on a High path, so it needs Ming's plan approval.

## Open questions
- Should key delete and character regenerate failures be audited? I suggest yes for delete, and no for failures.
- Is `actor_user_id` a plain text copy, or a foreign key to a users table? A plain copy is better: it keeps the log if a user is purged.
- Does F-1200 expose the actor to the handlers as `userId` (adminRoutes receives `userId` and `ownerSub` today)? Confirm before threading.
