# Implementation log — F-712.2

## Attempt 1 — 2026-12-13

### Files touched
| File | Required because |
|---|---|
| `server/ai/config.js` | `loadSuggestProvider`; `initAi` validates it first and returns `suggestProvider` (AC1) |
| `server/index.js` | `ai` JSDoc type gets `suggestProvider` |
| `server/ai/shared.js` | `SUGGEST_MODELS`, `kindTargets()`; `KIND_TARGET` now only `outfit_render` (renderLookup.js reads it) |
| `server/app.js` | `aiContext.targets = kindTargets(ai.suggestProvider ?? "claude")` |
| `server/ai/routes.js` | `targets` in the `AiContext` typedef |
| `server/ai/paidCall.js` | ordered target chain in one credit op, `FALLBACK_CODES`, `onAttempt`, `call` gets `provider` |
| `server/ai/suggestOutfits.js` | dispatch on provider, log meta (`provider`, `fallback`, `primaryCode`), comment |
| `server/ai/claude.js` | `maxTokens` parameter (1024 default, 2048 for suggest) |
| `server/ai/spendPrices.js` | suggest `inputTokens` 32,000 -> 15,000 (measured), comments |
| `server/ai/creditMath.js` | `CREDIT_PRICES.suggest = 3` |
| `server/ai/outfitSuggest.js` | `SUGGEST_LIMITS.candidates = 30` |
| `src/features/outfits/suggest.ts` | `AI_CANDIDATE_CAP = 30` |
| `.env.example`, `server/README.md` | `TUDO_SUGGEST_PROVIDER` |
| `docs/feature-list.md` | price 1 -> 3, cap 30 notes |
| `server/test/fake-ai.ts` | per-provider `keys`, `capOn`; suggest price 3; refund returns the price that was charged |
| tests | see below |

### Tests added / changed
- `config.test.ts`: `loadSuggestProvider` (unset/claude/gemini; "", "Claude", " claude", "openai"), `initAi` returns provider and throws with AI_KEK unset.
- `index.cli.test.ts`: invalid and empty `TUDO_SUGGEST_PROVIDER` -> exit 2, value not printed.
- `shared.test.ts` (new): `kindTargets` order, frozen, every target priced.
- `paidCall.test.ts`: fallback matrix, missing/unreadable primary key, both keys missing, credit/cap stops, fallback reserve cap/unpriced, two reserves and settles, both fail, res destroyed, DB error between attempts, single-target kinds; price 3.
- `suggestOutfits.test.ts`: provider claude/gemini, default claude, 503 fallback, validation fallback, both fail + replay, 401 no fallback, missing claude key, committed fallback replay, 30 ids / 31 -> 400, 30 candidates + 40 avoid under 8192 bytes, log key sets; existing price/balance/model assertions updated (3 credits, gemini-3.8-flash).
- `claude.test.ts` (suggest max_tokens 2048, tag 1024), `spendPrices.test.ts` (30-candidate ceiling, exact formula, max_tokens regex), `creditMath.test.ts`, `creditsRoute.test.ts` (suggest 3), `parity.test.ts` (cap parity), `suggest.test.ts` (cap 30).

### Checks (actual output summary)
- typecheck: `tsc --noEmit && tsc -p tsconfig.server.json` exit 0
- format:check: "All matched files use the correct format." (461 files)
- test: Test Files 188 passed | 25 skipped; Tests 2715 passed | 444 skipped
- build: exit 0, built in 433ms

### Out-of-plan files
- `server/ai/outfitSuggest.test.ts` — cap 20 -> 30 assertions.
- `server/ai/spend.test.ts` — `cheapestEstimate` test assumed suggest > photo_fill for Flash-Lite; with the lower suggest ceiling suggest is cheaper, so it now asserts the minimum.
- `server/ai/creditsRoute.test.ts` — default costs now show suggest 3.

### Deviations from the plan
- Measured worst-case prompt + schema is 12,722 bytes (30 candidates, all in avoid, occasion set), so the ceiling is 12,722 + 1,000 + 500 = 14,222 -> `inputTokens` **15,000**, not ~28,000. The plan's A6 capacity numbers are therefore too pessimistic: about 15,000 in / 4,096 out per call.
- `parity.test.ts` reads `suggest.ts` as text instead of importing it: importing it pulls `src/data/*` (extensionless imports) into `tsconfig.server.json` and typecheck fails.
- `spendPrices.test.ts` max_tokens guard regex now reads `maxTokens` default and explicit values, since `max_tokens` is a parameter now.
- Since F-1201.1 is merged, the charged price comes from `ai_config`; `CREDIT_PRICES.suggest = 3` only changes the default/fallback constant. The stored `price_suggest` row (migration default 1, or whatever Ming set in admin) decides the real charge.

### Follow-ups (noticed, not done)
- Ming: check the `ai_config.price_suggest` value in the admin screen; the migration default is 1 and is not changed here.
- A1: credits route still reports `provider`/`capReached` from `SHARED_TEXT`; add per-kind suggest gating.
- A12: `mapClaudeError` maps 400/529 to `provider_unavailable`, so a request bug falls back on every tap; `primaryCode` in the log shows it.
- M-69 before any release that can reach Claude.

