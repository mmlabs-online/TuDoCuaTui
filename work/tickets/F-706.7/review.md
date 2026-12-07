# Review — F-706.7

## Attempt 1 — 2026-12-07
Verdict: REWORK

### Checks (run by reviewer)
- `pnpm format:check` — exit 0, "All matched files use the correct format."
- `pnpm typecheck` — exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`), no errors.
- `pnpm test` — exit 0, `Tests 2307 passed | 310 skipped (2617)`. This matches impl-log.
- `pnpm build` — exit 0, `✓ built in 340ms`.
- `rg -n 'ai-api-key|keyPlaceholder|needsSettings' src` returns nothing.
- The added non-test TSX lines contain no Vietnamese literals (R6).

### Acceptance criteria
- [x] 1. AI is available from credits alone. Evidence: `aiFill.test.ts:201` "ready from credits alone (no settings view involved)"; `Editor.test.tsx:532`; `ImportModal.test.tsx:189`; `OutfitsModal.test.tsx:265`; `App.test.tsx:112` (stubs only `/api/ai/credits` for availability).
- [x] 2. The balance and the cost show before the user taps. Evidence: `AiStateNote.test.tsx:13`; `Editor.test.tsx:538` ("Tự điền từ ảnh · 1 credit"); `ImportModal.test.tsx:206` (batch line and short line); `OutfitsModal.test.tsx:287` (shuffle and re-run labels); `AiCreditsPanel.test.tsx:44`.
- [ ] 3. The blocked states each show a distinct message and make no AI call. The pre-tap states pass: `AiStateNote.test.tsx:23`, `copy.test.ts:24`, `Editor.test.tsx:545`, `ImportModal.test.tsx:224`, `OutfitsModal.test.tsx:272`, and the 402 flips at `Editor.test.tsx:572` and `OutfitsModal.test.tsx:312`. The outfits flow is broken once the balance runs out after a successful suggest: see Issue 1.
- [x] 4. The BYOK form is unreachable. Evidence: `AiSettingsModal.*` and `form.*` are deleted; `AiCreditsPanel.test.tsx:78` (no input, select or password field); `AiCreditsPanel.test.tsx:94` and `:102` (old-key row, no keyHint); `App.test.tsx:116` and `:814`; `AiSettingsClient` has only `get` and `deleteKey` (`src/data/aiSettings.ts:19-22`).
- [x] 5. 390px and dark mode (R9), and R6. Evidence: the Playwright one-off is recorded in `impl-log.md` (32 screenshots, light and dark, 4 states × 4 screens, scrollWidth overflow 0). The new strings are in `CREDITS_COPY`.
- [x] 6. Checks are green (see above).

### Issues
#### Issue 1 — 🔴 blocker — correctness (outfits flow after the last credit is spent)
- **Where**: `src/features/outfits/OutfitsModal.tsx:134` (`aiActive = aiOn && (ready || aiOutcome !== null)`), `:144` (`showAi`), `:149` (`aiStale`), `:217` (`shuffle`), `:321` (`aiStale && ready`).
- **Expected**: Say a suggest succeeds, `refresh()` then reports `total < cost` (out_of_credit, welcome_pending or cap_off), and the AI result stays on screen. Tapping "Đổi gợi ý" should still show a new set, the rule set, as it does with AI off. No text should tell the user to tap a button that is not there.
- **Actual**: `aiActive` stays true because `aiOutcome` is set, so `showAi` stays true and the AI cards keep showing. `shuffle()` skips the AI call (`aiActive && ready` is false) and only changes `avoid`. That recomputes the rule set, which `showAi` keeps hidden, so the primary button visibly does nothing. If the weather or occasion then changes, `aiStale` shows `COPY.ai.stale` ("Bấm “Nhờ AI gợi ý”…"), but the re-run button is hidden by `aiStale && ready`. Users with monthly credits hit this path every time they spend their last credit. This behaviour is not in plan.md. The plan says the toggle is "disabled unless `ready`", and the impl-log lists the behaviour only as a follow-up.
- **Fix instruction**:
  - When the state is not `ready`, an AI result may stay visible only until the user asks for something new. In `shuffle()`, when `aiActive && !ready`, call `setAiOutcome(null)` (together with `setAvoid(ruleIds)`). `aiActive` then becomes false and the new rule set shows.
  - Make `aiStale` also require `ready`. When the key changes and the state is not `ready`, the rule outfits must show (for example, compute `showAi` as false and render no stale text).
  - Add tests to `OutfitsModal.test.tsx`. In each, a suggest succeeds and the next `credits.get` returns `total 0`.
    - (a) Tapping the shuffle button shows rule cards with no AI chip, and `suggest` was called exactly once.
    - (b) Changing the occasion shows no `COPY.ai.stale` text and shows the rule cards.

### Rules (CLAUDE.md)
No violations found.
- R1: credits go through `src/data/aiCredits.ts`, and no component calls `fetch`.
- R3: no key or keyHint is shown.
- R6: the copy is in `CREDITS_COPY`.
- R7: the out-of-plan files are justified in impl-log (`src/index.css` `.credit-rows`, two test files, the `disclosure` prop).
- R8: tests cover the parser, `aiAvailability`, `batchCost` and the client.
- R9: see AC5.

No High path is touched.

### Blockers from review agents
None.

### Nits (do not block)
- `Editor.tsx:216-217`: when the state is not ready, the button label still renders a trailing `{" "}`. It is harmless.
- After a 402 in the Editor, `fill.error` ("Bạn đã hết credit AI") and the refreshed `AiStateNote` ("Bạn đã hết credit AI. Credit hàng tháng…") say nearly the same thing twice. Consider hiding `fill.error` when its code is one of the three credit codes and the note already shows a blocked state.
- `AiCreditsPanel.tsx`: the blocked-state note uses the `photo_fill` cost only. That is fine while both prices are 1.
- `ImportModal.tsx`: the refresh effect disables `exhaustive-deps`. A short comment on why `photos.aiOn` is read without being a dependency would help.

### Follow-ups (out of scope)
- `createHttpAiSettings`'s `call` still takes an unused body argument. Drop it in F-706.8 (from the impl-log).
- CLAUDE.md rules R2–R4 still describe Supabase (migrations, anon key, storage bucket), but the stack is the Node API, Postgres and Drive. The rule text should be updated (a docs `/solo` or a T-ticket).

## Attempt 2 — 2026-12-07
Verdict: PASS

### Checks (run by reviewer)
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm typecheck`: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`).
- `pnpm test`: exit 0, `Test Files 166 passed | 17 skipped (183)`, `Tests 2309 passed | 310 skipped (2619)`. This matches impl-log Attempt 2.
- `pnpm build`: exit 0, `✓ built in 348ms`.
- `rg -n 'ai-api-key|keyPlaceholder|needsSettings' src` returns nothing.

### Acceptance criteria
- [x] 1. Unchanged since Attempt 1. The evidence there still holds, and the tests are green.
- [x] 2. Unchanged since Attempt 1. The evidence there still holds.
- [x] 3. Issue 1 is fixed.
  - `OutfitsModal.tsx:217`: `shuffle()` clears `aiOutcome` when `aiActive && !ready`. `aiActive` then turns false and the rule set shows, with no AI call.
  - `OutfitsModal.tsx:149`: `aiStale` now requires `ready`, so the stale text and the re-run button (`:322`) appear only together.
  - When the key changes and the state is not ready, `showAi` is false because the key differs, so the rule cards show.
  - Evidence:
    - `OutfitsModal.test.tsx:344` "after the last credit is spent, shuffle shows the rule set and makes no AI call" checks for no chip and `suggest` called once.
    - `OutfitsModal.test.tsx:353` "…changing the occasion shows rule cards and no stale text".
  - The other blocked-state evidence is as in Attempt 1.
- [x] 4. Unchanged since Attempt 1.
- [x] 5. The rework changes no layout or copy, so the Attempt 1 evidence (the Playwright one-off and `CREDITS_COPY`) still holds.
- [x] 6. All checks are green (see above).

### Scope
The rework diff (`67bea34..HEAD`) touches only `OutfitsModal.tsx` (3 lines), `OutfitsModal.test.tsx` (2 tests plus a helper), `impl-log.md` and `ticket.md`. All of them match the Issue 1 fix instruction. The whole-ticket file list is the same as in Attempt 1, where the out-of-plan files were justified. No High path is touched.

### Rules (CLAUDE.md)
No violations found. R1, R3, R6, R7, R8 and R9 are as in Attempt 1.

### Blockers from review agents
None. No trigger path changed.

### Nits (do not block)
- The Attempt 1 nits still apply: the trailing `{" "}` in `Editor.tsx`, the duplicate out-of-credit text after a 402 in the Editor, the panel using only the `photo_fill` cost, and no comment on the `exhaustive-deps` disable in `ImportModal.tsx`.
- `OutfitsModal.tsx`: when the state is not ready and the occasion changes back to the paid one, the earlier AI result shows again. That is reasonable because it was already paid for. Noted only.

### Follow-ups (out of scope)
- Same as Attempt 1: drop the unused body argument of `createHttpAiSettings`' `call` (F-706.8), and update the Supabase wording in CLAUDE.md R2–R4.
