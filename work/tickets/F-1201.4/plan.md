Status: READY

# Plan — F-1201.4: AI config admin API

## Scope summary
- `docs/feature-list.md` E12, F-1201 (line 529): "one app-wide settings row … holding the credit price per action, the monthly spend cap and the try-on switch; owner-only `GET`/`PUT`". The owner-only part is narrowed by OQ-36 (below). The row, reader and consumers are merged (F-1201.1). This ticket adds the admin `GET`/`PUT`.
- F-1201 AC (lines 533, 537-539):
  - "Non-admins get 403 on every new route (test)."
  - "The cap cannot be set above the hard ceiling (OQ-25) or below 0. Lowering it below this month's spend turns AI off at once; nothing is refunded."
  - "Prices are whole numbers within bounds fixed in the plan (for example 0 to 100); a price of 0 needs an extra confirmation". The confirmation is UI only, in F-1201.2 (F-1201.1 plan A4).
  - "Every change writes an audit entry (F-1202) with old and new values."
- D61 / OQ-36 (line 573): "replacing or deleting AI provider keys (F-706.3) and raising the spend cap stay owner-only; every other admin action is open to admins."
- D61 / OQ-25 (line 577): "the owner may set any value from $0 to a hard ceiling of $20 held in server config". The ceiling is `HARD_CAP_CEILING_MICRO_USD` in `server/ai/aiConfigRules.js:11`.
- D61 / OQ-35 (line 579): "no price above 100 credits without a new decision". This is `PRICE_MAX` in `aiConfigRules.js:9`.
- Contract: `work/tickets/F-1201.1/plan.md` lines 146-152 (slice b API contract plus audit) and lines 295-318 (outline). F-1201.2 builds on it. **This plan does not change the contract.**
- Ticket ACs: 403 for non-admins and for a non-owner cap raise; 400 `invalid_input` with field and reason; cache invalidated and one audit row only on a real change; bounds 0-100 and 0..$20.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Non-admins get 403. A non-owner admin who raises the cap gets 403; lowering it is allowed | `server/ai/adminAiConfigRoutes.test.ts`, the "403 …" and "cap raise/lower …" tests. `server/ai/adminAiConfig.db.test.ts`: "non-owner admin raise → 403, row and audit unchanged; lower → 200 + audit row" |
| 2 | Invalid bodies get 400 `invalid_input` with the planned `field` and `reason` | `server/ai/adminValidate.test.ts` › `parseAiConfigBody` cases. `adminAiConfigRoutes.test.ts` › "400 invalid_input: field/reason per case; update never called" |
| 3 | A successful PUT invalidates the config cache and writes one audit row, only when a value changed | `server/ai/aiConfig.test.ts` › `update` unit tests (invalidate after commit; no-op makes no UPDATE and no audit). `adminAiConfig.db.test.ts`: "PUT change → exactly one ai_config.updated row with old/new; GET /api/ai/credits shows the new price at once", "no-op PUT → 200, no audit row, updated_at unchanged", "audit insert failing → 503, row unchanged" |
| 4 | Prices 0-100 and cap 0..$20 ceiling are enforced | `adminValidate.test.ts` boundary cases (-1, 0, 100, 101, 1.5, "1", null; cap -1, 0, 20000000, 20000001). `adminAiConfig.db.test.ts`: "owner sets prices 0/100 and cap 0/20000000 → 200 and stored" |

Run: `pnpm typecheck`, `pnpm format:check`, `pnpm test`, `pnpm build`. The DB tests need the local test Postgres (`dbAvailable`).

