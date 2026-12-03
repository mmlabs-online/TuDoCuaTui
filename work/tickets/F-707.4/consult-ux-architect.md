# Consult — ux-architect (F-707.4)

F-707.4 consult (read-only; advice, not decisions)

**Findings**
- The auto AI call is the effect at `src/features/outfits/OutfitsModal.tsx:133-156`. It fires whenever `aiLoading` is true, and `aiLoading = eligible && aiOutcome?.key !== key` (:122). `key` is built from pool, season, weather flags and `seed` (:115), so a weather or place change changes the key and spends a call. The toggle `onChange` (:215-219) only sets `aiOn` and clears the outcome, so tapping it also triggers the call implicitly.
- `shuffle` (:163-170) bumps `seed`. That works as an explicit trigger today only because the effect is keyed on `seed`.
- The rule side already supports occasions. `OccasionId`, `OCCASION_IDS` and `OCCASION_LABELS` are in `src/constants/occasions.ts:2-12`, and `suggestOutfits` and `candidatePool` accept `occasion?` (`src/features/outfits/suggest.ts:105,239`). The modal passes neither (:100, :109).
- `AiSuggestInput` (`src/data/aiOutfits.ts:8-15`) has no `occasion`. The request body is built at :63-68. `parseSuggestBody` requires exact keys (ai-stylist-notes.md:76), so send `occasion` only when set. Confirm F-707.2 accepts it before relying on that.
- Copy lives in `src/features/outfits/copy.ts` (`COPY.ai` at :40-54, `shuffle` at :57), not in `settings/copy.ts`. `settings/copy.ts:62-63` only has the error strings `credits_exhausted` ("Bạn đã hết credit AI") and `welcome_pending`.
- Existing CSS to reuse: `.outfit-weather` (index.css:2939), `.outfit-ai-toggle` (:3037, min-height 44px), `.outfit-ai-note` (:3082), `.outfit-chip` (:2976). They use theme variables (`--border`, `--surface`, `--muted`, `--green-ink`), so dark mode comes with them.

**Recommendations**
1. **Picker placement.** Put it right under the weather row and above the AI toggle (~:184-209). Make it a horizontally scrollable chip row (`role="radiogroup"`, buttons with `role="radio"` and `aria-checked`), or a `<select>` like the weather one. Chips need min-height 40-44px, `flex-wrap` or `overflow-x:auto`, and a visible focus ring. Five chips wrap to two lines at 390px.
2. **Default.** Start with no occasion (`null`), so the current behaviour holds and the rule set is unchanged. Tapping the selected chip again clears it. Choosing an occasion re-runs only the free rule logic: add `occasion` to the `suggestOutfits` and `candidatePool` calls and to the `useMemo` deps (:99-109).
3. **Flow.** Replace the effect trigger with an explicit request state:
   - Add `const [request, setRequest] = useState<{n:number; avoid:string[]} | null>(null)`.
   - Run the effect only on a tap handler (`runAi()`) and read the current pool, weather and occasion through refs or a snapshot taken at tap time. Do not put pool or weather in the deps.
   - Toggle-on calls `runAi()`. "Đổi gợi ý" calls `runAi()` when AI is on. Toggle-off aborts the request and clears the outcome.
   - Weather, place or occasion changes while AI results are showing must not call. They mark the AI results stale and the user taps to refresh.
4. **States.**
   - AI off: rule cards only.
   - AI on and not yet requested, or stale: show the rule cards plus a primary button "Nhờ AI gợi ý" with the cost line next to it.
   - Loading: the existing `COPY.ai.loading` and `aria-busy`, with the button disabled.
   - Error: `COPY.ai.note(code)`, falling back to the rule cards.
   - Stale: a note such as "Thời tiết hoặc dịp đã đổi. Bấm để AI gợi ý lại."
   - The weather loading wait (:226) should not block rule suggestions for the occasion.
   - Disable the AI button while weather is `loading`, as `eligible` does today (:114).
5. **Data.** Add `occasion?: OccasionId` to `AiSuggestInput` and include it in the body only when set (`aiOutfits.ts:63-68`). Pass `OCCASION_LABELS` through `src/data/mappers.ts` or `src/constants/` only (R6). Keep the opKey default.
6. **Copy** (add to `COPY` in `outfits/copy.ts`; labels come from `OCCASION_LABELS`):
   - `occasion.label`: "Dịp"
   - `occasion.any`: "Tất cả"
   - `ai.run`: "Nhờ AI gợi ý"
   - `ai.rerun`: "Đổi gợi ý (AI)"
   - `ai.stale`: "Thời tiết hoặc dịp đã đổi. Bấm để AI gợi ý lại."
   - `ai.tapHint`: "AI chỉ chạy khi bạn bấm."
   - Cost line: "Mỗi lần AI gợi ý tốn credit." Make this a function of the amount once F-706.7/D53 settle the price. No number is shown before that.
   - Same-day cache: "Hôm nay đã gợi ý, xem lại không tốn credit." F-707.3 makes this true, but the client can't know it unless the API returns a cache flag.
7. **Tests** (`OutfitsModal.test.tsx`, fake `AiOutfitSuggester` counting calls):
   - 0 calls after mount with AI on, after a place change, after a weather change, and after an occasion change.
   - Exactly 1 call after a tap, and `occasion` is in the payload.
   - Toggle-off aborts the request.
   - Add a payload test in `aiOutfits.test`.
   - Add an occasion-follows-rule-cards test.
8. **R9 check.** One-off Playwright at 390px in dark mode: chip wrap, the 44px targets, the stale note, and the contrast of `--green-ink` for the selected chip. This is not a repo test (D42).

**Risks**
- The modal is large and T-032 also touches it. Merge-conflict risk; sequence the two tickets.
- Dropping `seed` from the effect deps without a replacement would break "Đổi gợi ý". Rule shuffle must still work with AI off, and with AI on it must call exactly once per tap.
- A double tap or a quick re-tap needs an in-flight guard, so there is no double charge. The idempotency key is regenerated per call (`aiOutfits.ts:51`). Reuse one opKey per tap and per in-flight request, not per render.
- Old bundles and servers: sending `occasion` to a server without F-707.2 returns 400 (exact-keys parse). F-707.2 must be deployed first.
- D52/OQ-16: this ticket must ship no later than F-706.4.

**Open questions**
- "Credits cost visible" is in your brief but the ticket puts credit display out of scope (F-706.7). Should F-707.4 show a static cost label, or only the "AI chỉ chạy khi bạn bấm" hint until F-706.7 lands? The feature list wins unless `work/decisions.md` says otherwise.
- Default occasion: none, or remember the last choice (localStorage, like `weatherPlace.ts`)? Recommend none first, then remember it.
- Should the AI result be kept when only the occasion changes? Recommend mark stale, not auto-drop.
- Does the suggest API signal "served from cache" so the UI can show "0 credit"?
