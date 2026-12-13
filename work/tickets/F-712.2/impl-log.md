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