## Ming verification after merge
- The migration `20261213170000_ai_config_audit.sql` runs on the home server at the next deploy (the normal migrate step).
- After that, as owner: `GET /api/admin/ai-config` works in the admin screen (once F-1201.2 lands), and one test PUT shows up in the audit list.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `db/migrations/20261213170000_ai_config_audit.sql` (new) | `alter policy admin_audit_insert on admin_audit with check (current_setting('tudo.maintenance', true) in ('app-keys', 'credit-admin', 'character-admin', 'ai-config-admin'));` with a header comment and a manual rollback comment (the same statement without `'ai-config-admin'`) | The audit row must be written in the ai-config-admin transaction (F-1202 plan; `20261213140000_admin_audit.sql:4`) | Yes |
| `server/db.js` (line 45; new fn after `withAiConfig`, ~line 155) | Add `'ai-config-admin'` to `ADMIN_AUDIT_WRITERS`. Add `withAiConfigAdmin(pool, fn)`: always read-write, `inTx(pool, [same set_config sql, "ai-config-admin"], false, fn)`, JSDoc "Only server/ai/aiConfig.js calls it" | Narrow write path (policy `ai_config_admin_update`, merged) | Yes |
| `server/ai/aiConfigRules.js` (append) | Pure helpers: `aiConfigAuditValue(cfg)` → `{ photoFill, suggest, outfitRender, capMicroUsd, tryOnEnabled }`; `sameAiConfig(a, b)` (the 5 values); `toAiConfigView(cfg, canRaiseCap)` → `AiConfigView` with `capCeilingMicroUsd: HARD_CAP_CEILING_MICRO_USD`, `priceMax: PRICE_MAX`, `updatedAt: new Date(cfg.updatedAt).toISOString()` | Pure logic first; unit-tested (R8) | Yes |
| `server/ai/aiConfig.js` (lines 10-11, 39-48, 50-68) | Factor out `readRow(client)` (select, exactly 1 row, `parseAiConfigRow`), shared by `load`. Add instance methods `readFresh()` (`withAiConfig`, no cache read or write) and `update(next, { actorUserId, canRaiseCap })` (see Approach 3). Import `withAiConfigAdmin` and `ADMIN_AUDIT_ACTIONS`/`needActor`/`recordAudit`. Update the doc line on `invalidate` | All `ai_config` SQL must stay in this file (static test `aiConfig.test.ts:135-140`) | Yes |
| `server/ai/adminAudit.js` (lines 8-25) | `AI_CONFIG_UPDATED: "ai_config.updated"`; `"PUT /api/admin/ai-config": ADMIN_AUDIT_ACTIONS.AI_CONFIG_UPDATED` | Route coverage test `adminAudit.test.ts:79-93` | Yes |
| `server/ai/adminValidate.js` (append; header line 2) | `parseAiConfigBody(body)` reusing `exactObject` and `isValidPrice`/`isValidCap` from `aiConfigRules.js`. Header comment: add "and the AI config admin route (F-1201.4)" | AC2, AC4 | Yes |
| `server/ai/adminAiConfigRoutes.js` (new) | `handleAdminAiConfig(req, res, { userId, isAdmin, ownerSub, aiConfig, id, log })`: GET/PUT handling (Approach 4). Comments must not contain `from/update/into/table ai_config` or `withAiConfig` (static test regex) | The route | Yes |
| `server/api.js` (match after line 89; dispatch before line 213) | `if (parts.length === 4 && a === "admin" && b === "ai-config") {` / `return { route: "/api/admin/ai-config", allow: "GET, PUT" };` (route and allow **on one line**, so the scan regex sees them). Dispatch: `if (m.route === "/api/admin/ai-config") return await handleAdminAiConfig(req, res, { userId, isAdmin, ownerSub, aiConfig: ai?.aiConfig ?? null, id, log });` plus the import | Wiring; no change to app.js (consult item 7) | Yes |
| `server/README.md` (after line 68) | Rows for `GET` and `PUT /api/admin/ai-config` (shape, codes, owner-only raise, audit) | Route docs | Yes |
| `db/migrations/README.md` (after line 34) | Entry for `20261213170000_ai_config_audit` (adds `ai-config-admin` to the `admin_audit_insert` writers) | Migration docs | Yes |
| `server/rls.db.test.ts` (line 419) | The `pg_policies` snapshot gains `'ai-config-admin'::text` in the ARRAY | The snapshot is hard-coded | Yes |
| `server/migrator.db.test.ts` (lines 629, 653, 767) | `const AI_CONFIG_AUDIT = "20261213170000_ai_config_audit.sql"`; unlink it in `beforeCredit`, copy it back next to `AI_CONFIG` | Otherwise `beforeCredit` leaves an `alter policy` on a missing `admin_audit` table and the migrator tests fail | Yes |
| `server/db.test.ts` (after line 222) | `withAiConfigAdmin` wrapper test | Wrapper | Yes |
| `server/ai/aiConfigRules.test.ts` (append) | Tests for the 3 helpers | R8 | Yes |
| `server/ai/aiConfig.test.ts` (append) | Unit tests for `readFresh` / `update` with a fake pool or client | R8, AC3 | Yes |
| `server/ai/adminValidate.test.ts` (append) | `parseAiConfigBody` table | AC2, AC4 | Yes |
| `server/ai/adminAudit.test.ts` | No edit expected. The coverage test must pass with the new route. Edit only if the `>= 7` count or the shape needs it | AC3 | Yes |
| `server/ai/adminAiConfigRoutes.test.ts` (new) | Route tests through `createApp` with `headerAuth()` and a fake `ai.aiConfig` (pattern of `adminCreditRoutes.test.ts:1-60`) | AC1, AC2 | Yes |
| `server/ai/adminAiConfig.db.test.ts` (new) | Real-Postgres tests (owner role; pattern of `aiConfig.db.test.ts:1-46` and `creditAdmin.db.test.ts:169-181`) | AC1, AC3, AC4 | Yes |

