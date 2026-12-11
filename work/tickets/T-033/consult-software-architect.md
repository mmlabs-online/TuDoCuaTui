# Consult — software-architect (T-033, 2026-12-11)

## Findings
1. **Paid calls use one model only.** Since F-706.4 every paid call uses `SHARED_TEXT.model` (`server/ai/shared.js`) = `defaultModelOf("gemini")` (`paidCall.js:97,134,158`, `creditsRoute.js:24`). Stored `ai_settings.model` never picks the call model; it only feeds `modelSupported` (`routes.js:28`) and PUT validation (`isAllowedModel`). Nothing in `src/` reads `modelSupported` outside its type and tests. Changing the catalog default (both copies) moves all live traffic.
2. **Live bug in the shared-key check.** `server/ai/appKeys.js:200` hard-codes `model: "gemini-2.5-flash"` (`GET v1beta/models/gemini-2.5-flash`). After the shutdown this GET may 404 → `model_unavailable`, so the owner's "test shared key" fails with a valid key. `generateContent` still works only through Google's reroute; whether the model-info GET is rerouted is undocumented.
3. **Thinking config is per model and fails open.** `gemini.js:109`: a model with no `GEMINI_THINKING` entry gets no `thinkingConfig` → Gemini 3 default thinking level (not "minimal", costs more). Only a test keeps the map in step with the catalog (`gemini.test.ts:229`); that test already accepts `{thinkingLevel: string}`.
4. **Temperature is not per model.** `tagPhotoWithGemini` always sends `temperature: 0` (`gemini.js:166`); `suggestWithGemini` sends none. Body test `gemini.test.ts:285-291` expects `temperature: 0`.
5. **Price ceiling depends on `thinkingBudget`.** `spendPrices.test.ts:90-114` regexes `thinkingBudget:\s*(\d+)` out of `gemini.js` and adds the max to `MAX_OUTPUT_TOKENS`; `KIND_CEILINGS.outputTokens = 2176` = 2048 + 128 (2.5-pro budget). With only `thinkingLevel` entries, `Math.max()` = `-Infinity`: test passes but checks nothing. A level has no token number, so the D53 worst case loses its basis unless `maxOutputTokens` caps thinking tokens.
6. **Spend ledger is safe for history.** `SPENT_SQL` (`spend.js:45`) sums stored `estimate_micro_usd`; `settle()` never reprices. Existing `ai_spend_ops` rows (`gemini-2.5-flash`, `price_version '2026-11-22'`, incl. unsettled `reserved`) keep counting and settle after the price rows are removed. `price_version` is a DB check (`YYYY-MM-DD`) + test; old rows must not be rewritten.
7. **Storage shapes.** `ai_app_keys` has no model column. Suggestion cache key (`suggestCache.js`) excludes the model. `ai_settings.model` has only a format check, so retired ids are legal there.
8. **Pricing today is not too low.** 2.5-flash routes to 3.5-flash-lite at $0.30/$2.50 = current `gemini:gemini-2.5-flash` row; the $20 cap counts correctly today. Correctness/release rule, not an emergency.
9. **`IMAGE_TOKENS_MAX = 10_000`** (`spendPrices.js:15`) is based on Gemini 2.5 image billing (258 tokens/768px tile); Gemini 3 bills by `media_resolution` — probably fewer, unchecked.

