# Implementation log: F-1201.1 (slice a: config store and wiring; the admin GET/PUT API is F-1201.4)

## Attempt 1 — 2026-12-13

### Files touched
| File | Required because |
|---|---|
| `db/migrations/20261213160000_ai_config.sql` (new) | `ai_config` one-row table, RLS enable + force, read and admin-update policies, `credit_ops_credits_check` widened to 0..1000 (price 0) |
| `db/migrations/README.md` | bullet for the migration |
| `server/migrator.js` | `AI_CONFIG_VERSION`, `ai_config` in `RLS_TABLES` |
| `server/db.js` | `withAiConfig` (read-only, `'ai-config'`) |
| `server/ai/aiConfigRules.js` (new) | bounds, defaults, `parseAiConfigRow` |
| `server/ai/aiConfig.js` (new) | cached reader (10 s TTL, shared miss, fail closed, invalidate), `readCapMicroUsd` |
| `server/ai/creditMath.js` | `creditPrice(kind, prices)`, `PRICED_KINDS` (defined here, re-exported by `aiConfigRules.js`) |
| `server/ai/credits.js` | `reserve(userId, opKey, kind, price)` with validation before the pool |
| `server/ai/spendPrices.js` | `MONTHLY_CAP_MICRO_USD` removed |
| `server/ai/spend.js` | cap read from `ai_config` in each transaction; `wouldRefuse(spent, est, cap)` |
| `server/ai/paidCall.js` | config read first, `tryon_off` 409, price passed to reserve, null config 503 |
| `server/ai/renderPlan.js` | `needsDraw`; `renderCost(r, opts, price)` |
| `server/ai/renderRoute.js` | free answer on `!needsDraw`, then try-on check before slot/limiter/claim |
| `server/ai/renderLookup.js` | cost from config only when a draw is needed |
| `server/ai/creditsRoute.js` | costs and `render.enabled` from config |
| `server/ai/routes.js` | `AiContext.aiConfig` typedef |
| `server/ai/catalog.js`, `src/shared/ai/errors.ts` | `tryon_off: 409` (parity) |
| `src/features/settings/copy.ts` | `AI_ERRORS.tryon_off` (the Record type requires it) |
| `server/app.js` | `ai.aiConfig ?? createAiConfig(pool, { now })` on the AI context |
| `server/README.md` | route docs |
| Tests and doubles | see below |

### Tests added / changed
- New: `server/ai/aiConfigRules.test.ts`, `server/ai/aiConfig.test.ts`, `server/ai/aiConfig.db.test.ts` (seed, checks, RLS, AC2 price change, price 0), `server/test/aiConfig.ts` (`fakeAiConfig`, `failingAiConfig`).
- Changed: `creditMath.test.ts`, `credits.test.ts` (invalid price / unknown kind; import-rule test updated), `credits.db.test.ts` (ledger helper defaults the D53 price; credits 0 now ok, -1 rejected), `creditAdmin.db.test.ts`, `spend.test.ts`, `spend.db.test.ts` (cap lowered, cap 0), `spendPrices.test.ts`, `renderPlan.test.ts`, `paidCall.test.ts` (try-on off, price passed, failure), `tagPhoto.test.ts` and `suggestOutfits.test.ts` (try-on off unaffected), `creditsRoute.test.ts`, `creditsRoute.db.test.ts` (TTL case), `renderRoute.db.test.ts` (try-on off, ready render viewable, price 0), `db.test.ts`, `rls.db.test.ts`, `schema.db.test.ts`, `migrator.db.test.ts` (catalog lists, count 22, new file excluded or copied in the partial-migration helpers), `server/test/fake-ai.ts` (`reserve` takes an optional price, records `state.lastPrice`).

### Checks (actual output summary)
- typecheck: exit 0
- format:check: exit 0
- test (TEST_DATABASE_URL set, real Postgres): `Test Files 211 passed (211)`, `Tests 3110 passed (3110)`; the BUG-018 flake (`renderRoute.db.test.ts`, ai_busy) did not appear in this run; my new render tests use fresh servers per case and no concurrency
- build: exit 0

### Out-of-plan files
None beyond the plan's list, except these test files that the signature changes required (all listed in the plan's spirit): `server/ai/creditAdmin.db.test.ts` (already listed), none new. `server/test/fake-ai.ts` (not in the plan's list) needed the optional price argument so the paidCall tests can assert the price passed.

### Differences from the plan (real code after F-1200 and F-1202 merged)
- The dep is `ai.aiConfig` (injected on the `ai` object like `credits` and `spend`), not a top-level `createApp` dep; default `createAiConfig(pool, { now })`. Slice F-1201.4 passes the same instance from `aiContext`.
- `PRICED_KINDS` lives in `creditMath.js` and is re-exported by `aiConfigRules.js`: `aiConfigRules.js` imports `CREDIT_PRICES` from `creditMath.js`, so the reverse import would be a cycle. `creditMath.js` still has no I/O.
- `renderLookup.js` and `renderRoute.js` answer 503 `db_unavailable` when `ai.aiConfig` is null.
- No audit write and no `ai-config-admin` writer wrapper in this slice (F-1201.4); the migration already has the `ai-config-admin` update policy. `ADMIN_AUDIT_WRITERS` is untouched.
- `credits.test.ts` "only X import credits.js / creditMath.js" test updated: `creditsRoute.js` no longer imports `credits.js`; `creditMath.js` importers are `aiConfigRules.js`, `credits.js`, `paidCall.js`.
- The static test matches ai_config SQL (`from|update|into|table ai_config`) rather than every mention, and two code comments were reworded to avoid false matches.
- The postgres cluster behind `db1200.url` (b1200, port 55457) was down; I started it with `pg_ctlcluster 16 b1200 start` to run DB tests.

### Follow-ups (noticed, not done)
- Client: try-on screen "off" state from `render.enabled` and `tryon_off` in `src/features/outfits/tryOn.ts` `BLOCKING_RENDER_CODES` (suggest folding into F-1201.2).
- `renderCost` in `renderPlan.js` is now used only by tests (the plan keeps it; the lookup uses `needsDraw` plus the configured price directly).
- F-1201.4: `withAiConfigAdmin`, `'ai-config-admin'` in `ADMIN_AUDIT_WRITERS`, the `alter policy admin_audit_insert` migration, the routes and the audit entry.

### Scope self-check
- Could the diff be smaller? No: each file is a plan item or a signature-driven test update.
- Diff size: see `git diff --stat` of the commit.