Not touched: `server/app.js` (the shared `aiConfig` is already on `aiContext`, `app.js:96`), `server/me.js` (the PUT is **not** in `OWNER_ONLY_ROUTES`), `server/test/aiConfig.ts` (route tests use their own fake; existing callers cast `as never`).

## Data model / migration
- No new table or column. One new migration, `db/migrations/20261213170000_ai_config_audit.sql`, containing only `alter policy admin_audit_insert on admin_audit with check (current_setting('tudo.maintenance', true) in ('app-keys', 'credit-admin', 'character-admin', 'ai-config-admin'));`.
- RLS on `ai_config` is already complete (`20261213160000_ai_config.sql:26-29`: read includes `'ai-config-admin'`, update only for `'ai-config-admin'`).
- `select … for update` under `ai-config-admin` needs both the select and update policies, and both exist.
- The action `ai_config.updated` matches the `admin_audit.action` check `^[a-z0-9_]{1,32}\.[a-z0-9_]{1,31}$`.
- Downgrade (manual, in a comment): the same `alter policy` without `'ai-config-admin'`. Expand-only and safe to apply before the code ships.

## API contract
Unchanged from `work/tickets/F-1201.1/plan.md` lines 149-152. Repeated here for the implementer:

| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/admin/ai-config` | none | 200 `AiConfigView` = `{ prices: { photo_fill, suggest, outfit_render }, capMicroUsd, capCeilingMicroUsd: 20000000, priceMax: 100, tryOnEnabled, updatedAt (ISO string), canRaiseCap }`. Fresh DB read (not the cache) | 200, 403 `forbidden`, 405 (`Allow: GET, PUT`), 503 `db_unavailable` | admin or owner. `canRaiseCap` = `isOwner(userId, ownerSub)` |
| PUT | `/api/admin/ai-config` | Exact `{ prices: { photo_fill, suggest, outfit_render }, capMicroUsd, tryOnEnabled }`. Prices are ints 0..100; the cap is an int 0..20000000 | 200 `AiConfigView` after commit; the in-process cache is invalidated | 200; 400 `invalid_input` `{ field: "body" \| "prices.photo_fill" \| "prices.suggest" \| "prices.outfit_render" \| "capMicroUsd" \| "tryOnEnabled", reason: "shape" \| "priceInvalid" \| "capInvalid" \| "flagInvalid" }`; 403 `forbidden` (non-admin, or cap > stored cap while not the owner, logged `owner_only`); 403 `forbidden_origin`; 405; 503 `db_unavailable`. Non-JSON or oversize bodies get the existing `readJson` codes (415/413/400) | admin or owner. Only the owner may raise the cap |

Audit: action `ai_config.updated`, `targetUserId` null, `oldValue`/`newValue` = `{ photoFill, suggest, outfitRender, capMicroUsd, tryOnEnabled }`. Written in the same transaction, only when at least one value changed.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/adminValidate.test.ts` › "parseAiConfigBody: valid body → value; non-object, array, null, missing/extra top key, prices not an exact object (missing/extra/array) → body/shape" | AC2 |
| `server/ai/adminValidate.test.ts` › "parseAiConfigBody: each price -1, 101, 1.5, '1', null → prices.<kind>/priceInvalid (first bad field in order photo_fill, suggest, outfit_render); 0 and 100 accepted" | AC2, AC4 |
| `server/ai/adminValidate.test.ts` › "parseAiConfigBody: cap -1, 20000001, 0.5, '0', null → capMicroUsd/capInvalid; 0 and 20000000 accepted; tryOnEnabled 'true', 1, null → tryOnEnabled/flagInvalid" | AC2, AC4 |
| `server/ai/aiConfigRules.test.ts` › "aiConfigAuditValue flattens to the 5 keys, no key matches the audit secret regex; sameAiConfig true for equal values (ignores updatedAt), false for each single difference" | AC3 |
| `server/ai/aiConfigRules.test.ts` › "toAiConfigView: ceiling, priceMax, ISO updatedAt from a Date, canRaiseCap passed through, prices copied" | contract |
| `server/ai/aiConfig.test.ts` › "readFresh reads through the read-only ai-config tx, never serves or fills the cache" | GET is fresh |
| `server/ai/aiConfig.test.ts` › "update: non-owner raise → forbidden_raise, no UPDATE, no audit insert, no invalidate; lower by a non-owner → UPDATE + audit insert last, then invalidate after commit" | AC1, AC3 |
| `server/ai/aiConfig.test.ts` › "update: equal values → status ok with the stored row, no UPDATE, no audit insert; a failing audit insert rejects and the cache is not invalidated; invalid actorUserId throws before any query" | AC3 (A1) |
| `server/db.test.ts` › "withAiConfigAdmin begins read-write, sets tudo.maintenance 'ai-config-admin' with app.user_id blank, commits" | wrapper |
| `server/ai/adminAiConfigRoutes.test.ts` › "403 forbidden for a non-admin on GET and PUT; aiConfig never called" | AC1 |
| `server/ai/adminAiConfigRoutes.test.ts` › "GET as owner → canRaiseCap true; as admin → false; body equals AiConfigView" | contract |
| `server/ai/adminAiConfigRoutes.test.ts` › "cap raise/lower: admin non-owner forbidden_raise → 403 forbidden, log code owner_only, no amounts in logs; admin lower and price/switch change → 200 view" | AC1 |
| `server/ai/adminAiConfigRoutes.test.ts` › "400 invalid_input: field/reason per case; update never called" | AC2 |
| `server/ai/adminAiConfigRoutes.test.ts` › "405 with Allow: GET, PUT on POST/DELETE; 403 forbidden_origin on cross-site PUT; 503 when aiConfig is null or throws" | contract |
| `server/ai/adminAiConfig.db.test.ts` › "owner PUT change → 200; ai_config updated; exactly one ai_config.updated row with actor, null target, old/new flat values; GET /api/ai/credits shows the new price at once (same app instance)" | AC3, AC5-of-F-1201 |
| `server/ai/adminAiConfig.db.test.ts` › "no-op PUT → 200, no audit row, updated_at unchanged" | AC3 (A1) |
| `server/ai/adminAiConfig.db.test.ts` › "non-owner admin raise → 403, row and audit unchanged; lower → 200 and one audit row; member → 403" | AC1 |
| `server/ai/adminAiConfig.db.test.ts` › "owner sets prices 0 and 100 and cap 0 and 20000000 → 200 and stored; 101 / 20000001 → 400, row unchanged" | AC4 |
| `server/ai/adminAiConfig.db.test.ts` › "audit insert failing (fail_audit trigger) → 503 db_unavailable, row unchanged; trigger dropped in finally" | AC3 atomicity |
| `server/ai/adminAiConfig.db.test.ts` › "concurrent: owner raise and admin lower in parallel both serialize on for update; final row and audit rows are consistent (2 rows, second old = first new)" | for-update |
| `server/ai/adminAudit.db.test.ts` (existing) › "ADMIN_AUDIT_WRITERS equals the values in the admin_audit_insert policy…" passes unchanged | migration and code drift |
| `server/rls.db.test.ts` (existing, snapshot updated) | policy |

