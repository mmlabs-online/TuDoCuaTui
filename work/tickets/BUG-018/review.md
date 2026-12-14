# Review — BUG-018

## Attempt 1 — 2026-12-14
Verdict: PASS

### Checks (run by reviewer)
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm typecheck`: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`, no errors).
- `pnpm test` (TEST_DATABASE_URL on a throwaway PG16 cluster under /var/tmp, password auth; stopped and removed afterwards):
  - Run 1: "Tests 1 failed | 3506 passed (3507)". The failure was `src/features/outfits/TryOnPanel.test.tsx` › "generating longer than TRYON_SLOW_MS shows the slow note; still one render call" (`c.render` called 0 times).
  - That file is not in the diff. Re-run alone, it passed 38/38 three times out of three, so it is a timing flake under load.
  - Run 2 of the full suite: exit 0, "Test Files 235 passed (235), Tests 3507 passed (3507)". This matches the impl-log.
- `pnpm build`: exit 0, "built in 511ms".

### Regression evidence (D42)
- impl-log Attempt 1 records 9 failures before the fix. One of them was the shoes/outer test failing on a wrong category label; that was fixed and now passes on unfixed code as intended.
- Reviewer check: a detached worktree of `origin/main` with HEAD's three test files copied in. `vitest run` gave "Tests 8 failed | 137 passed (145)". The 8 failures are:
  - the server regression;
  - the server stripped-equals-earlier test;
  - the prompt wording test;
  - the cache v3 test;
  - both rule-path regressions;
  - two `toAiOutfits` tests.
- The style-rule variant fails on main for the right reason: "expected 3 to be less than or equal to 1" at `suggest.test.ts:914`. All 8 pass on HEAD.

### Acceptance criteria
- [x] Server regression. Evidence: `server/ai/outfitSuggest.test.ts` › validateSuggestions › "BUG-018: an accessory repeated across outfits is kept only in the first kept outfit". It fails on main and passes on HEAD.
- [x] Rule-path regression. Evidence: `src/features/outfits/suggest.test.ts` › variety and rain › "BUG-018: one accessory appears in at most one outfit (seeds 1-20, dry and rain)" and "…not reused when the unused one breaks the style rules". Both fail on main and pass on HEAD.
- [x] The prompt no longer asks for an accessory in every outfit.
  - The new wording is at `server/ai/outfitSuggest.js:219`.
  - The test "asks for variety; an accessory is optional and used at most once per round" asserts the new text and `not.toContain("add a bag or accessory")`.
- [x] Pre-fix cache is not served.
  - `SUGGEST_CACHE_VERSION = 3` (`server/ai/suggestCache.js:10`).
  - `suggestCache.test.ts` › "BUG-018: cache version is 3 and a v2 fingerprint no longer matches".
  - `server/migrator.js` is untouched.
- [x] Shoes and outer behaviour is unchanged.
  - With `reuse=true`, the `pick` chain (`suggest.ts:266-270`) is logically identical to the old 4-step chain.
  - The existing tests pass.
  - New tests "shoes and outer repeated across outfits are not stripped" (server) and "repeated shoes and outer are untouched" (client) pass.
- [x] All checks pass, including DB tests (see Checks).

### Scope
- Every code file is in the plan's file list.
- `server/ai/spendPrices.js` is conditional in the plan (A3). It went from 26,000 to 27,000, which is ≤ 32,000, and the spendPrices test passes at the new value.
- `work/ming-todo.md` gets M-80 ticked (workflow file).
- One existing test was edited: "keeps valid outfits, ordered main, outer, shoes, accessory…" now uses `accessory2` in its 3rd outfit. This is recorded in impl-log and justified, because the old fixture repeated an accessory, which the fix now strips by design. The test's ordering intent is kept.
- The High paths changed (`server/**`) are all named in the approved plan.

### Code review
- Server `validateSuggestions` (`outfitSuggest.js:338-346`):
  - `arrange` guarantees a main piece and at most one accessory, so `kept` is never empty and stays a valid combination.
  - Stripping only removes colours, so the style check on `kept` cannot reject an outfit that `ordered` would have passed (A7).
  - Accessories are reserved only for pushed outfits, and the dedupe key is computed after stripping.
- Client `toAiOutfits` (`suggest.ts:380-390`): same logic. An accessory-only repeat that becomes empty is dropped.
- No new input surface, secret, or data path. Reasons are unchanged (A4).

### Issues
None.

### Rules (CLAUDE.md)
No violations found.
- R1: no data access change.
- R3/R4: no secrets, no photo paths.
- R5: nothing derived is stored.
- R6: no UI copy; the prompt is English model input.
- R7: the diff stays within the plan.
- R8: green checks, and the changed pure logic has unit tests.
- R9: no layout change.

### Blockers from review agents
None.

### Nits (do not block)
- `outfitSuggest.test.ts` "an accessory from a dropped outfit is not reserved" calls `colorsById.clear()` after its assertions, so a failing assertion would leak colours into later tests. A `try/finally` or `afterEach` would be cleaner.
- `TryOnPanel.test.tsx` "generating longer than TRYON_SLOW_MS…" is flaky under full-suite load. This is not related to this ticket (see Follow-ups).

### Ming verification after merge (from plan.md)
- On production with AI on and one accessory (the white chiffon scarf), open "Gợi ý phối đồ". Check that the scarf is in at most one of the three outfits, and that "Không hiển thị: Khăn choàng voan trắng" appears only on that outfit's try-on.
- The suggest spend estimate per call rises by one 1,000-token step (input ceiling 26,000 → 27,000). Check the admin spend view. Credits stay at 3.

### Follow-ups (out of scope)
- Repeat limits for main pieces, shoes and outer (ticket Out of scope).
- A prompt line asking the model not to name accessories in reasons (A4).
- Stabilise the flaky `TryOnPanel.test.tsx` slow-note timing test (it failed once in a full `pnpm test` run and passed 3/3 alone).