### Scope self-check
- Could the diff be smaller? No; the chain, config and tests are one change.
- Diff size: about +867 / -165 lines across 28 tracked files plus 2 new (`shared.test.ts`, this log), mostly tests.

## Attempt 2 (REWORK: review Attempt 1, security B1, Ming decision 2026-12-13 option (a))

### Files touched
- `server/ai/outfitSuggest.js` — `buildSuggestPrompt` sends only colours in `COLOR_IDS` and seasons in `SEASONS`, deduped; returns `colorsById` (the same filtered colours) for the style check. Required by B1.
- `server/ai/suggestOutfits.js` — uses `colorsById`; guard before `runPaidCall`: `Buffer.byteLength(prompt) + Buffer.byteLength(JSON.stringify(schema)) + 1500 > KIND_CEILINGS.suggest.inputTokens` -> 503 `server_misconfigured`, no reserve, no spend. Required by B1.
- `server/ai/spendPrices.js` — `KIND_CEILINGS.suggest.inputTokens` 15,000 -> 25,000 and comment. Required by B1.
- `server/ai/spendPrices.test.ts` — true worst-case ceiling test (name/material at limits in 4-byte chars plus `"`, all 16 colours, 4 seasons, longest category `accessory`, all in avoid, occasion, schema + 1,000 + 500, rounded up to 1,000, <= 32,000; asserts equality with the constant); allow-list test.
- `server/ai/suggestOutfits.test.ts` — guard test (ceiling lowered through a mocked getter): 503, no fetch, no credit reserve, no spend reserve.
- `server/ai/spend.test.ts` — import invariant now lists `suggestOutfits.js` as a second importer of `spendPrices.js` (read-only guard).
- `db/migrations/20261213170000_ai_config_suggest_price.sql` — NEW; `price_suggest = 3 where price_suggest = 1`, under `set_config('tudo.maintenance','ai-config-admin', true)` because `ai_config` is forced (update policy). No role/grant statements. Issue 1.
- `server/ai/aiConfig.db.test.ts` — RESET uses `price_suggest = 3`; new test re-runs the migration (1 -> 3, 7 stays 7). Skipped without a DB.
- `server/migrator.db.test.ts` — beforeCredit drops the new file too; migration count 22 -> 23. Skipped without a DB.
- `db/migrations/README.md` — one line for the new migration.
- `docs/feature-list.md` — credit table row and admin-config row now say the price lives in `ai_config` (suggest 3 via the migration). Issue 2.

### A6 capacity (corrected)
- True worst-case prompt + schema between 23.5 and 24.5 KB (earlier 12,722 bytes measured with 2-byte chars, no escaping, 4 colours); + 1,000 + 500 rounded up gives `inputTokens` **25,000** (cap 32,000). Capacity per suggest call: about 25,000 in / 4,096 out, replacing the 15,000 figure. Real prompts are far smaller; only the reservation is pessimistic.

### Checks
- format:check: exit 0 (461 files); typecheck: exit 0
- test: Test Files 188 passed | 25 skipped; Tests 2717 passed | 445 skipped (DB tests skipped, no TEST_DATABASE_URL)
- build: exit 0, built in 382ms

### Follow-ups
- Run the DB tests (`aiConfig.db.test.ts`, `migrator.db.test.ts`) with TEST_DATABASE_URL before merge; they could not run here.
- Applying the migration on the real DB is Ming's step; it overwrites price_suggest only if it is still 1.

## Attempt 3 (REWORK: review Attempt 2, security S4)

### Files touched
- `server/migrator.db.test.ts` — the "leaves credit_ops unforced" test also copies `20261213170000_ai_config_suggest_price.sql` back after `beforeCredit` removes it.
- `server/ai/creditsRoute.db.test.ts` — expects `suggest: 3` (the migration's result).
- `server/isolation.db.test.ts` — the AI test's own `ai` object sets `suggestProvider: "gemini"` (A10), so its Gemini-format fake fetch is called once.
- `server/ai/spendPrices.test.ts` — S4: worst case is now a true maximum: 60 four-byte characters for name and material, occasion `di_choi`, weather all false, all colours/seasons, all ids avoided.
- `server/ai/spendPrices.js` — the re-derived need is above 25,000, so `KIND_CEILINGS.suggest.inputTokens` 25,000 -> 26,000 (cap 32,000).

### A6 capacity (re-derived)
- Capacity per suggest call: about 26,000 in / 4,096 out (replaces the 25,000 figure in Attempt 2).

### Notes
- The server style check now ignores legacy free-text colours (allow-list of `COLOR_IDS`), while the client still counts them as non-neutral (F-712.1 A8). The two differ for legacy items only.

### Checks
- DB tests (throwaway Postgres 16 cluster, TEST_DATABASE_URL as in ci.yml, all `*.db.test.ts`): Test Files 25 passed (25); Tests 442 passed (442). Cluster stopped and its dir deleted.
- format:check, typecheck: exit 0
- test: Test Files 188 passed | 25 skipped; Tests 2717 passed | 445 skipped (DB tests skipped without TEST_DATABASE_URL)
- build: exit 0, built in 389ms