## Approach
1. **Migration and writers** (all three change together, consult risk): add the new `alter policy` file, add `'ai-config-admin'` to `ADMIN_AUDIT_WRITERS`, update the `rls.db.test.ts:419` snapshot, update the `migrator.db.test.ts` file list, and add the `db/migrations/README.md` entry. R2 in spirit: a new file, RLS kept, no applied migration edited.
2. **`withAiConfigAdmin`** in `db.js`, copied from `withCreditAdmin` but without the `readOnly` option (always read-write).
3. **`aiConfig.js`**:
   - `readFresh()` = `withAiConfig(pool, readRow)`.
   - `update(next, { actorUserId, canRaiseCap })`:
     1. Call `needActor(actorUserId)`.
     2. In `withAiConfigAdmin`: `readRow` with `SELECT_SQL + " for update"` gives `old`.
     3. If `next.capMicroUsd > old.capMicroUsd && !canRaiseCap`, return `{ status: "forbidden_raise" }`.
     4. If `sameAiConfig(old, next)`, return `{ status: "ok", config: old }`. Add a comment that this differs on purpose from `creditAdmin.updateSettings`, which audits every PUT.
     5. Otherwise run `update ai_config set price_photo_fill=$1, price_suggest=$2, price_outfit_render=$3, monthly_cap_micro_usd=$4, tryon_enabled=$5, updated_at=$6::timestamptz returning …` with `$6 = new Date(now()).toISOString()` (the `nowIso` pattern from `creditAdmin.js:26`, so tests can fix the clock).
     6. Require `rowCount === 1` and parse the returned row.
     7. Call `recordAudit(c, { actorUserId, action: AI_CONFIG_UPDATED, oldValue: aiConfigAuditValue(old), newValue: aiConfigAuditValue(config) })` as the last statement.
     8. After the wrapper resolves with `ok`, call `invalidate()`. It is never called inside fn, and never after a rejection.
