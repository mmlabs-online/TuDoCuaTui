## Attempt 1 — 2026-12-02

Differences from the plan (written against F-707.2's plan): F-707.2 merged as planned. `parseSuggestBody` returns `{ candidateIds, season, weather, avoidIds, occasion }` with `occasion: id | null`, and the idempotency hash is `hashJson({ candidateIds, season, weather, avoidIds, ...(occasion ? { occasion } : {}) })`. No adjustment was needed. Batch defaults applied: non-empty `avoidIds` = shuffle; the suggest call is no longer aborted on client disconnect. The migration timestamp `20261201120000` sorts after the latest existing file (`20261124120000_credit_ops_replay.sql`).

### Files touched
| File | Required because |
|---|---|
| `db/migrations/20261201120000_suggest_cache.sql` (new) | Table, ENABLE + FORCE RLS, `owner_only`, manual-rollback comment (AC 1, 5) |
| `server/migrator.js` | `suggest_cache` in `RLS_TABLES` (guard) |
| `server/ai/suggestCache.js` (new) | `weatherBucket`, `cacheOccasion`, `suggestFingerprint`, `isUsableCached`, `createSuggestCache` (get / put under `withUser`) |
| `server/ai/paidCall.js` | `onCommitted` hook after a `committed` commit; errors caught, fixed-field log |
| `server/ai/suggestOutfits.js` | `today` once, cache key, lookup before the limiter unless shuffle, `onCommitted`, no `signal` to the provider, header comment |
| `server/ai/routes.js`, `server/app.js` | `suggestCache` in `AiContext` / wiring (injectable) |
| `server/test/fake-ai.ts` | `fakeSuggestCache` |
| `server/ai/suggestCache.test.ts`, `server/ai/suggestCache.db.test.ts` (new) | Unit and real-Postgres store tests |
| `server/ai/suggestOutfits.test.ts` | `start()` injects the fake; new `same-day cache` block; rate-limit and in-flight tests send a shuffle body (`SHUFFLE`) |
| `server/ai/paidCall.test.ts` | `onCommitted` option and 3 hook tests |
| `server/rls.db.test.ts`, `server/schema.db.test.ts` | Table in lists, seed, truncate, catalog, `pg_policies`; new isolation test |
| `server/migrator.db.test.ts` | Forced-tables list (title "all tables forced", count 13 to 14), guard test for `suggest_cache`; `beforeCredit()` drops the new file and the credit-ops guard test copies it back |
| `db/migrations/README.md`, `docs/data-model.md`, `server/README.md` | Docs |

### Tests added / changed
- `suggestCache.test.ts`: weatherBucket, cacheOccasion, suggestFingerprint (changes, wear/order invariance, NFC vs NFD, nulls), isUsableCached.
- `suggestCache.db.test.ts`: empty/put/get, replace, key parts, cleanup of older rows, user isolation.
- `suggestOutfits.test.ts › same-day cache`: hit, hit with no key / balance 0 / cap, miss per key part (incl. UTC+7 midnight), wear logging is a hit, shuffle replaces, first avoidIds request writes, user B miss, stale body miss, <2 candidates no get, disconnect after dispatch (signal not aborted, committed, row written, same-key retry), cache write fails, cache read fails.
- `paidCall.test.ts › onCommitted hook`: 3 tests.
- `rls.db.test.ts`, `schema.db.test.ts`, `migrator.db.test.ts`: as above.
- Existing tests changed: rate-limit and in-flight tests in `suggestOutfits.test.ts` used identical bodies 30+ times; they now hit the cache, so they send `SHUFFLE` (non-empty `avoidIds`) to keep reaching the limiter and the provider.

### Checks (actual output summary)
- format:check: exit 0.
- typecheck: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`).
- test (no DB): 162 files passed, 17 skipped; 2223 passed, 310 skipped.
- test with `TEST_DATABASE_URL=postgres://postgres:pw@localhost:55432/postgres` (local Postgres 16, nothing skipped): 179 files passed; 2533 passed.
- build: exit 0.
- No migration was applied to any real database (test databases only).

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- CLAUDE.md still says `supabase/migrations/` in R2; the real path is `db/migrations/`.
- tag-photo still aborts on client disconnect (out of scope).

### Scope self-check
- Could the diff be smaller? No: the table, store, hook, route and the exact-list catalog tests depend on each other.
- Diff size: see `git diff --shortstat` plus about 400 lines in 4 new files.