## Recommendations
- **R-a Catalog (both copies, parity test stays; AC1, AC3).** Gemini list: `gemini-3.5-flash-lite` (default), `gemini-3.8-flash`, optionally `gemini-2.5-flash-lite` (keep only if no near shutdown date; fewer rows is simpler). Remove `gemini-2.5-flash`, `gemini-2.5-pro`. Update `src/shared/ai/catalog.test.ts`, the "confirmed … 2026-11-17" and price-recheck comments.
- **R-b One per-model parameter map (AC2).** Replace `GEMINI_THINKING` with e.g. `GEMINI_PARAMS = { "gemini-3.5-flash-lite": { thinkingConfig: { thinkingLevel: "minimal" } }, "gemini-3.8-flash": { thinkingConfig: { thinkingLevel: "low" /* or minimal */ } }, "gemini-2.5-flash-lite": { thinkingConfig: { thinkingBudget: 0 }, allowTemperature: true } }`. `geminiJsonCall` sends `temperature` only when allowed. **Fail closed:** no entry → non-billed error (e.g. `model_unavailable` before fetch). Body tests per model: Gemini 3 has no `temperature/topP/topK/candidateCount`, has `thinkingConfig.thinkingLevel`, no `thinkingBudget`. Confirm `"minimal"` per Gemini 3 model on the live page. Keep the `p.thought !== true` filter (`thoughtSignature` harmless).
- **R-c Shared-key check (AC1).** `appKeys.js:200`: use `SHARED_TEXT.model` / `defaultModelOf("gemini")`; test that the check URL contains the default model.
- **R-d Price table (AC3, D53).** Add `gemini:gemini-3.5-flash-lite` 300_000/2_500_000; `gemini:gemini-3.8-flash` 1_500_000/7_500_000 (2027 price now, pessimistic). Remove 2.5-flash/2.5-pro rows. `PRICE_VERSION = "2026-12-08"`. Keep unpriced-refused test; add retired-id case (`estimateMicroUsd("gemini","gemini-2.5-flash",…) === null`, `reserve` → `unpriced`). Keep "every catalog id priced"; optionally the reverse for Gemini.
- **R-e Output-ceiling test (AC3).** After checking live docs: (i) if Gemini 3 `maxOutputTokens` caps thought + answer, ceiling = `MAX_OUTPUT_TOKENS` (+128 only while a `thinkingBudget` model remains); (ii) else an explicit pessimistic `THINKING_ALLOWANCE` per level and raise `KIND_CEILINGS`. The test must fail when it parses no thinking value. Record `thoughtsTokenCount + candidatesTokenCount` from the real AC5 call in impl-log. Recheck `IMAGE_TOKENS_MAX` (stay pessimistic).
- **R-f Stored retired ids (AC4).** Prefer a code-level alias, no DB migration: `RETIRED_MODEL_ALIASES = { gemini: { "gemini-2.5-flash": "gemini-3.5-flash-lite", "gemini-2.5-pro": "gemini-3.8-flash" } }` in the shared catalog (parity-tested); apply in `toView` (GET shows current id, `modelSupported: true`) and in PUT normalisation (old client's retired id saved as replacement, not `invalid_model`). Reversible, outside `db/migrations/**`. Alternative migration not worth it. AC4 tests: retired-id user can photo-fill and suggest via `SHARED_TEXT.model`; GET 200 with alias; old-model/old-version ledger row settles and counts in `SPENT_SQL`. Do not rewrite `ai_spend_ops`.
- **R-g Suggestion cache:** no change; do not bump `SUGGEST_CACHE_VERSION`.
- **R-h Mechanical test updates.** ~15 test files use `"gemini-2.5-flash"` (spend*, paidCall, tagPhoto, suggestOutfits, routes, creditsRoute, creditAdmin.db, byokPurge.db, rls.db). Where it means "the shared model", use `SHARED_TEXT.model`/`defaultModelOf("gemini")`; literal SQL fixtures (rls.db, byokPurge.db) may keep the old id. Update `server/README.md:154`.

## Risks
- Gemini 3 default thinking cost if any path omits `thinkingConfig` (R-b fail-closed removes it).
- The ceiling assumption (R-e) is the one D53 hole.
- Dropping `temperature: 0` makes photo fill vary; consider several real tagging runs.
- 3.8-flash price rises 2027-01-01; 2027 row over-counts ~2x in December only if it becomes the shared model (it isn't).
- `gemini-2.5-flash-lite` may be next to shut down.
- High tier (`server/**`); R-f avoids `db/migrations/**`.
- Release depends on this; the appKeys bug could block Ming's "shared key works" confirmation (F-706.8 precondition) — fix here.

## Open questions
1. Does Gemini 3 `maxOutputTokens` include thinking tokens; does `"minimal"` still spend some? (decides R-e)
2. Does `gemini-3.8-flash` support `"minimal"` or only `"low"/"high"`? Which level for tagging and suggest?
3. Keep `gemini-2.5-flash-lite`? (depends on its deprecation date)
4. Offer `gemini-3.8-flash` at all, given model choice no longer changes calls?
5. Gemini 3 image tokens per photo (`media_resolution` default)?
6. Is the code alias (R-f) acceptable instead of migrating `ai_settings.model`?
