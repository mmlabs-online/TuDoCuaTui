# F-1201.2: AI settings screen

| Field | Value |
|---|---|
| State | PLANNING |
| Priority | P1 |
| Size | S |
| Areas | ui, ux |
| Gate | none |
| Depends on | F-1201.1 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | claude@2026-12-13T06:39:20Z |
| PR | — |

## Goal
Give admins a screen to edit prices, the cap and the try-on switch next to the spend view.

## Scope reference
`docs/feature-list.md` E12 → F-1201.2; D61 (OQ-25, OQ-35, OQ-36).

## Scope
- A section in the existing admin screen with prices, cap and try-on switch, next to the spend view.
- Confirmation showing old and new values; extra confirmation for a price of 0.

## Out of scope
- Server changes.

## Acceptance criteria
- [ ] Admin can view and change prices, cap and try-on switch through the data layer (`src/data/`), never direct fetch (R1).
- [ ] Confirmation shows old → new values; a price of 0 needs an extra confirmation.
- [ ] Raising the cap is hidden or disabled for a non-owner admin.
- [ ] Vietnamese copy in one place (R6); works at 390px and in dark mode (R9).
- [ ] Server errors (validation, 403) are shown in Vietnamese without losing input.

## Technical notes
- Files / notes: `src/features/admin/`, `src/data/aiAdmin.ts`.
- Privacy boundary of E12 applies (no photo, render or item contents in admin responses).

## Test plan
- Unit/DB: one test per acceptance criterion above.
- Manual: admin screen at 390px and dark mode where UI changes.

## Notes / answers from Ming
Scope defaults confirmed by Ming 2026-12-13 (D60, D61).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from E12 after PR #143 merged.
