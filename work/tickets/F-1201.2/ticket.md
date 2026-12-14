# F-1201.2: AI settings screen

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | S |
| Areas | ui, ux |
| Gate | none |
| Depends on | F-1201.4 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/157 |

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
Plan approved (2026-12-13, batch 2026-12-13-1). Ming: "duyệt hết, 7 câu theo mặc định, cho merge F-1201.3" — batch questions 1–7 answered with their defaults (see work/batches/2026-12-13-1.md).
Moved to the next batch (Q3): depends on F-1201.4. Plan stays approved unless F-1201.4 changes the contract.
Merge approved (2026-12-13, batch 2026-12-13-2).
Scope defaults confirmed by Ming 2026-12-13 (D60, D61).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from E12 after PR #143 merged.

### 2026-12-13 — claude — BACKLOG
- Agent calls: planner×1 sonnet.
- Done: plan READY and approved in batch 2026-12-13-1.
- Next: next batch, after F-1201.4 merges (rebase onto F-1200/F-1201.3 first).
- Gotchas: shared files with F-1200/F-1201.3 (AdminModal, copy.ts, aiAdmin.ts).

### 2026-12-13 — claude — DONE
- Agent calls: 3 in this batch (implementer×1 opus 73k, reviewer×1 opus 61k; planner in batch 2026-12-13-1).
- Done: admin AI settings screen, PR #157. Reviewer PASS attempt 1.
- In progress / next: CI, then agent merge (approved in batch 2026-12-13-2).
- Gotchas: the test DB cluster can stop between runs; restart it (pg_ctlcluster) before DB tests.

### 2026-12-13 — claude — MERGED
- Merged #157 by agent (squash a6b2b7d) under the batch merge rule.
