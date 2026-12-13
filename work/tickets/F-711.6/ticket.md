# F-711.6: "Xem trên nhân vật" try-on screen

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | M |
| Areas | ui, ux, data |
| Gate | none |
| Depends on | F-711.5, F-711.5.1 |
| Needs Ming | M-57 |
| Attempts | 0 |
| Created | 2026-12-12 |
| Claimed by | |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/139 |

## Goal
From a suggested outfit, let the user see it worn by their chosen character, knowing the cost before tapping.

## Scope reference
`docs/feature-list.md` E7 → "AI stylist (F-705 to F-711)" overview and F-711 (split F-711.6); OQ-17 to OQ-22 (answered with defaults by Ming 2026-12-12). Draft decision replacing D58: `work/tickets/F-705/draft-decision-M57.md` (becomes binding once Ming records it, M-57). Applies: D32 (RLS), D48 (no server image dependency), D52 (shared key), D53 (credits, cap, price table), D54/D56 (AI data handling and notice). Evidence: `work/tickets/F-705/result.md`, `security-review.md`.

## Scope
- "Xem trên nhân vật" action on a suggested outfit (F-707.4 screen), with the 13-credit cost shown before the tap and 0 when a render already exists.
- Character picker (2 characters, choice saved per device, OQ-19).
- One-time AI notice naming OpenAI and the render flow, accepted before the first render (wording from the decision replacing D58; OQ-18 (d): faces in photos are sent).
- States: generating, failed (retry only by tap, same idempotency key on reconnect), out of credits, waiting for welcome approval, AI off / at cap; items not shown are listed; explicit redraw.
- All copy in Vietnamese through the feature's copy module (R6); data only through `WardrobeRepo` (R1).

## Out of scope
- Server changes (F-711.1–F-711.5).
- Face crop/blur (F-711.7, not scheduled).

## Acceptance criteria
- [ ] No render request is sent without an explicit tap; viewing an outfit alone sends nothing (test).
- [ ] The cost shown before the tap matches the server (13 new, 0 cached).
- [ ] The notice is shown once and must be accepted before the first render; it names OpenAI.
- [ ] Each state (generating, failed, out of credits, waiting for approval, AI off/cap) renders the right copy and action (component tests).
- [ ] Works at 390px and in dark mode (R9); copy only in the feature's copy module (R6); no direct `fetch` in components (R1).

## Technical notes
- Hotspot: the suggestion screen from F-707.4.
- If the notice acceptance needs a server flag, that is a High path: re-gate the ticket at PLAN.
- No user photo reaches OpenAI until Ming meets the F-711 preconditions (terms and retention checked, console cap, live price, M-58). Tickets may merge before that; the OpenAI shared key stays unset.

## Test plan
- Component tests for states, notice and cost display.
- Manual: 390px and dark mode.

## Notes / answers from Ming
2026-12-13 (Ming): "đồng ý tách F-711.6, dùng mặc định A1–A16". F-711.6 is now slice 1 (data layer, plan.md); F-711.6.2 (pure try-on logic) and F-711.6.3 (UI) created. The acceptance criteria below are met when F-711.6.3 merges; this ticket's own criteria are the slice ACs in plan.md.

## Handoff

### 2026-12-13 — claude — DONE
- Agent calls: frontend-developer×1 opus 79k, ux-architect×1 opus 49k, planner×1 opus 106k, implementer×1 opus 60k, reviewer×1 opus 55k.
- Done: split approved (A1–A16); slice 1 (data layer) attempt 1 PASS; PR https://github.com/mmlabs-online/TuDoCuaTui/pull/139 opened. F-711.6.2 and F-711.6.3 created.
- In progress / next: Ming merges this PR; then F-711.6.2, then F-711.6.3.
- Gotchas: should-fix on `image()` error class moved into F-711.6.3; no security trigger matched.
