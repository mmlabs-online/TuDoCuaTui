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


## Attempt 2 — 2026-12-13
Verdict: REWORK

### Checks (run by reviewer)
- `pnpm format:check` — exit 0, "All matched files use the correct format." (461 files)
- `pnpm typecheck` — exit 0
- `pnpm test` (no DB) — first run exit 1: 1 failed `src/features/outfits/TryOnPanel.test.tsx:325` (slow-note timing; file not in this diff, passed 3/3 alone); second full run exit 0, Test Files 188 passed | 25 skipped; Tests 2717 passed | 445 skipped (3162). Matches impl-log.
- `pnpm build` — exit 0, built in 376ms
- **DB tests** (new; never run before): throwaway Postgres 16.15 cluster, `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres` (CI format), cluster stopped afterwards.
  - `server/ai/aiConfig.db.test.ts` — all 7 passed, including the new "migration 20261213170000 sets price_suggest 3 only where it is still 1" (the migration runs under forced RLS as the owner role; 1 → 3, 7 stays 7).
  - All 25 `*.db.test.ts` files: exit 1, **Test Files 3 failed | 22 passed; Tests 3 failed | 439 passed (442)**. CI runs these with a DB (`.github/workflows/ci.yml:37-39`), so CI would fail.

### Attempt 1 issues and B1
- Issue 1 (AC3 price) — code fixed per Ming's option (a): `db/migrations/20261213170000_ai_config_suggest_price.sql:6-8` (transaction-local `ai-config-admin`, `where price_suggest = 1`, no edit of the applied migration); verified against Postgres by `aiConfig.db.test.ts:63-75`. But it breaks two existing DB tests (Issues A, B) and has no Ming apply item (Issue D).
- Issue 2 (docs) — fixed: `docs/feature-list.md:287`, `:498` name `ai_config` as the store, 3 via the migration, `CREDIT_PRICES` as default.
- B1 — fixed: prompt colours/seasons allow-listed and deduped (`server/ai/outfitSuggest.js:159-170`; test `spendPrices.test.ts:199`); true worst-case ceiling test (4-byte name/material at the limit plus escaped quotes, all 16 colours, 4 seasons, all in avoid, occasion) asserts equality with the constant (`spendPrices.test.ts:172-196`), constant 25,000 (`spendPrices.js:26`), <= 32,000; runtime guard before `runPaidCall` (`suggestOutfits.js:120-125`) with test `suggestOutfits.test.ts:284` (503, no fetch, no credit or spend reserve). I checked the worst case: `promptText` strips control characters (`outfitSuggest.js:131-139`), so no 6-byte `\uXXXX` escapes; `"`/`\` escape to 2 bytes < 4-byte chars; the guard covers anything the test misses.
- Nit M-73 collision — fixed (M-74).

### Acceptance criteria
- AC1, AC2, AC4, AC5, AC6 — unchanged since Attempt 1; evidence there still holds (unit suite green).
- [ ] AC3 — price code delivered (above), but see Issues A/B: the DB suite is red.
- [ ] AC7 checks green — not met: 3 DB test failures.

### Issues
#### Issue A — 🔴 blocker — `migrator.db.test.ts` "a later file that leaves credit_ops unforced" fails
- **Where**: `server/migrator.db.test.ts:750-775` (failing assertion `:772`).
- **Expected**: `MigrationError` matching `/row level security not forced on credit_ops/`.
- **Actual**: `"applied migration 20261213170000 is missing locally"`. `beforeCredit` now unlinks `AI_CONFIG_SUGGEST` (`:654`), and this test copies back every file through `AI_CONFIG` (`:756-769`) but not the new one, so the run fails earlier for the wrong reason.
- **Fix**: after `:769` add `await cp(path.join(realDir, AI_CONFIG_SUGGEST), path.join(dir, AI_CONFIG_SUGGEST));`. Re-run `migrator.db.test.ts` with a DB.

#### Issue B — 🔴 blocker — `creditsRoute.db.test.ts` expects the old DB price
- **Where**: `server/ai/creditsRoute.db.test.ts:150`.
- **Expected** by the test: `costs` `{ photo_fill: 1, suggest: 1, outfit_render: 13 }`. **Actual**: `suggest: 3` — the migration (correctly) changed the seeded row.
- **Fix**: change `suggest: 1` to `suggest: 3` at `:150` (and any later assertion in that test that assumes the seeded suggest price). This file is outside the plan; list it under out-of-plan files as a direct consequence of the migration.

#### Issue C — 🔴 blocker — `isolation.db.test.ts` suggest test now calls two providers
- **Where**: `server/isolation.db.test.ts:500` (`expect(fetched).toHaveLength(1)` gets 2); app built at `:410-421` without `suggestProvider`.
- **Cause**: from Attempt 1 (default provider `claude`, `server/app.js:108`). The fake fetch answers in Gemini format, so the Claude call fails validation and falls back to Gemini (2 fetches; `suggestBodies[0]` is the Claude body). A10 made the harness default to gemini in `server/test/fake-ai.ts`, but this file builds its own `ai`.
- **Fix**: add `suggestProvider: "gemini"` to the `ai` object at `server/isolation.db.test.ts:413-419`, matching A10. Out-of-plan, justify in impl-log.
- Then run **all** `*.db.test.ts` with `TEST_DATABASE_URL` (Postgres 16 is at `/usr/lib/postgresql/16/bin`) and record the summary in impl-log.

#### Issue D — 🟡 should-fix — plan and Ming list not amended for the migration
- **Where**: `work/tickets/F-712.2/plan.md:67-68` still says "Data model / migration: None"; the file table and AC table do not name `db/migrations/20261213170000_ai_config_suggest_price.sql`, `aiConfig.db.test.ts`, `migrator.db.test.ts`, `db/migrations/README.md`. `work/ming-todo.md` has no apply item (compare M-72/M-73 at `:392-393`).
- **Expected**: Ming's approval (ticket.md "Notes", 2026-12-13, option (a)) reflected in plan.md (migration section, file rows, AC3 verification row `aiConfig.db.test.ts › migration 20261213170000 …`), and a Ming item: "After F-712.2 merges: apply migration `20261213170000_ai_config_suggest_price` with the usual `migrate` step before deploying; until then suggestions charge 1 credit." Add "balance drops by 3 needs the migration applied" to Ming verification.
- **Fix**: add both (plan.md amendment and next free M-xx item; check main for collisions).

### Scope
- Attempt 2 changed only: migration + README line, `aiConfig.db.test.ts`, `migrator.db.test.ts`, `outfitSuggest.js`, `suggestOutfits.js` (+test), `spendPrices.js` (+test), `spend.test.ts`, `docs/feature-list.md`, `ming-todo.md` (M-69 S2 wording, orchestrator), work files. All trace to Issue 1/2, B1 or S2. Nothing else changed.
- `server/ai/spend.test.ts:132-136` (out-of-plan) — **accepted**. The invariant protects pricing/reservation from living outside `spend.js`; `suggestOutfits.js` only reads `KIND_CEILINGS.suggest.inputTokens` for a refuse-early guard and never prices or reserves; the exact-list assertion still fails on any third importer, and the comment says why. The alternative (re-export through `spend.js`) is no stronger.
- Migration `db/migrations/**` is High and not in plan.md (Issue D); Ming's approval is recorded in ticket.md, so I treat it as approved, pending the plan text.

### Rules (CLAUDE.md)
No violations in the new code. R2 (Postgres equivalent): new file, applied migration untouched, RLS respected via the writer's maintenance setting; R8: guard and allow-list have tests; R8 also requires green checks — not met (Issues A–C).

### Blockers from review agents
- security-review.md B1 — resolved (see above). Security re-review of Attempt 2 not yet in security-review.md (orchestrator).

### Nits (do not block)
- The style check now uses the allow-listed colours (`suggestOutfits.js:163`, `colorsById`), so legacy free-text colours no longer count as accents server-side, while the client still counts unknown labels as non-neutral (F-712.1 A8). Consistent with "what the model saw"; mention it in impl-log deviations.
- `TryOnPanel.test.tsx:325` is timing-flaky under full-suite load (not this ticket); worth a follow-up.
- Guard runs after `ai.limiter.check` (`suggestOutfits.js:111`), so a refused oversized prompt still uses a rate-limit slot; harmless.

### Follow-ups (out of scope)
- Validate stored `colors` against `COLOR_IDS` on write/restore (security follow-up, unchanged).
- A1, A12 as before.

### Blockers from review agents (attempt 2)
- None (security-review.md Attempt 2: PASS). 🟡 S4 (worst-case test ~490 B short) and S5 (version 20261213170000 also planned for F-1201.4) are non-blocking.


## Attempt 3 — 2026-12-13
Verdict: PASS

### Checks (run by reviewer)
- `pnpm format:check` — exit 0, "All matched files use the correct format." (461 files)
- `pnpm typecheck` — exit 0
- `pnpm test` (no DB) — exit 0, Test Files 188 passed | 25 skipped (213); Tests 2717 passed | 445 skipped (3162). Matches impl-log.
- `pnpm build` — exit 0, built in 395ms
- **DB tests**: throwaway Postgres 16 cluster in a fresh `/var/tmp` dir, `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres` (as `.github/workflows/ci.yml:39`), all 25 `*.db.test.ts` files: exit 0, **Test Files 25 passed (25); Tests 442 passed (442)**. Matches impl-log.
- **Full suite with DB (what CI runs)**: 3 runs. Run 3 exit 0, Test Files 213 passed; Tests 3162 passed. Runs 1 and 2 each had one timing failure in a file this diff does not touch: `src/features/outfits/OutfitsModal.test.tsx:1174` (passed 3/3 alone), and `server/ai/renderRoute.db.test.ts:413` "redraw replay" got `ai_busy` (passed 5/5 alone). Cause of the second one: `renderRoute.js:289` releases the render slot in `finally`, after the response has gone out, so a quick back-to-back replay under load can find the slot still taken. `renderRoute.js` is not in this diff, and `paidCall.js` still commits, sends and then returns in the same order as on main. Pre-existing, so it goes to Follow-ups.
- Cluster stopped and its dir deleted.

### Attempt 2 issues
- Issue A (migrator copy-back) — resolved: `server/migrator.db.test.ts:770` copies `AI_CONFIG_SUGGEST` back after `beforeCredit` removes it (`:654`). The test now passes for the intended reason, `credit_ops` not forced.
- Issue B (credits DB price) — resolved: `server/ai/creditsRoute.db.test.ts:150` expects `suggest: 3`.
- Issue C (isolation provider) — resolved: `server/isolation.db.test.ts:415` sets `suggestProvider: "gemini"` (A10).
- Issue D (plan amendment + Ming item) — resolved: `plan.md:169-179` "Amendment 1" names the migration, the DB tests, the README line, the AC3 verification row and the Ming step, and says which parts of the plan it supersedes. `work/ming-todo.md:371` M-75 says to apply `20261213170000_ai_config_suggest_price` before deploy, and that suggestions charge 1 credit until then. I found no M-75 collision.
- Security S4 — handled: `server/ai/spendPrices.test.ts:174` now uses 60 four-byte characters per name/material, `:187` uses occasion `di_choi`, and weather is all false. The test asserts the constant equals the re-derived need (`:196`, <= 32,000), and `server/ai/spendPrices.js:26` is now 26,000. The runtime guard reads the constant (`suggestOutfits.js:122`), so it follows the new value.
- Security S5 — paperwork recorded in `plan.md:179`. See Follow-ups.

### Acceptance criteria
- AC1, AC2, AC4, AC5, AC6 — unchanged; the Attempt 1 evidence still holds and the suite is green.
- [x] AC3 — `aiConfig.db.test.ts` migration test is green against Postgres, `creditsRoute.db.test.ts:150` reports `suggest: 3`, and the unit tests charge 3 once per tap. "Balance drops by 3" in production depends on M-75 (Ming verification after merge).
- [x] AC7 — all checks green, DB suite included.

### Ming verification after merge
- Apply migration `20261213170000_ai_config_suggest_price` (M-75) before deploying, then check that one suggestion lowers the balance by 3 and `GET /api/ai/credits` shows `costs.suggest: 3`.
- M-69 preconditions before the Claude key is stored.

### Scope
- Commit 4f84169 changes exactly 6 files: the 3 DB tests (Issues A–C), `spendPrices.js` and its test (S4), and `impl-log.md`. Commit 4fb688c changes only the ticket state. Each out-of-plan DB test edit is justified in impl-log "Attempt 3 / Files touched". Nothing else changed.

### Rules (CLAUDE.md)
No violations. R7: every change traces to a listed issue. R8: checks green, and the ceiling test pins the constant.

### Blockers from review agents
- None (security-review.md Attempt 2: PASS; S4 handled above; S5 non-blocking).

### Nits (do not block)
- `plan.md:177` (Amendment 1) still says the ceiling is **25,000**. Code and impl-log Attempt 3 say 26,000. Change it to 26,000 so the plan matches the code.
- `work/ming-todo.md` M-74 A6 ("~190–205 Claude suggestions/month") was worked out from the old ceiling. Refresh it from the 26,000-in / 4,096-out figure if Ming relies on it.

### Follow-ups (out of scope)
- S5: note in `work/tickets/F-1201.1/plan.md:296` that version `20261213170000` is taken, so F-1201.4 uses a later one. Also add a duplicate-version check in `server/migrator.js` `readMigrationFiles`.
- Fix the `renderRoute.db.test.ts:413` replay race: release the render slot before sending, or have the test wait for the slot. Also look at the `OutfitsModal.test.tsx:1174` and `TryOnPanel.test.tsx:325` timing flakes.
- Validate stored `colors` against `COLOR_IDS` on write and restore. A1 and A12 as before.
