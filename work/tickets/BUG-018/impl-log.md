## Attempt 1 — 2026-12-14

### Regression tests run before the fix (D42)
`pnpm vitest run server/ai/outfitSuggest.test.ts src/features/outfits/suggest.test.ts server/ai/suggestCache.test.ts` on unfixed code: 9 failed, 136 passed.
- Server regression "BUG-018: an accessory repeated across outfits is kept only in the first kept outfit" FAILED (accessory in all 3 outfits).
- Rule-path regression "BUG-018: one accessory appears in at most one outfit (seeds 1-20, dry and rain)" FAILED, plus "a used accessory is not reused when the unused one breaks the style rules".
- Also failed before the fix: stripped-equals-earlier dedupe (server), prompt wording test, cache version 3 test, `toAiOutfits` accessory tests (2).
- Initially "repeated shoes and outer are untouched" failed only because my test used the wrong category label ("Áo khoác" instead of "Khoác"); fixed in the test, it passes on unfixed code as expected (behaviour-preservation test).

### Files touched
| File | Required because |
|---|---|
| `server/ai/outfitSuggest.js` | `validateSuggestions` strips an accessory already used by an earlier kept outfit before style check and dedupe key; new prompt variety line; JSDoc |
| `server/ai/outfitSuggest.test.ts` | 5 new BUG-018 validate tests; prompt test renamed and updated; existing "keeps valid outfits, ordered..." test changed (see below) |
| `server/ai/suggestCache.js` | `SUGGEST_CACHE_VERSION` 2 -> 3 |
| `server/ai/suggestCache.test.ts` | cache version test |
| `server/ai/spendPrices.js` | prompt grew; `KIND_CEILINGS.suggest.inputTokens` 26_000 -> 27_000 (spendPrices test reports needed 27000, cap 32000; A3) |
| `src/features/outfits/suggest.ts` | `pick` `reuse` flag (accessory never reused); `toAiOutfits` accessory dedupe (A1) |
| `src/features/outfits/suggest.test.ts` | 2 rule-path tests, 3 `toAiOutfits` tests |

### Tests added / changed
- outfitSuggest.test.ts > validateSuggestions: the 5 BUG-018 tests from the plan; buildSuggestPrompt variety test renamed/updated.
- Changed existing test "keeps valid outfits, ordered main, outer, shoes, accessory...": its 3rd outfit reused `accessory` from the 1st, which the fix now strips by design. It now uses `accessory2`, so its ordering intent is unchanged. (Plan said the existing tests stay unedited; this one conflicts with the new rule.)
- suggestCache.test.ts: "BUG-018: cache version is 3 and a v2 fingerprint no longer matches".
- suggest.test.ts: both rule-path tests; 3 `toAiOutfits` tests.

### Checks (actual output summary)
- typecheck: `tsc --noEmit && tsc -p tsconfig.server.json` clean.
- format:check: clean (after `pnpm format`).
- test (with TEST_DATABASE_URL on throwaway PG16 cluster, scram auth; stopped and removed afterwards): Test Files 235 passed (235); Tests 3507 passed (3507).
- build: succeeded ("built in 781ms").

### Out-of-plan files
None (`spendPrices.js` is in the plan conditionally and was needed).

### Follow-ups (noticed, not done)
- Repeat limits for main pieces, shoes and outer (ticket Out of scope).
- Prompt line asking the model not to name accessories in reasons (A4).

### Scope self-check
- Could the diff be smaller? No.
- Diff size: about +200 / -20 lines, mostly tests.
