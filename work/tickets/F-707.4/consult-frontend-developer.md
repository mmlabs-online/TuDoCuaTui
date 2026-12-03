# Consult — frontend-developer (F-707.4)

**Findings**
- The auto-call is the effect at `src/features/outfits/OutfitsModal.tsx:133-156`. It fires when `aiLoading` (L122) is true, and `aiLoading = eligible && aiOutcome?.key !== key` (L113-115, 122). `key` is built from pool, season, weather flags and seed (L115). So a weather or place change alters the key and re-bills, and so does a shuffle. The toggle `onChange` (L215-218) only sets `aiOn` and clears the outcome. It never calls the AI itself. The toggle-on tap is therefore the first call only because the effect reacts to `aiOn`. All AI state is derived from `aiOn`: `aiActive` (L108), `showAi` (L127), `aiNote` (L128), `shuffle` (L166-168).
- Occasion is not wired into the UI or the client yet.
  - `suggestOutfits` and `candidatePool` accept `occasion` (`suggest.test.ts:489-575`; imports at `suggest.ts:3-5`).
  - The modal calls `suggestOutfits(items, { now, seed, avoid, weather: w })` at L100 and `candidatePool(items, { now, weather: w })` at L109, both without `occasion`.
  - `AiSuggestInput` (`src/data/aiOutfits.ts:8-15`) has no `occasion`.
  - The client body (`aiOutfits.ts:63-68`) lists its fields explicitly.
- The server rejects unknown keys. `server/ai/outfitSuggest.js:53-67` allows only `candidateIds, season, weather, avoidIds`. No file in `server/` mentions `occasion`, so F-707.2 has not landed. If F-707.4 ships first, sending `occasion` returns `bad_request`.
- Constants are ready. `src/constants/occasions.ts` has `OCCASION_IDS`, `OCCASION_LABELS` and `isOccasionId`. The modal copy is `src/features/outfits/copy.ts`; the `ai` block is at L40+. The picker's labels can come from `OCCASION_LABELS`, so the picker adds no new copy. R6 applies only to any new strings: the picker's aria-label, the "AI suggest" button, and the hint when the weather changes.
- `src/App.tsx:301-311` only passes `items`, `weather`, `ai` and callbacks. It needs no change. The modal owns its state.
- Existing tests, `OutfitsModal.test.tsx:189-364` (F-704.5), assume that toggling on triggers one call (L268-274). They also use the mock `ai.outfits.suggest` and `renderAi` (L215), which is reusable for call counting. Tests around L284-364 (loading, errors, shuffle) will need an explicit tap step.

**Recommendations**
1. Replace the effect with an explicit trigger (AC2, AC3). Keep `aiRequest: {nonce} | null` state and add a `runAi()` function that calls `suggester.suggest` with an `AbortController` held in a ref. Store the outcome as `{ key, result, error }` as today.
   - Call `runAi()` from the toggle `onChange` when it turns on, and from `shuffle()` when `aiActive`.
   - Pass the candidate ids, season and weather flags, `avoidIds` and `occasion` from the current render, using a ref or a function argument. Drop them from any effect deps.
   - Abort on unmount and when the toggle turns off.
   - Never call it from weather, place, seed or occasion changes.
2. Stale results (AC2). Today `showAi` hides AI cards when the key differs. Keep that, so a weather or place change shows the rule-based set. Add a small hint ("thời tiết đã đổi, bấm Đổi gợi ý để hỏi lại") in `copy.ts`, but show no loading state and make no call. Alternative: keep showing the old AI result. This is Open question 1.
3. Occasion picker (AC1).
   - Add `occasion` state of type `OccasionId | undefined`.
   - Render it as a radio group or chip row built from `OCCASION_IDS` and `OCCASION_LABELS`. Make it a wrapping flex row with at least 44px targets for 390px (R9).
   - Pass it to both `suggestOutfits` (L100) and `candidatePool` (L109) so the rule set and the AI pool agree.
   - `poolKey` and `key` already follow the pool.
   - Changing the occasion should not spend credit (the ticket says only an explicit tap does), so treat it like a weather change.
4. Client. Add `occasion?: OccasionId` to `AiSuggestInput` and spread it into the body only when defined, mirroring `avoidIds` at `aiOutfits.ts:67`. Add a client unit test that the body carries it, and omits it when undefined.
5. Tests, using a fake client that counts calls:
   - A weather or place change makes 0 calls.
   - An occasion change makes 0 calls.
   - A toggle tap makes 1 call with `occasion` in the input.
   - A shuffle tap makes 1 call.
   - Pool, seed and weather changes make no calls.
   - Update the existing F-704.5 tests to match the new flow.
6. One-off Playwright check at 390px and in dark mode (D42). Use the existing outfit classes (`outfit-*` in CSS); add CSS only for the picker.

**Risks**
- D52 ordering and the server contract. The server (F-707.2) does not accept `occasion` yet. Sending it today gives `bad_request`, and AI would fail with the "Kiểm tra lại AI" note. Merge F-707.4 after F-707.2, or send `occasion` only once the server accepts it. The ticket depends on F-707.3, so this is probably already planned.
- Removing the effect also removes its in-flight abort. A race can happen if a fast tap follows another (shuffle spam). Keep the abort ref, and keep `disabled={aiLoading}` on the button (L288).
- T-032 touches the same modal, so a merge conflict is likely.
- Idempotency: the client generates a new `crypto.randomUUID()` per call (`aiOutfits.ts:51`). Double taps will bill twice unless the UI is disabled while loading. F-707.3's same-day cache may mitigate this.
- `aiOutcome` is keyed on pool and seed. If the toggle is off and then on again, it resets (L217). Decide whether to re-spend or reuse the cached result.

**Open questions**
1. When weather, place or occasion changes after an AI result is showing, should the old AI cards stay with a "stale" hint, or revert to the rule-based set? I recommend reverting and showing the hint.
2. Should the picker allow "no occasion" (the default, which keeps today's behavior), or is one of the five always selected? `occasion: undefined` matches today's tests (`suggest.test.ts:569`).
3. Should the picker live only in the modal, or also persist between sessions (like `weatherPlace.ts`)? Persistence is not in scope.
4. Is "Đổi gợi ý" the existing `COPY.shuffle` button? It is the only explicit trigger besides the toggle.