4. **Route** `adminAiConfigRoutes.js`, modelled on `adminCreditRoutes.js:33-78`:
   - Second-layer `canAdmin` → 403. `!aiConfig` → 503.
   - GET: `toAiConfigView(await aiConfig.readFresh(), isOwner(userId, ownerSub))`.
   - PUT: `readJson(req, { limit: 4096 })`, then `parseAiConfigBody` (failure → 400 with field and reason), then `update`.
   - `forbidden_raise` → `log({ event: "admin_ai_config", id, action: "put", code: "owner_only" })` and 403 `forbidden`.
   - Success → 200 view with `canRaiseCap`. Any thrown error → 503 `db_unavailable`.
   - Logs carry fixed fields only (event, id, action, code), never amounts or user ids.
5. **api.js**: add the match and dispatch. The blanket `/api/admin` gate (lines 164-173), 405 and `forbidden_origin` come for free.
6. **adminAudit.js** entries and **README** rows land in the same commit as the api.js match, because the coverage test is bidirectional.
7. Tests, then Checks.

Rules:
- R1: server only; the client is F-1201.2.
- R3: no secrets; audit values are flat numbers and booleans.
- R5: no derived values stored.
- R7: no client, me.js or app.js changes.
- R8: unit tests for the parser, helpers and update logic.
- Privacy boundary of E12: no user content or ids in logs or audit values, apart from the actor id, which `recordAudit` requires.

