Verdict: PASS

## Attempt 1 — 2026-12-11

### Checks (run by reviewer)
- `pnpm format:check` — exit 0, all matched files use the correct format.
- `pnpm typecheck` — exit 0.
- `pnpm test` (with `TEST_DATABASE_URL=postgres://postgres@localhost:5433/postgres`, local Postgres 16) — Test Files 1 failed | 183 passed (184); Tests 1 failed | 2632 passed (2633); 0 skipped. The single failure is `server/migrate.cli.test.ts › with Postgres › exit 1 on wrong password` (`expected +0 to be 1`): the local Postgres uses trust auth, so a wrong password is accepted. Environment only: `server/migrate.js`, `server/migrator.js` and `server/migrate.cli.test.ts` are not in the diff. CI (password auth) is expected to pass it.
- Changed DB tests run explicitly: `vitest run server/ai/appKeys.db.test.ts server/ai/spend.db.test.ts server/ai/creditAdmin.db.test.ts` — 3 files, 33 tests passed (impl-log noted these were skipped during IMPLEMENT; they now ran).
- `pnpm build` — exit 0, built.
- impl-log claims (format, typecheck, build green; unit tests green) match. Its test counts differ only because DB tests were skipped there.

### Acceptance criteria
- [x] AC1 No request to `gemini-2.5-flash` / `gemini-2.5-pro`; catalog offers only current models — evidence: `src/shared/ai/catalog.test.ts › gemini has exactly the current models, 3.5 Flash-Lite default`; `server/ai/parity.test.ts › constants are equal`; `server/ai/gemini.test.ts › retired or unknown ids are refused before any fetch` (fetch not called); `server/ai/appKeys.db.test.ts › test(gemini) checks the shared default model` (ran, passed; fixes the literal at `server/ai/appKeys.js:201`); tagPhoto/suggestOutfits URL constants now `gemini-3.5-flash-lite:generateContent`. Grep of non-test `server`/`src` for `gemini-2.5-(flash|pro)` (excluding `-lite`) matches only the alias maps at `server/ai/catalog.js:30-31` and `src/shared/ai/catalog.ts:30-31`.
- [x] AC2 Gemini 3 bodies carry no `temperature` and use `thinkingLevel` — evidence: `gemini.test.ts › tag: request body shape (Gemini 3)` (exact `generationConfig` equality), `› suggest: request body shape (Gemini 3)…`, `› per-model params: every Gemini 3 body has no sampling params`, `› tag on gemini-2.5-flash-lite keeps temperature 0 and thinkingBudget 0`; `server/ai/gemini.js:139-140`.
- [x] AC3 Every catalog model priced, `PRICE_VERSION` bumped, unpriced still refused — evidence: `spendPrices.test.ts › every AI_MODELS id … has a price entry`, `› every gemini price row is a catalog id (no stale rows)`, `› retired ids are unpriced`, `› PRICE_VERSION is the T-033 price read` (`2026-12-08`), `› gemini-3.8-flash is priced at the 2027 rate`, rewritten `› KIND_CEILINGS output covers MAX_OUTPUT_TOKENS + largest thinking allowance` (imports `GEMINI_PARAMS`, no regex); `spend.test.ts › reserve on a retired model id -> unpriced, pool untouched`. Ceiling 4096 (`server/ai/spendPrices.js:26-27`) per Q1 default.
- [x] AC4 Stored retired ids keep working — evidence: `catalog.test.ts › currentModelId maps retired ids` (incl. `__proto__`, `toString`, `constructor`, `""`, cross-provider); `routes.test.ts › retired gemini ids › GET … modelSupported:true` and `› PUT: a retired id is saved as its replacement` (`gemini-unknown` still 400 `invalid_model`); `tagPhoto.test.ts` / `suggestOutfits.test.ts › stored retired ai_settings.model does not change the shared call`; `spend.db.test.ts › an old-model, old-price-version reserved row settles and still counts` (ran, passed).
- [x] AC5 Real call — PENDING by the approved default Q6 (no Gemini key, no network in this session). impl-log "Real call (AC5): PENDING" records it and its scope (A3 schema/`finishReason`, tag variance without temperature, thinking tokens vs 4096 ceiling). Moved to Ming verification below; the release waits for it.
- [x] AC6 All checks pass — format, typecheck, build green; test green except the environment-only trust-auth case above.

### Ming verification after merge (carry into the PR)
- Before release (AC5 / Q6): one real photo fill and one real suggest on `gemini-3.5-flash-lite` with a test key; both return schema-valid JSON; check `usageMetadata` (`thoughtsTokenCount + candidatesTokenCount` within 4096) and tag output stability without `temperature: 0`.
- Re-read the live Gemini docs (not possible in this session, Q1–Q3): whether Gemini 3 `maxOutputTokens` includes thinking (if yes, `maxThinkingTokens: 0` and ceiling 2176), accepted `thinkingLevel` values (3.8 Flash uses `"low"` as the fallback), current prices, any shutdown date for `gemini-2.5-flash-lite`.
- On production after deploy: admin "test shared key" (Gemini) answers OK; one AI photo fill and one suggestion succeed; the spend view shows model `gemini-3.5-flash-lite`, price version `2026-12-08`.

### Issues
None.

### Scope
All 20 changed code/doc files are in the plan's file list; work files are ticket artifacts. No out-of-plan files. High paths changed (`server/**`) are all named in the plan, which Ming approved 2026-12-11. No `db/migrations/**` change. The `storedModel` stub option in tagPhoto/suggestOutfits tests and `hasOwnProperty.call` in the TS copy (lib target lacks `Object.hasOwn`) are disclosed in impl-log and within the planned files.

### Rules (CLAUDE.md)
No violations found. R1/R2/R4/R5/R6/R9 not touched. R3: no key or secret in the diff. R7: Claude check-model literal left alone and listed as a follow-up. R8: every changed pure function (`currentModelId`, `GEMINI_PARAMS` use, prices/ceilings, routes normalisation) has unit tests.

### Blockers from review agents
None. `security-review.md` attempt 1 has no 🔴; its two 🟡 (thinking allowance unverified against live docs; prices not re-read at implementation time) are release preconditions for Ming, carried into the PR's *Needs Ming's decision*.

### Nits (do not block)
- `server/ai/spend.db.test.ts` (new case, end of file): "still counts" re-implements the spent query in the test instead of asserting through `meter().status()`, which uses `SPENT_SQL`. The predicate is identical today, so it is correct, but asserting via the meter would catch a future `SPENT_SQL` change.
- `RETIRED_MODEL_ALIASES` inner objects are typed `Readonly` but not `Object.freeze`d at runtime (same as `AI_MODELS`, so consistent).

### Follow-ups (out of scope)
- Claude key check model is hard-coded in `server/ai/appKeys.js` (around L194); derive it from the catalog like the Gemini one.
- If the live docs show `gemini-2.5-flash-lite` has a shutdown date, open a ticket to retire it with an alias (Q3).
