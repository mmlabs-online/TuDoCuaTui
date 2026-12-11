# Implementation log: T-033

## Attempt 1 (2026-12-11)

### Live-doc facts (plan step 1): NOT re-checked
ai.google.dev was unreachable from this session (network blocked), so Q1-Q3 could not be verified. Used the ticket
facts (read 2026-12-08) and the plan's pessimistic defaults:
- Q1: thinking assumed to be billed on top of `maxOutputTokens`; `maxThinkingTokens: 2048` for both Gemini 3
  models, `KIND_CEILINGS.outputTokens` 4096 (photo fill estimate 15040, suggest about 19840 micro-USD).
- Q2: `thinkingLevel "minimal"` for gemini-3.5-flash-lite (ticket fact), `"low"` for gemini-3.8-flash ("minimal" not verifiable).
- Q3: `gemini-2.5-flash-lite` kept (listed and priced per ticket facts); no shutdown date could be checked.
- Prices are the ticket facts; `PRICE_VERSION = "2026-12-08"` (the ticket's read date, not an implementation-time read).

### Files touched
- `src/shared/ai/catalog.ts`, `server/ai/catalog.js`: new Gemini list (3.8 Flash, 3.5 Flash-Lite default, 2.5 Flash-Lite), `RETIRED_MODEL_ALIASES`, `currentModelId` (own-property lookup). Required because AC1, AC4.
- `server/ai/gemini.js`: `GEMINI_PARAMS` replaces `GEMINI_THINKING`; temperature only when allowed; unknown model fails closed (`model_unavailable`, no fetch); `MAX_OUTPUT_TOKENS` exported. Required because AC1, AC2, AC3.
- `server/ai/spendPrices.js`: new price rows, retired rows removed, `PRICE_VERSION` bumped, ceiling 4096. Required because AC3.
- `server/ai/appKeys.js`: Gemini key check uses `SHARED_TEXT.model` (was a literal retired id). Required because AC1.
- `server/ai/routes.js`: `toView` and PUT use `currentModelId`. Required because AC4.
- `server/README.md`: one sentence. Docs.
- Tests: `catalog.test.ts`, `parity.test.ts`, `gemini.test.ts`, `spendPrices.test.ts`, `spend.test.ts`, `spend.db.test.ts`, `appKeys.db.test.ts`, `routes.test.ts`, `tagPhoto.test.ts`, `suggestOutfits.test.ts`, `paidCall.test.ts`, `creditsRoute.test.ts`, `creditAdmin.db.test.ts`.

### Tests added
All tests listed in plan.md "Tests to write" (catalog, parity, gemini params/bodies/fail-closed, price rows/version/2027 rate/ceiling, spend unpriced retired id, routes alias GET/PUT, tagPhoto and suggest stored-retired-row, appKeys.db shared model check, spend.db old-row settle). `.db.test.ts` files are skipped here (no Postgres), so `appKeys.db`, `spend.db` and `creditAdmin.db` changes are typechecked but NOT executed.

### Check results
- `pnpm format:check`: All matched files use the correct format.
- `pnpm typecheck`: exit 0
- `pnpm test`: Test Files 166 passed | 18 skipped (184); Tests 2318 passed | 315 skipped (2633)
- `pnpm build`: built, exit 0
- `rg "gemini-2\.5-(flash|pro)\b" server src` (non-test, excluding `-lite`): only the alias maps in the two catalog files.

### Real call (AC5): PENDING
No Gemini key was available and the network is blocked, so no real call was made. Ming must run a one-off photo fill and suggest on `gemini-3.5-flash-lite` with a test key before release. It also covers assumption A3 (Gemini 3 accepts `responseSchema` and returns `finishReason: "STOP"`), the effect of dropping `temperature: 0` on tag output variance, and whether `thoughtsTokenCount + candidatesTokenCount` fits the 4096 ceiling.

### Out-of-plan files
None.

### Follow-ups (for Ming)
1. Re-read the live docs: Gemini 3 `maxOutputTokens` includes thinking? (if yes, set `maxThinkingTokens: 0` and ceiling 2176); `thinkingLevel` values accepted by `gemini-3.8-flash` and `gemini-3.5-flash-lite`; current prices; any shutdown date for `gemini-2.5-flash-lite`. Update `GEMINI_PARAMS`, `spendPrices.js`, and `PRICE_VERSION` if any differ.
2. Run the AC5 real call (above) before the release.
3. Run `.db.test.ts` where Postgres is available.
4. Claude check model is hard-coded at `appKeys.js` (left alone, R7).

### Scope self-check
Only plan files touched; no refactors. Small additions: `currentModelId` uses `Object.prototype.hasOwnProperty.call` in the TS copy because the TS lib target lacks `Object.hasOwn`. Test stubs gained a `storedModel` option in the tagPhoto and suggestOutfits tests.