## Specialist input used
`consult-software-architect.md`:
- Adopted item 1: SQL stays in aiConfig.js; keep `invalidate()` clearing `inflight`.
- Adopted item 2: reuse `isValidPrice`/`isValidCap`.
- Adopted item 3: `recordAudit` on the same client, no nested tx.
- Adopted item 4: route coverage on one line, plus the policy and snapshot updates.
- Adopted item 5: only the `alter policy` migration and README.
- Adopted item 6: not in `OWNER_ONLY_ROUTES`; the raise check lives in the handler and transaction.
- Adopted item 7: use `ai?.aiConfig`; no app.js change (drops outline step 8).
- Adopted all recommendations: no-op skips UPDATE and audit; compare against the locked row; `exactObject` shape first; invalidate after commit; flat audit keys; the `nowIso` pattern.
- Open questions: resolved as A1 and A2.

## Assumptions
- A1: A no-op PUT (all 5 values equal to the locked row) runs no UPDATE, writes no audit row, does not move `updated_at`, and returns 200 with the stored view. It still calls `invalidate()`, which is harmless and keeps "a successful PUT invalidates the cache" literal.
- A2: GET reads through `withAiConfig` (read-only `'ai-config'`) via `readFresh()`, keeping the write wrapper's surface to `update` only.
- A3: The raise check is strict `>` against the stored cap under `for update`. Setting the same cap is not a raise, so a non-owner can save other fields unchanged.
- A4: Validation reports the first failing field in this order: body shape, `prices.photo_fill`, `prices.suggest`, `prices.outfit_render`, `capMicroUsd`, `tryOnEnabled`. One error per response, like `parseSettingsBody`.
- A5: The cap check against the ceiling happens in the parser (400 `capInvalid`) before any DB access. The owner check needs the stored value, so it happens in the transaction.
- A6: A stored row that fails `parseAiConfigRow` (corrupt) answers 503 `db_unavailable` on these admin routes. The contract lists only 503, and the credits route's 500 is not part of this contract.
- A7: When `ai` is not configured (no KEK), `ai?.aiConfig` is null and both routes answer 503 `db_unavailable`. This matches ai-keys behaviour.
- A8: `updated_at` comes from the app clock (`now()` injected into `createAiConfig`, `app.js:96`), like `credit_settings`.
- A9: The migration timestamp is `20261213170000` as the F-1201.1 outline says. If a ticket planned in parallel (for example F-1203.1) picks the same or a later timestamp, the later one to merge renames its file. The migrator orders by name, and both files are independent.
- A10: Hotspots, expect rebases:
  - Also likely edited by F-1203.1 / F-1204.1 (BACKLOG, same batch): `server/api.js`, `server/db.js`, `server/README.md`, `db/migrations/README.md`, `server/rls.db.test.ts`, `server/migrator.db.test.ts`, `server/db.test.ts`, and possibly `server/ai/adminAudit.js` and `adminValidate.js`.
  - F-1201.2 touches client files only.
  - F-1201.5 touches the try-on client only.
- A11: Lowering the cap below this month's spend turns AI off at once without a refund. This needs no new code: the meter reads the cap inside its transaction (merged in F-1201.1). It is covered there, not retested here beyond the stored value.

## Blocking questions
None.

## Split proposal
None. Estimate: ~200 product lines (migration, db.js, aiConfig.js, rules helpers, parser, route, api.js, READMEs) and ~400 test lines.
