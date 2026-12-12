## Attempt 1 — 2026-12-12

### Files touched
| File | Required because |
|---|---|
| `db/migrations/20261212140000_character_refs.sql` (new) | App-wide `character_refs` table, RLS ENABLE + FORCE and policies in the same file (AC 1, 3, 4) |
| `db/migrations/20261212150000_character_ref_kind.sql` (new) | Expand-only `ai_spend_ops_kind_check` with `character_ref` (A3); comments avoid the literal credit constraint text |
| `server/migrator.js` | `CHARACTER_REFS_VERSION` and `character_refs` in `RLS_TABLES` |
| `server/db.js` | `withCharacterAdmin` (setting `character-admin`, clears `app.user_id`); not in `MAINTENANCE_TASKS` |
| `server/ai/characters.js` (new) | Frozen `CHARACTERS`, ids, A4 text, `buildCharacterPrompt`, `characterCacheRef`, `parseCharacterCacheRef` |
| `server/ai/characterStore.js` (new) | Drive-root file store, `listCharacterRows`, `getCharacterRef`, `createCharacterStore` (`list`, `currentVersion`, `commit`) |
| `server/ai/characterRoutes.js` (new) | `handleAdminCharacters` (GET list, POST generate) and `handleCharacters` (GET list) |
| `server/ai/openai.js` | `OPENAI_GENERATIONS_URL`, `buildGenerateBody`, `openAiGenerateCall` (text-only, JSON) |
| `server/ai/spendPrices.js` | `KIND_CEILINGS.character_ref`; image branch now covers it (no "owner" in comments) |
| `server/api.js` | 3 routes, dispatched before the `itemId` UUID check; ctx gets `characters`, `characterSlots` |
| `server/app.js` | Injectable `characterStore`; `characterSlots = createInFlight({ perUser: 1, total: 1 })` |
| `docs/data-model.md` | One entry for `character_refs` |
| Tests: see below | AC verification, R8 |

### Tests added / changed
- `server/ai/characters.test.ts` (new): ids frozen, cache ref and parse round trip (accepted by `checkRenderMeta`), prompt (ASCII, byte ceiling, unknown id throws), static `image[]` only in openai.js, no body-reading words, no renders.js/tryon_renders, Drive tag not matched by the sweep queries.
- `server/ai/characterStore.db.test.ts` (new, real Postgres): commit insert/replace/stale/conflict, renders identical across a replace, `getCharacterRef` in `withUser`, DB check violations.
- `server/ai/characterRoutes.test.ts` (new): non-owner 403 (all methods, zero I/O), handler second layer, 415/400 body rejections with `Connection: close`, 404 ids, key unset 409, happy path order and Drive root file, replace v2 with no delete, cap/unpriced, provider error, Drive failures, commit conflict cleanup, single-flight `ai_busy`, both list endpoints.
- `server/ai/openai.test.ts`: `buildGenerateBody`, `openAiGenerateCall` cases; the static test also asserts one generations fetch.
- `server/ai/spendPrices.test.ts`: `character_ref` = 53_000 micro-USD, null on text rows and unknown models, ceiling frozen. `spend.test.ts` already asserts `USER_KINDS` and the migration/`KIND_CEILINGS` match; both pass unchanged with the new file.
- `server/rls.db.test.ts`: catalog and pg_policies lists, new `character_refs` describe (withUser select only, no delete under any setting, withCharacterAdmin insert/update, spend/app-keys/credit-admin cannot write).
- `server/migrator.db.test.ts`: version count 17 to 19, forced list, unlink/cp lists, new "leaves character_refs unforced" case.

### Checks (actual output summary)
Run with a throwaway local Postgres 16 (scram-sha-256, `TEST_DATABASE_URL` set); the `*.db.test.ts` suites ran (no skips).
- typecheck: `tsc --noEmit && tsc -p tsconfig.server.json`, exit 0.
- format:check: "All matched files use the correct format."
- test: Test Files 191 passed (191); Tests 2728 passed (2728). DB re-run of characterStore, rls, migrator, migrate.cli, schema: 5 files, 109 tests passed.
- build: built in 458ms, exit 0.
- The throwaway Postgres was stopped and its data directory deleted.

### Out-of-plan files
- `server/schema.db.test.ts`: its "RLS enabled and forced on all tables" list needed `character_refs`.
- `server/ai/cutover.test.ts`: "only paidCall.js calls credits.reserve and spend.reserve" now expects `characterRoutes.js` for spend (the route reserves spend only, no credits); a new assertion keeps `credits.reserve` to paidCall.js alone.
- `server/migrator.db.test.ts`: the plan listed only the kind file for the `beforeCredit` unlink and cp lists; the `character_refs` file also has to be unlinked and copied back, else the guard fails on the missing credit tables.

### Follow-ups (noticed, not done)
- CLAUDE.md R2/R4 and Risk tiers still name `supabase/` paths (A10).
- Generations parameters and price are unverified (A2, A3); M-57 checks must name `POST /v1/images/generations`.
- F-711.4 reads `getCharacterRef` inside its `withUser` transaction and decides the cache-key fallback (A1).
- `oxfmt` prints "No config found, using defaults"; pre-existing.

### Scope self-check
- Could the diff be smaller? No; production changes are the plan's file list, and the three out-of-plan test edits are forced by existing guard tests.
- Diff size: tracked files +367 / -8, plus 9 new files (2 migrations, 4 server modules, 3 test files).
