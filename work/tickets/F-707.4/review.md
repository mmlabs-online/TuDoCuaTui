# Review — F-707.4: Occasion picker; AI runs only on an explicit tap

## Attempt 1 — 2026-12-03
Verdict: PASS

### Checks (run by reviewer)
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm typecheck`: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`, no errors).
- `TEST_DATABASE_URL=postgres://postgres:pw@localhost:55432/postgres pnpm test`: exit 0, "Test Files 179 passed (179) / Tests 2549 passed (2549)". This matches impl-log.
- `pnpm build`: exit 0, "built in 308ms".

### Acceptance criteria
- [x] 1. The user can pick one of the five occasions, and the rule-based suggestions follow it. Evidence: `OutfitsModal.tsx` fieldset with native radios ("Tất cả" plus `OCCASION_IDS`), with `occasion` passed to `suggestOutfits` and `candidatePool` (both memo deps updated). Tests: `occasion picker: Tất cả plus the five OCCASION_LABELS as radios, Tất cả checked on open`, `picking Hẹn hò shows only items that fit it; Tất cả restores the full set` and `toggle-on tap: exactly 1 call carrying the selected occasion` (the pool equals `candidatePool(..., { occasion: "du_tiec" })`). All pass.
- [x] 2. Changing weather or place never triggers a paid call by itself. Evidence: the auto-call effect is gone. The dispatch effect returns early unless `aiRequest` is set, and `aiRequest` is set only by the toggle-on, `shuffle()` (AI on) and the stale "Nhờ AI gợi ý" button. Call-counting tests pass: `no call: AI on with a result, then place change…`, `no call: place change from off to a place while AI is on`, `no call: occasion change while an AI result is shown`, `no call after an AI error when weather changes`, `picking an occasion makes no call`, `shuffle with AI off: … 0 calls`, `toggle-on while weather is loading: … a later weather change makes no call` and `toggle-on with too few candidates: … adding items later fires nothing`. The Playwright run (below) also shows the call count staying at 1 after a real place change from "" to Đà Lạt, which turned the weather flags to cold and rain.
- [x] 3. The AI is called only after an explicit tap, and the selected occasion is sent. Evidence: `aiOutfits.ts` spreads `occasion` only when it is set, and `aiOutfits.test.ts › sends occasion only when set` covers this. Modal tests also pass: `toggle-on tap: exactly 1 call…` (`occasion === "du_tiec"`), `no occasion picked: the input has no occasion key`, `stale: tapping Nhờ AI gợi ý makes 1 call without avoidIds…` and `shuffle with AI on: 1 call per tap with avoidIds`.
- [x] 4. Works at 390px and in dark mode (R9), and Vietnamese copy stays in one place (R6). The reviewer ran the one-off Playwright check (method and results below). R6: the modal diff has no Vietnamese literals. The new strings are in `src/features/outfits/copy.ts` (`occasion`, `ai.run`, `ai.stale`) and the labels come from `OCCASION_LABELS`.
- [x] 5. All checks pass. See Checks.

#### AC 4: one-off Playwright check (reviewer, D42)
Method: a throwaway harness outside the repo at `/tmp/claude-0/-home-user-TuDoCuaTui/27817f92-1b67-59da-961d-7f14597efef7/scratchpad/harness/`:
- `serve.mjs` runs the repo's Vite through the JS API with the react and tailwind plugins and the `@` alias. It does not use the dev token proxy.
- `main.tsx` imports the real `src/index.css` and renders `OutfitsModal` with 9 fake items tagged per occasion, a fake weather client (`da-lat` is 12-18°C with 80% rain, other places are hot) and a fake `ai` (settings ready, plus `suggest` recording each input in `window.calls`).
- Dark mode is the `.dark` class on `<html>`, the same mechanism as `App.tsx:103`.
- `check.cjs` drives Chromium with Playwright at 390x844 and deviceScaleFactor 1, in both light and dark.

Results were the same in light and dark unless noted:
- No horizontal overflow: `.outfit-body` scrollWidth/clientWidth is 388/388 before and after the stale state, and the document scrollWidth is 390.
- The 6 chips wrap onto 2 rows. Each chip is 44px tall, and the chips sit between x=21 and 317.
- The checked chip is distinct from the unchecked ones:
  - light: text and border are rgb(15,61,46) at weight 600, against rgb(111,106,98) text and an rgb(232,224,210) border at weight 400;
  - dark: text and border are rgb(191,227,197) at weight 600, against rgb(193,185,173) text and an rgb(52,72,63) border.
- Keyboard: ArrowRight from "Hẹn hò" moves focus to and checks "Dự tiệc". The focus ring is `solid 2px` rgb(15,61,46) in light and rgb(191,227,197) in dark.
- Explicit-tap flow:
  - the toggle-on tap makes 1 call with `occasion: "du_tiec"` and no avoidIds;
  - changing the place to Đà Lạt leaves the call count at 1, and the stale note shows (348x38, visible);
  - the "Nhờ AI gợi ý" button is visible (348x44, inside the viewport from x=21 to 369);
  - tapping it makes exactly 1 more call with `occasion: "du_tiec"`, no avoidIds and weather `{cold:true, hot:false, rain:true}`.
- No page errors. Screenshots: `/tmp/claude-0/-home-user-TuDoCuaTui/27817f92-1b67-59da-961d-7f14597efef7/scratchpad/shot-{light,dark}-{picker,stale}.png`. The dark stale screenshot was checked by eye and is readable.

### Issues
None.

### Rules (CLAUDE.md)
No violations found.
- R1: data still goes only through the injected `AiOutfitSuggester`, and the component makes no `fetch` call.
- R6: copy is in `copy.ts`, and labels come from `src/constants/occasions.ts`.
- R7: every changed source file is in the plan's file list. The other changed files are the ticket's own work files.
- R8: client and modal logic have unit tests.
- R9: see AC 4.
- No High path is touched.

### Blockers from review agents
None.

### Nits (do not block)
- `OutfitsModal.test.tsx` test "stale, then back to the original weather: the AI cards show again with no call" goes back by occasion (Hẹn hò → Tất cả), not by weather. The behaviour is the same key match, but the name says weather. Renaming it, or adding a place round-trip, would make it match the plan's row.
- The plan said the F-704.5 tests would be "updated". They were left unchanged and still pass, which is fine. The impl-log states this correctly.

### Follow-ups (out of scope)
- A toggle-on tap is dropped quietly when the rule set is not eligible (pool < 2 or no rule outfits for the chosen occasion). If the user then picks an eligible occasion, nothing is called. That part is correct, but no "Nhờ AI gợi ý" button appears either, because `aiOutcome` is null and so the modal is not stale. The only ways to get an AI suggestion are to toggle off and on, or to use "Đổi gợi ý", which is a paid shuffle that skips the cache. Consider showing the run button whenever AI is on with no outcome for the current key (UX, possibly with T-032).

### Ming verification after merge (carried from plan)
- After F-707.2, F-707.3 and this ticket are deployed together (D52/D55), check two things:
  - With AI on, changing the place to one with different weather makes no new AI request (the balance does not move) and shows the stale note.
  - Tapping "Nhờ AI gợi ý" twice on the same day with no change drops the balance by 1, not 2.
