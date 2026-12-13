Status: READY

# Plan — F-1202: Admin audit log (slice F-1202.1: table, writes, read API)

## Scope summary
`docs/feature-list.md` E12, F-1202 (lines 531-534):
> - An append-only table of admin actions: who (the acting account's user id, so actions of different admins are told apart), when, action, target user id (if any), old and new values. No secrets, no key hints, no user content. Owner can read it in the admin screen (latest first, paged). Existing actions (key replace, grant settings, approvals, manual credits, character generate) start writing to it.
> - **AC:** no admin route succeeds without its audit row in the same transaction (test); the table has no update or delete path from the app; a key change records only "replaced", never the key or hint (test).
> - Retention: OQ-29.

`docs/feature-list.md` line 580:
> **OQ-29 Audit log retention.** **Answered (D61, Ming 2026-12-13: default).** Default: kept indefinitely (small table); entries about a deleted account keep only the user id and counts.

`docs/feature-list.md` line 528 (F-1201, the next consumer):
> Every change writes an audit entry (F-1202) with old and new values.

`work/decisions.md` D60: "`/api/admin/*` is allowed for admin or owner" (the read route follows this, A3). D61: OQ-29 kept indefinitely; privacy boundary of E12 (no photo, render or item contents in admin responses).

Ticket: "New append-only table (migration with RLS/narrow access path): actor user id, time, action, target user id (if any), old and new values; no secrets, key hints or user content." Out of scope: "Audit entries for F-1201/F-1203/F-1204 actions (added in those tickets)."

This plan covers slice **F-1202.1** (AC1-AC4 plus the read API). AC5 (admin screen) is slice F-1202.2, see `## Split proposal`.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | No admin route succeeds without its audit row in the same transaction | `server/ai/adminAudit.test.ts` › "every non-GET /api/admin route in api.js is audited or explicitly exempt" (static coverage); `server/ai/adminAudit.db.test.ts` › "same transaction: a failing audit insert rolls back the action" (one case per action: key replace, key delete, settings, approve, manual grant, character commit); `server/ai/creditAdmin.db.test.ts` › "PUT /api/admin/credits/settings with audit insert failing -> 503 and settings unchanged" (end to end through `createApp`); per-action "exactly one row" cases in `adminAudit.db.test.ts` |
| 2 | The table has no update or delete path from the app | `server/ai/adminAudit.db.test.ts` › "update, delete and truncate fail with 23514 under every writer value and as the owner role"; "insert without a writer value, with a wrong value, or under withUser fails; select under withUser returns 0 rows"; `server/rls.db.test.ts` pg_policies snapshot shows only `admin_audit_insert` and `admin_audit_read` (no UPDATE/DELETE policy); `server/ai/adminAudit.test.ts` › "no source file outside tests contains update/delete/truncate of admin_audit" |
| 3 | A key change records only "replaced", never the key or its hint | `server/ai/adminAudit.db.test.ts` › "key put records ai_key.replaced with {provider} only; no row text contains the key, its last 4 or the masked hint" |
| 4 | Entries record which admin acted (actor user id) | `server/ai/adminAudit.db.test.ts` › "actor_user_id is the caller for each action (OWNER_A, OWNER_B)"; `server/ai/adminCreditRoutes.test.ts`, `adminRoutes.test.ts`, `characterRoutes.test.ts` › "store receives the token user id as actor" |
| 5 | Admin screen lists entries latest first, paged; 390px and dark mode | **Slice F-1202.2.** In this slice: `GET /api/admin/audit` returns latest first with a keyset cursor — `adminAudit.db.test.ts` › "listAudit: latest first, nextBefore cursor, limit cap 50, empty table"; `server/ai/adminAuditRoutes.test.ts` |

## Ming verification after merge
- Apply the migration on the home server (the `migrate` one-shot, part of the normal deploy); confirm `/readyz` is green.
- Perform one admin action (for example change grant settings to the same values), then `GET /api/admin/audit` in the browser devtools while signed in as owner: one entry with your user id. (The screen arrives with F-1202.2.)

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `db/migrations/20261213140000_admin_audit.sql` (new) | Table `admin_audit`, checks, RLS enable+force, policies `admin_audit_insert`/`admin_audit_read`, guard function and triggers, manual rollback comment | AC1, AC2 | Yes |
| `db/migrations/README.md` (after line 32) | One bullet describing `20261213140000_admin_audit` (writers list, append-only trigger, not in backup) | Docs convention | Yes |
| `server/db.js` (after line 40; new function after line 191) | `export const ADMIN_AUDIT_WRITERS`; `withAdminAudit(pool, fn)` read-only with value `'admin-audit'` | Single list of writer values; read path | Yes |
| `server/migrator.js` (lines 112-134) | `ADMIN_AUDIT_VERSION = "20261213140000"`; `admin_audit` in `RLS_TABLES` | RLS forced guard | Yes |
| `server/ai/adminAudit.js` (new) | `ADMIN_AUDIT_ACTIONS`, `AUDITED_ADMIN_ROUTES`, `AUDIT_EXEMPT_ADMIN_ROUTES`, `recordAudit(client, entry)`, `createAdminAuditLog(pool).list({ before, limit })` | One module owns all audit SQL | Yes |
| `server/ai/adminValidate.js` (append after line 48) | `parseAuditQuery(query: string)` pure | Validate `before`/`limit` | Yes |
| `server/ai/adminAuditRoutes.js` (new) | `handleAdminAudit(req, res, ctx)` for `GET /api/admin/audit`, `canAdmin` second layer | Read API | Yes |
| `server/ai/appKeys.js` (lines 61-104) | `put(provider, rawKey, actorUserId)`, `delete(provider, actorUserId)`; `recordAudit` in the same `withAppKeys` tx; delete uses `rowCount` | AC1, AC3, AC4 | Yes |
| `server/ai/creditAdmin.js` (lines 44-167) | `updateSettings(s, actorUserId)` (select old `for update` first), `approveWelcome(userId, actorUserId)`, `addManual(userId, amount, grantKey, actorUserId)`; `recordAudit` last in each tx on a real change | AC1, AC4 | Yes |
| `server/ai/characterStore.js` (lines 92-132) | `commit({ ..., actorUserId })`; `recordAudit` on ok | AC1, AC4 | Yes |
| `server/ai/adminRoutes.js` (lines 84, 95) | Pass `userId` as actor to `put`/`delete` | AC4 | Yes |
| `server/ai/adminCreditRoutes.js` (lines 74, 93, 122) | Pass `userId` as actor | AC4 | Yes |
| `server/ai/characterRoutes.js` (lines 197-205) | Pass `actorUserId: userId` to `commit` | AC4 | Yes |
| `server/api.js` (match near line 83; ctx typedef 104-124; dispatch after line 221) | Route `/api/admin/audit` allow `GET`; ctx `adminAudit`; dispatch to `handleAdminAudit` with `query`, `userId`, `ownerSub`, `isAdmin` | Read API | Yes |
| `server/app.js` (deps typedef ~line 30, defaults ~line 54, `handleApi` call ~line 161) | `adminAudit = pool ? createAdminAuditLog(pool) : null`; pass to `handleApi` | Plumbing | Yes |
| `server/README.md` (after line 67) | Row for `GET /api/admin/audit`; note on PUT/DELETE ai-keys, settings, approve, grants, generate: "writes an audit row in the same transaction" | Docs | Yes |
| `server/ai/adminAudit.test.ts` (new) | Unit: `recordAudit` validation (rejects before query), SQL has no `returning`; static coverage and source rules | AC1, AC2 | Yes |
| `server/ai/adminAudit.db.test.ts` (new) | Real Postgres (owner role): append-only, RLS, writers list = policy, per-action rows, rollback, key content, actor, list paging | AC1-AC5(API) | Yes |
| `server/ai/adminAuditRoutes.test.ts` (new) | Route: 200 shape, 400 bad query, 403 non-admin, 405, 503 | API | Yes |
| `server/ai/adminValidate.test.ts` | `parseAuditQuery` cases | Pure logic (R8) | Yes |
| `server/ai/appKeys.db.test.ts` (calls at lines 42-200) | Pass an actor to `put`/`delete` | Signature change | Yes |
| `server/ai/appKeys.test.ts` (3 call sites) | Same | Signature change | Yes |
| `server/ai/creditAdmin.db.test.ts` | Pass an actor; add the end-to-end rollback test | AC1 | Yes |
| `server/ai/creditAdmin.test.ts` (lines 46-66) | Pass an actor; add "throws on invalid actor before connect()"; advisory-lock index assertions unchanged (`calls[2]`) | Signature change | Yes |
| `server/ai/characterStore.db.test.ts` (9 call sites) | Pass `actorUserId` | Signature change | Yes |
| `server/ai/adminRoutes.test.ts`, `server/ai/adminCreditRoutes.test.ts`, `server/ai/characterRoutes.test.ts` (line 260 `toHaveBeenCalledWith`) | Fakes accept the actor; assert actor = token user id | AC4 | Yes |
| `server/db.test.ts` | `withAdminAudit` sets `'admin-audit'`, blanks `app.user_id`, `begin read only` | Wrapper | Yes |
| `server/rls.db.test.ts` (catalog lines 375-386; pg_policies snapshot from line 409) | Add `admin_audit` and its two policies | Catalog tests | Yes |
| `server/schema.db.test.ts` (lines 250-266) | Add `admin_audit` to the forced list | Catalog test | Yes |
| `server/migrator.db.test.ts` (lines 703-725) | Add `admin_audit` to "all tables forced" | Catalog test | Yes |

Grep for other callers before editing: `rg "\.(put|delete)\(|updateSettings\(|approveWelcome\(|addManual\(|\.commit\(" server` (non-store hits such as `fake-drive.ts`, `rateLimit.js` are unrelated).

## Data model / migration
`db/migrations/20261213140000_admin_audit.sql` (expand-only; an older image ignores the table):

```
-- F-1202 (D61, OQ-29): append-only record of admin actions. App-wide, no user content. Kept indefinitely.
-- Writers: the admin transactions whose tudo.maintenance value is in server/db.js ADMIN_AUDIT_WRITERS.
-- Reader: withAdminAudit ('admin-audit'). No update/delete policy; admin_audit_guard blocks update, delete, truncate.
-- A later admin path adds its value with: alter policy admin_audit_insert on admin_audit with check (...);
-- DB-owner hand correction: alter table admin_audit disable trigger admin_audit_guard; (same tx), then enable.
-- Not part of backup or restore.
-- Manual rollback (never run automatically):
--   drop table admin_audit; drop function admin_audit_guard();
create table admin_audit (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_user_id uuid not null,
  action text not null check (action ~ '^[a-z0-9_]{1,32}\.[a-z0-9_]{1,31}$'),
  target_user_id uuid,
  old_value jsonb check (old_value is null or (jsonb_typeof(old_value) = 'object' and octet_length(old_value::text) <= 2048)),
  new_value jsonb check (new_value is null or (jsonb_typeof(new_value) = 'object' and octet_length(new_value::text) <= 2048))
);
alter table admin_audit enable row level security;
alter table admin_audit force row level security;
create policy admin_audit_insert on admin_audit for insert
  with check (current_setting('tudo.maintenance', true) in ('app-keys', 'credit-admin', 'character-admin'));
create policy admin_audit_read on admin_audit for select
  using (current_setting('tudo.maintenance', true) = 'admin-audit');
create function admin_audit_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'admin_audit is append-only' using errcode = '23514';
end $$;
create trigger admin_audit_guard before update or delete on admin_audit
  for each row execute function admin_audit_guard();
create trigger admin_audit_guard_truncate before truncate on admin_audit
  for each statement execute function admin_audit_guard();
```

- `actor_user_id`/`target_user_id` are `uuid` like every `user_id` column (D32); plain copies with no FK (no users table, D50), so entries survive a user purge (OQ-29).
- Index: only the primary key; the list query is `order by id desc` with `where id < $before` (keyset, stays under the 5 s `statement_timeout`).
- No `grant`/`revoke` (migrations README forbids `grant`; policies + trigger cover the app role).

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/admin/audit` | query `before` (optional, decimal id `^[1-9][0-9]{0,17}$`), `limit` (optional integer 1..50, default 20); any other key → 400 | 200 `{ entries: [{ id: string, createdAt: string (ISO), actorUserId: string, action: string, targetUserId: string \| null, oldValue: object \| null, newValue: object \| null }], nextBefore: string \| null }`, latest first | 200, 400 `invalid_input` `{ field, reason }`, 403 `forbidden`, 405 (`Allow: GET`), 503 `db_unavailable` | admin or owner (D60, F-1200 `canAdmin`) |

Existing mutating admin routes: unchanged request/response; on audit failure they return the existing 503 `db_unavailable` (the store throws, the route's catch maps it) and nothing is changed.

Stored values per action (hard-coded shapes, never request bodies):
| Action (`ADMIN_AUDIT_ACTIONS`) | Route | target | old | new |
|---|---|---|---|---|
| `ai_key.replaced` | PUT `/api/admin/ai-keys/:provider` | null | null | `{ provider }` |
| `ai_key.deleted` | DELETE `/api/admin/ai-keys/:provider` (only when a row was deleted) | null | null | `{ provider }` |
| `credit_settings.updated` | PUT `/api/admin/credits/settings` | null | `{ welcomeAmount, monthlyAmount }` | `{ welcomeAmount, monthlyAmount }` |
| `welcome.approved` | POST `.../pending/:userId/approve` (status `approved` only) | userId | null | `{ amount }` |
| `credits.manual_added` | POST `.../users/:userId/grants` (status `created` only) | userId | null | `{ amount }` |
| `character.generated` | POST `/api/admin/characters/:id/generate` (commit ok only) | null | `{ version }` or null (first) | `{ character, version }` |

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/adminAudit.test.ts` › "recordAudit rejects bad actor, unknown action, bad target, non-object or nested or >2048-byte values, and secret-looking keys (apiKey, key, keyHint, hint, ciphertext) before any query" | AC3, R8 |
| `server/ai/adminAudit.test.ts` › "recordAudit issues one insert on the given client, parameters only, no `returning`" | AC1 |
| `server/ai/adminAudit.test.ts` › "every non-GET /api/admin route in api.js is a key of AUDITED_ADMIN_ROUTES or AUDIT_EXEMPT_ADMIN_ROUTES; every AUDITED value is in ADMIN_AUDIT_ACTIONS" (static regex over `route: "/api/admin…", allow: "…"` in `server/api.js`) | AC1 |
| `server/ai/adminAudit.test.ts` › "only adminAudit.js (and db.js) mention admin_audit / withAdminAudit; no non-test source matches /(update\|delete from\|truncate)\s+admin_audit/i" | AC2 |
| `server/ai/adminAudit.db.test.ts` › "update, delete and truncate fail with 23514 under each ADMIN_AUDIT_WRITERS value, under 'admin-audit', and as the owner role with no setting" | AC2 |
| `server/ai/adminAudit.db.test.ts` › "insert with no value, 'ai-spend', 'admin-audit', or under withUser fails (42501); select under withUser and under each writer returns 0 rows" | AC2 |
| `server/ai/adminAudit.db.test.ts` › "ADMIN_AUDIT_WRITERS equals the values in the admin_audit_insert policy and each one can insert" (reads `pg_policies.with_check`) | F-1201.1 drift guard |
| `server/ai/adminAudit.db.test.ts` › "check constraints: bad action, array value, oversize value rejected (23514)" | schema |
| `server/ai/adminAudit.db.test.ts` › "one row per action with the shapes in the plan table; replay, already_approved, not_found, unknown_user, grant_key_mismatch, delete of a missing key and commit conflict write none" | AC1 |
| `server/ai/adminAudit.db.test.ts` › "same transaction: a failing audit insert rolls back the action" — test installs `before insert on admin_audit` raising trigger via the admin pool; for each of put, delete, updateSettings, approveWelcome, addManual, commit: the call rejects and `ai_app_keys` / `credit_settings` / `credit_grants` / `character_refs` are unchanged; trigger dropped in `finally` | AC1 |
| `server/ai/adminAudit.db.test.ts` › "key put records ai_key.replaced with {provider} only; no row text contains the key, its last 4 or the masked hint" (key ending `wxyz`) | AC3 |
| `server/ai/adminAudit.db.test.ts` › "actor_user_id is the caller for each action (OWNER_A, then OWNER_B)" | AC4 |
| `server/ai/adminAudit.db.test.ts` › "listAudit: empty -> {entries: [], nextBefore: null}; 45 rows, limit 20: ids descending, nextBefore = last id, third page 5 rows and null; limit > 50 is capped by the parser" | API |
| `server/ai/creditAdmin.db.test.ts` › "PUT /api/admin/credits/settings with audit insert failing -> 503 db_unavailable and settings unchanged" | AC1 end to end |
| `server/ai/creditAdmin.test.ts` › "approveWelcome, addManual and updateSettings throw on an invalid actor before connect()" | R8 |
| `server/ai/adminAuditRoutes.test.ts` › "owner and admin (x-test-admin) get 200 with the list shape; a member gets 403 before the store is called; POST 405 Allow GET; bad before/limit/unknown key 400 invalid_input; store throws -> 503; adminAudit null -> 503" | API, D60 |
| `server/ai/adminValidate.test.ts` › "parseAuditQuery: '' -> defaults; before=123&limit=50 ok; before=0, 01, -1, abc, 19 digits, limit=0, 51, 2.5, duplicate keys, unknown key -> invalid" | R8 |
| `server/ai/adminRoutes.test.ts` › "PUT and DELETE pass the token user id as actor to the store" | AC4 |
| `server/ai/adminCreditRoutes.test.ts` › "settings, approve and grants pass the token user id as actor" | AC4 |
| `server/ai/characterRoutes.test.ts` › "commit receives actorUserId = token user id" | AC4 |
| `server/db.test.ts` › "withAdminAudit runs begin read only and sets tudo.maintenance 'admin-audit' with app.user_id blank" | wrapper |
| `server/rls.db.test.ts`, `server/schema.db.test.ts`, `server/migrator.db.test.ts` catalog lists updated | AC2, R2-equivalent |

## Approach
1. **Migration** as above. Add `ADMIN_AUDIT_VERSION` + `admin_audit` to `RLS_TABLES` in `server/migrator.js`. README bullet.
2. **`server/db.js`**:
   - `/** Maintenance values allowed to insert into admin_audit (policy admin_audit_insert). A new admin wrapper adds its value here AND in an `alter policy` migration; adminAudit.db.test.ts checks both match. */ export const ADMIN_AUDIT_WRITERS = Object.freeze(["app-keys", "credit-admin", "character-admin"]);`
   - `withAdminAudit(pool, fn)` → `inTx(pool, [same set_config sql as withCharacterAdmin, "admin-audit"], true, fn)`. Always read-only. Only `adminAudit.js` calls it.
3. **`server/ai/adminAudit.js`** (the interface F-1201.1 uses):
   - `export const ADMIN_AUDIT_ACTIONS = Object.freeze({ AI_KEY_REPLACED: "ai_key.replaced", AI_KEY_DELETED: "ai_key.deleted", CREDIT_SETTINGS_UPDATED: "credit_settings.updated", WELCOME_APPROVED: "welcome.approved", CREDITS_MANUAL_ADDED: "credits.manual_added", CHARACTER_GENERATED: "character.generated" })` — F-1201.1 adds one entry (e.g. `AI_SETTINGS_UPDATED: "ai_settings.updated"`).
   - `export const AUDITED_ADMIN_ROUTES = Object.freeze({ "PUT /api/admin/ai-keys/:provider": "ai_key.replaced", "DELETE /api/admin/ai-keys/:provider": "ai_key.deleted", "PUT /api/admin/credits/settings": …, "POST /api/admin/credits/pending/:userId/approve": …, "POST /api/admin/credits/users/:userId/grants": …, "POST /api/admin/characters/:id/generate": … })` (same `"<METHOD> <template>"` format as F-1200's `OWNER_ONLY_ROUTES`) and `AUDIT_EXEMPT_ADMIN_ROUTES = Object.freeze(["POST /api/admin/ai-keys/:provider/test"])` (no state change).
   - `/** Inserts one audit row on `client`, which must be inside a transaction opened by a wrapper whose value is in ADMIN_AUDIT_WRITERS. Call it as the last statement of the action's fn so a failure rolls the action back. Throws on invalid input before any query. */ export async function recordAudit(client, { actorUserId, action, targetUserId = null, oldValue = null, newValue = null })`. Validation: `toUserId(actorUserId) === actorUserId`; `action` in `Object.values(ADMIN_AUDIT_ACTIONS)`; target null or valid user id; each value null or a plain flat object whose leaves are number/string/boolean/null, no key matching `/key|hint|cipher|secret|token|prompt/i`, `JSON.stringify` ≤ 2048 bytes. SQL: `insert into admin_audit (actor_user_id, action, target_user_id, old_value, new_value) values ($1, $2, $3, $4::jsonb, $5::jsonb)` — **no `returning`** (the writer has no SELECT policy).
   - `export function createAdminAuditLog(pool)` → `{ list({ before = null, limit = 20 }) }`: `withAdminAudit`, `select id, created_at, actor_user_id, action, target_user_id, old_value, new_value from admin_audit where ($1::bigint is null or id < $1::bigint) order by id desc limit $2` with `limit + 1`; returns `{ entries, nextBefore }` (`id` as string, `createdAt` ISO). Throws if `limit` is outside 1..50 (programmer error; the route validates first).
4. **Stores** (actor validated with the same `toUserId` check before the pool is touched; throws `"actorUserId required"`):
   - `appKeys.put(provider, rawKey, actorUserId)`: after the upsert in the same `withAppKeys` fn, `recordAudit(client, { actorUserId, action: AI_KEY_REPLACED, newValue: { provider } })`. `delete(provider, actorUserId)`: `const r = await client.query("delete … where provider = $1", …); if (r.rowCount === 1) await recordAudit(…AI_KEY_DELETED…)`. Response unchanged.
   - `creditAdmin.updateSettings(s, actorUserId)`: `select welcome_amount, monthly_amount from credit_settings for update` → update → `recordAudit(… CREDIT_SETTINGS_UPDATED, oldValue, newValue …)`. `approveWelcome(userId, actorUserId)`: record only in the `done.rows[0]` branch, `targetUserId: userId, newValue: { amount }`. `addManual(userId, amount, grantKey, actorUserId)`: record only when `created`, `newValue: { amount }`.
   - `characterStore.commit({ ..., actorUserId })`: when `row` exists, `recordAudit(… CHARACTER_GENERATED, oldValue: c.expectedVersion === null ? null : { version: c.expectedVersion }, newValue: { character: c.id, version: row.version })`. No Drive id, bytes, model or prompt.
5. **Handlers** pass the actor: `adminRoutes.js` `appKeys.put(provider, parsed.apiKey, userId)`, `appKeys.delete(provider, userId)` (wrap the delete call in the existing error behaviour; a throw already surfaces as the default 500 path today — add a `try/catch` → 503 `db_unavailable` matching `list`, see A9); `adminCreditRoutes.js` lines 74/93/122; `characterRoutes.js` `commit({ …, actorUserId: userId })` (its catch already maps to 503, and `newFileId` cleanup still deletes the file on rollback).
6. **Read route** `server/ai/adminAuditRoutes.js`: `handleAdminAudit(req, res, { query, userId, ownerSub, isAdmin, adminAudit, id, log })`: `canAdmin` second layer → 403; `adminAudit` null → 503; `parseAuditQuery(query)` → 400 `invalid_input`; `list` → 200; catch → 503. Logs `{ event: "admin_audit", id, action: "list", code }` only (no ids). `api.js`: `match` gains `if (parts.length === 4 && a === "admin" && b === "audit") return { route: "/api/admin/audit", allow: "GET" };`, the gate and owner-only checks from F-1200 apply unchanged; dispatch `if (m.route === "/api/admin/audit") return await handleAdminAudit(…)`.
7. **`parseAuditQuery`** in `adminValidate.js` (pure, `URLSearchParams`): returns `{ ok: true, value: { before: string | null, limit: number } }` or `{ ok: false, field, reason }`.
8. **Tests** as listed. DB tests never `truncate admin_audit` (the trigger blocks it): they take `select coalesce(max(id), 0)` as a per-test baseline and filter `id > baseline`.
9. Run Checks: `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

Rules: R2 (in this project: `db/migrations/` with RLS enable+force and named policies in the same migration, never editing applied files; catalog tests updated); R3 (no new client env); R5 (nothing derived stored); R7 (no F-1201/F-1203/F-1204 actions); R8 (unit tests for `recordAudit` validation and `parseAuditQuery`, DB tests for the rest). E12 privacy boundary: stored values are provider names, amounts, versions and user ids only; the read response carries nothing else.

## Specialist input used
- consult-database-optimizer Rec 1 (table, identity id, checks, keyset on `id`, RLS, policies): adopted; `actor_user_id`/`target_user_id` are `uuid` (the actual user id type), not `text`; action check tightened to `area.verb`.
- Rec 2 (guard trigger for update/delete/truncate, 23514, `search_path = ''`): adopted; the `revoke` is dropped (migrations README forbids grant statements, and policies + trigger already close every app path).
- Rec 3 (`withAdminAudit`, one module, `recordAudit(client, …)`, `listAudit`, cap 50, `nextBefore`, admin gate): adopted; listing exposed as `createAdminAuditLog(pool).list` to match the other stores' injection in `app.js`.
- Rec 4 (actor threaded into stores, audit last in the same fn, record only real changes): adopted.
- Rec 5 (content shapes): adopted; manual grant stores `{ amount }` without the request key; character stores `{ character, version }`.
- Rec 6 (tests): adopted; rollback proven with a test-installed failing trigger on real Postgres, plus one end-to-end route case.
- Risk "policy must list every writer value": adopted as `ADMIN_AUDIT_WRITERS` + a DB test comparing it with the policy, and a static route-coverage test.
- Open questions: resolved as A4, A5, A6 below.

## Assumptions
- A1: Builds on the F-1200 plan (`/home/user/TuDoCuaTui-b-F-1200/work/tickets/F-1200/plan.md`): `canAdmin`/`isOwner`/`roleOf` in `server/me.js`, `isAdmin` passed to the admin handlers, the actor is the existing `userId` in each handler ctx. This branch is based on main without F-1200; implementation starts after F-1200 is merged (rebase first).
- A2: F-1201.1 calls `recordAudit(client, { actorUserId, action, oldValue, newValue })` from inside its own wrapper transaction, adds its value to `ADMIN_AUDIT_WRITERS`, adds its action to `ADMIN_AUDIT_ACTIONS` and its route to `AUDITED_ADMIN_ROUTES`, and widens the policy with `alter policy admin_audit_insert …` in its own migration.
- A3: The read route is open to admin and owner (ticket "Owner/admin can read it", D60 "`/api/admin/*` is allowed for admin or owner"); the feature list's "Owner can read it" predates D60.
- A4: Key delete is audited (`ai_key.deleted`); failed actions (provider error, conflict, validation errors) are not.
- A5: `actor_user_id` is a plain uuid copy with no FK, so entries survive a user purge (OQ-29).
- A6: The actor is the handler's `userId` (F-1200 keeps it; no new plumbing).
- A7: No-op outcomes write no row: approve `already_approved`/`not_found`, manual `replay`/`grant_key_mismatch`/`unknown_user`, delete of a missing key, commit conflict. The original change already has its row. Settings PUT always writes a row (the update always runs).
- A8: PUT key records `ai_key.replaced` for both first set and replace (one upsert route; AC "records only replaced").
- A9: `adminRoutes.js` PUT/DELETE gain a `try/catch` mapping a store throw to 503 `db_unavailable` (today an unexpected throw escapes to the app's generic error path); this is needed so an audit failure gives a clean error.
- A10: The actor's role (owner/admin) is not stored; the spec asks for the user id only. Follow-up if wanted.
- A11: `admin_audit` is not part of backup/restore (app-wide, like `ai_app_keys`).
- A12: Hotspots: `server/api.js`, `server/app.js`, `server/ai/adminRoutes.js`, `adminCreditRoutes.js`, `characterRoutes.js`, `adminRoutes.test.ts`, `adminCreditRoutes.test.ts`, `characterRoutes.test.ts`, `server/README.md` are edited by F-1200 (PLANNING, batch 2026-12-13-1); `server/db.js`, `server/api.js`, `server/app.js`, `rls.db.test.ts`, `schema.db.test.ts`, `migrator.js` will be edited by F-1201.1. Expect rebases.

## Blocking questions
None.

## Split proposal
Estimated ~370 lines of server product code plus migration and ~550 lines of tests for this slice; the UI adds ~220 product lines and ~200 test lines, which together exceed one implement/review cycle.

- **F-1202.1 (this plan):** migration, writes from every existing admin action, `GET /api/admin/audit`. AC1-AC4. F-1201.1 depends only on this slice.
- **F-1202.2 (admin screen, AC5):** not planned in detail here. Outline: `src/data/aiAdmin.ts` `AdminAuditEntry`, `AdminAuditPage`, `listAudit(before?: string)` with a strict parser; `src/features/admin/audit.ts` (pure `auditSummary(entry)` per action, unknown action falls back to the raw name) + test; `src/features/admin/format.ts` `dateTimeLabel` (UTC+7) + test; `src/features/admin/AuditSection.tsx` (latest first, `shortId` actor/target with full id in `title`, "Xem thêm" button using `nextBefore`, reuse `sectionState`); `copy.ts` `audit` block (R6); `AdminModal.tsx` adds the section; `AdminModal.test.tsx` fake gains `listAudit` and section tests; manual 390px and dark mode (R9). No High path.
