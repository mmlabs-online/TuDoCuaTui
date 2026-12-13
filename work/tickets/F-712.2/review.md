## Attempt 1 — 2026-12-13
Verdict: REWORK

### Checks (run by reviewer)
- `pnpm format:check` — exit 0, "All matched files use the correct format." (461 files)
- `pnpm typecheck` — exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`)
- `pnpm test` — exit 0, Test Files 188 passed | 25 skipped (213); Tests 2715 passed | 444 skipped (3159). Matches impl-log.
- `pnpm build` — exit 0, built in 366ms

### Acceptance criteria
- [x] AC1 provider selection / default / invalid fails startup — evidence: `server/ai/config.js:26-32` (`loadSuggestProvider`), `server/ai/config.js:140-141` (validated before the AI-off return, `AI_KEK` still deleted in `finally`); tests `config.test.ts:90`, `index.cli.test.ts:211` (exit 2, value never printed, also with `AI_KEK` unset), `suggestOutfits.test.ts:890` (claude-sonnet-5-5, max_tokens 2048, x-api-key only), `:909` (gemini-3.8-flash, thinkingLevel low), `:918` (default claude), `shared.test.ts` (chain order, frozen). All green.
- [x] AC2 fallback matrix — evidence: `server/ai/paidCall.js:27-30` (`FALLBACK_CODES`), `:128-136` (missing/unreadable keys skipped, all missing stops with the primary's code), `:365-371` (one continue only for FALLBACK_CODES with a next target); tests `paidCall.test.ts:618` (matrix), `:683`, `:707`, `:720`, `:731`, `:745`, `:754`, `:811`; `suggestOutfits.test.ts:924`, `:948`, `:978`, `:986`. Green.
- [ ] AC3 "A suggestion costs 3 credits" — FAILED in the deployed system, see Issue 1. The once-per-tap charge and refund-on-both-fail parts are met (`paidCall.test.ts:643`, `:666`; `suggestOutfits.test.ts:924` balance 997, `:961` balance unchanged + replay), but only under the test fixture prices.
- [x] AC4 one spend reservation per provider call, priced by its model — evidence: `server/ai/paidCall.js:335` (reserve per attempt with `t.provider`/`t.model`), `:366-369` (failed attempt settled with its own outcome before the fallback); tests `paidCall.test.ts:643`, `:832`, `shared.test.ts` ("every target … is priced"), `spendPrices.test.ts` exact-formula test. Green.
- [x] AC5 30 accepted, 31 → 400 — evidence: `server/ai/outfitSuggest.js:9`, `src/features/outfits/suggest.ts:237`; tests `suggestOutfits.test.ts:430`, `:1015`, `outfitSuggest.test.ts`, `parity.test.ts` (cap parity), `suggest.test.ts`. Green.
- [x] AC6 logs carry `provider`/`fallback` (+ approved `primaryCode`, A4), no key/names/reasons/result — evidence: `server/ai/suggestOutfits.js:43-51,131-133`; test `suggestOutfits.test.ts:1024` (exact key set per path, serialized logs free of key/name/reason). Green.
- [x] AC7 checks green — see above.

### Issues
#### Issue 1 — 🔴 blocker — AC3 not delivered: the live suggestion price stays 1 credit (needs a Ming decision)
- **Where**: `server/ai/creditMath.js:8` (the only price change); runtime price source `server/ai/paidCall.js:122-124` (`creditPrice(kind, cfg.prices)` from `ai.aiConfig.get()`), which reads `ai_config.price_suggest` (`server/ai/aiConfig.js:11`); that column is `default 1` and the row was inserted with it (`db/migrations/20261213160000_ai_config.sql:15,22`). `server/ai/aiConfigRules.js:3` states `DEFAULT_AI_CONFIG` (the only reader of `CREDIT_PRICES.suggest`, `:17`) is "for tests and documentation only, never a runtime fallback".
- **Expected**: after deploy, a new suggestion (incl. shuffle) charges 3 credits and `GET /api/ai/credits` reports `costs.suggest: 3` (AC3, D62(5), ticket test plan "credit balance drops by 3"). Ming approved A13 as "F-1201.1 default price 3" (M-73) on the plan's premise that F-1201.1 was not merged (`plan.md:4`), i.e. that the constant was the charged price.
- **Actual**: F-1201.1 is merged, so the constant no longer reaches production. Every existing and fresh database keeps `price_suggest = 1`; users are charged 1 credit and the client shows 1. The tests pass only because `server/test/aiConfig.js:14` and `server/test/fake-ai.ts` serve `DEFAULT_AI_CONFIG`. The impl-log follow-up "check the value in the admin screen" is not actionable: there is no price-editing API or screen yet (F-1201.4 and F-1201.2 are BACKLOG in `work/backlog.md:164,166`), so today the only way to change it is SQL.
- **Fix instruction**: do not change code until Ming picks one (the orchestrator should ask Ming; this is a plan change, not a blind rework):
  - (a) Amend the plan (High path `db/migrations/**`, needs Ming's approval): add a new migration, e.g. `db/migrations/<timestamp>_suggest_price_3.sql`, with `update ai_config set price_suggest = 3 where price_suggest = 1;` (never edit `20261213160000_ai_config.sql`; check the migrate role is allowed past `force row level security`, the update policy requires `tudo.maintenance = 'ai-config-admin'`), plus a migration/DB test that the row ends at 3, and a Ming-todo "apply migration" item. Optionally also `alter table ai_config alter column price_suggest set default 3;`.
  - (b) Ming keeps the price an operational setting: reword AC3 in `ticket.md`/`plan.md` to "default constant 3; the live price is set by Ming", move "balance drops by 3" under *Ming verification after merge*, and add a `work/ming-todo.md` item with the exact SQL (or "after F-1201.4, set suggestion price 3 in admin"). Then fix Issue 2 so the docs do not claim a price the server does not charge.

#### Issue 2 — 🟡 should-fix — docs state a price and a mechanism that are no longer true
- **Where**: `docs/feature-list.md:287` and `docs/feature-list.md:498`.
- **Expected**: the docs describe the actual source of the price after F-1201.1: `ai_config` (admin-editable once F-1201.4 lands), default 3 per D62(5) only if Issue 1 option (a) is taken.
- **Actual**: `:498` still says "**Not built**: code constant `CREDIT_PRICES` … suggestion 3", which is false since F-1201.1 merged; `:287` says 3 while the live charge is 1 (Issue 1).
- **Fix instruction**: after Ming's choice on Issue 1, update `:498` to name `ai_config` (F-1201.1) as the store with `CREDIT_PRICES` as the documented default, and make `:287` match what the server charges (or note "set by Ming via M-xx").

### Rules (CLAUDE.md)
No violations found. R3: `.env.example:1` lists only the variable name, the Claude key goes only in `x-api-key` (`suggestOutfits.test.ts:659,890`). R7: the three extra test files are direct consequences of planned constant changes and are justified in impl-log (`outfitSuggest.test.ts` cap 30, `spend.test.ts` cheapest-kind assertion after the lower ceiling, `creditsRoute.test.ts` default costs). R8: new pure logic (`loadSuggestProvider`, `kindTargets`, chain) has unit tests. R2/R4 (Supabase wording) do not apply to this server-only diff. Every changed High path (`server/**`) is named in the plan.

### Blockers from review agents
None (filled in by the orchestrator from `security-review.md`).

### Deviations reviewed
- **Suggest input ceiling 15,000 instead of ~28,000** — accepted. I re-ran the measurement with the test's inputs (30 candidates, name/material capped at 60, all in avoid, occasion set): 12,722 bytes, same as impl-log; +1,000 margin +500 Claude overhead = 14,222 → 15,000 follows the plan's method (Approach §6, "rounded up to the next 1,000"). The plan's ~28,000 was an estimate. Caveat in Follow-ups.
- **parity.test.ts reads `suggest.ts` as text** — accepted. Importing would drag the browser data layer into `tsconfig.server.json`; the regex fails loudly (NaN ≠ 30) if the declaration changes shape.
- **Three extra test files** — accepted (see Rules/R7).
- **F-1201.1 merged / price from `ai_config`** — not accepted as done: Issue 1.

### Nits (do not block)
- `work/ming-todo.md:370` and `:393` both use **M-73** (the F-712.2 approval entry and the F-1201.1 migration item from main). Renumber the F-712.2 entry (and `ticket.md` Handoff reference) to the next free ID.
- `paidCall.js` catch block still does not settle a live `spendId` when `s.call` throws (pre-existing; the reservation TTL covers it).
- `spend.test.ts` "cheapestEstimate" now asserts `Math.min(photo, suggest)` instead of a fixed relation; fine, but it no longer pins which kind is cheaper.

### Follow-ups (out of scope)
- Suggest spend ceiling vs. free-text colours: `parseItemInput` accepts up to 50 colours of 50 chars each with no allow-list (`server/validate.js:159`, `stringArray(..., null)`). With that true maximum the 30-candidate prompt measures 165,272 bytes, far above 15,000 (it was also above the old 32,000, so the gap is pre-existing, but the new ceiling halves the headroom). Option: restrict `colors` to the colour id list, or cap the prompt's per-item colours, so the D53 pessimistic estimate is a real bound.
- A6 capacity numbers in the plan are now too pessimistic (input ~15k, not ~28k); refresh the figure in M-69 / ming-todo if Ming relies on it.
- A1 (credits route per-kind suggest gating) and A12 (Claude 400/529 → `provider_unavailable`) as already listed in impl-log.

### Blockers from review agents
- 🔴 security-review.md B1: suggest input ceiling 15,000 is not a worst case (free-text `colors`, duplicate `seasons`, 4-byte names/materials); bound prompt fields to `COLOR_IDS` / `SEASONS`, recompute the ceiling from a true worst case, add a runtime size guard before `runPaidCall`.

