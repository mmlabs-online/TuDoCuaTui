# F-711.6.3: "Xem trên nhân vật" try-on UI

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | M |
| Areas | ui, ux, data |
| Gate | none |
| Depends on | F-711.6.2 |
| Needs Ming | M-57 |
| Attempts | 1 |
| Created | 2026-12-13 |
| Claimed by | |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/142 |

## Goal
From a suggested outfit, let the user see it worn by their chosen character, knowing the cost before tapping.

## Scope reference
`docs/feature-list.md` E7 → F-711; split of F-711.6 approved by Ming 2026-12-13 (defaults A1–A16 in `work/tickets/F-711.6/plan.md` → Split proposal and Assumptions). D59 binding.

## Scope
- `useTryOn.ts` and `TryOnPanel.tsx` (cost button, notice, states, not-shown list, redraw with confirm, image frame; A6, A11, A14).
- Small edit in `OutfitsModal.tsx`: one character picker at the top, a panel per card on rule-based and AI cards (A4, A5).
- `App.tsx` wiring of `ai.render` (A3); `TRYON_COPY` in `src/features/outfits/copy.ts` with the D59(7) notice verbatim incl. "13 tín dụng" (A2); `outfit-render*` CSS.
- If the plan is over budget, redraw and stale may move to F-711.6.4.

## Out of scope
- Any `server/**` change (A8: `server/ai/cutover.test.ts` stays untouched; a server-side notice flag would be a new decision, A1).
- Character preview images (no server route).

## Acceptance criteria
- [x] No render request is sent without an explicit tap; viewing an outfit alone sends nothing (test).
- [x] The cost shown before the tap matches the server (13 new, 0 cached).
- [x] The notice is shown once and must be accepted before the first render; it names OpenAI.
- [x] Each state (generating, failed, out of credits, waiting for approval, AI off/cap) renders the right copy and action (component tests).
- [x] Works at 390px and in dark mode (R9); copy only in the feature's copy module (R6); no direct `fetch` in components (R1).

## Technical notes
- Carry-over from the F-711.6.2 review: add `expect(d.lookup).toEqual(...)` to the "done via RENDER_OK has a lookup" test in `tryOn.test.ts` (it passes without the field today); comment `DoneState.lookup` as the pre-render lookup (read `done.renderId`, not `lookup.renderId`).
- Carry-over from the F-711.6 review (should-fix): make `image()` in `src/data/aiRender.ts` throw only `ApiError` (network failure → `ApiError(0, "network")`) so image errors never show as AI errors; add a test. Content-type check case-insensitive like `photoUrls.ts`.
- No user photo reaches OpenAI until Ming meets D59(2) (a)–(d); the OpenAI shared key stays unset (A14).

## Test plan
- As listed in the acceptance criteria.

## Notes / answers from Ming
2026-12-13 (Ming): "sửa lỗi ảnh cũ sau khi xáo trộn trong PR #142 đi" — fix the review should-fix (Issue 1) in this PR.

## Handoff

### 2026-12-13 — claude — DONE
- Agent calls: planner×1 opus 147k, implementer×1 opus 125k, reviewer×1 opus. Consults reused from F-711.6.
- Done: attempt 1 PASS (one should-fix: stale picture after a shuffle on rule-based cards). PR https://github.com/mmlabs-online/TuDoCuaTui/pull/142 opened.
- In progress / next: Ming merges; optional quick follow-up for the should-fix. F-711 try-on stays off until D59(2)(a)–(d).
- Gotchas: diff ~1,550 lines (over the 1,300 guard); reviewer judged no split needed.

### 2026-12-13 — claude — DONE (attempt 2)
- Agent calls: implementer×1 opus 44k, reviewer×1 opus.
- Done: Ming asked to fix the review should-fix in PR #142. A finished panel whose pieces changed now re-runs only the free lookup; new test failed before the fix. Two nits fixed. Attempt 2 PASS; PR #142 updated.
- In progress / next: Ming merges PR #142.
- Gotchas: nit — the failed-render variant of the shuffle fix has no test.
