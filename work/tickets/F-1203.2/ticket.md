# F-1203.2: Admin user list screen

| Field | Value |
|---|---|
| State | IN_PROGRESS |
| Priority | P1 |
| Size | S |
| Areas | ui, ux |
| Gate | plan-approval |
| Depends on | F-1203.1 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | claude@2026-12-14T00:52:36Z |
| PR | — |

## Goal
Show admins the account list and account detail, linked to the existing approve and add-credit actions.

## Scope reference
`docs/feature-list.md` E12 → F-1203.2; D61 (OQ-26).

## Scope
- List with sort by last active, credits or storage.
- Account detail with the same aggregates and grant history; links to approve and add credits.

## Out of scope
- Any content view or impersonation.

## Acceptance criteria
- [ ] List sorts by last active, credits and storage (test).
- [ ] Detail shows aggregates and grant history only (test).
- [ ] Approve and add-credit actions reuse the existing flows.
- [ ] Vietnamese copy in one place (R6); 390px and dark mode (R9).

## Technical notes
- Files / notes: `src/features/admin/`, `src/data/aiAdmin.ts`.
- Privacy boundary of E12 applies (no photo, render or item contents in admin responses).

## Test plan
- Unit/DB: one test per acceptance criterion above.
- Manual: admin screen at 390px and dark mode where UI changes.

## Notes / answers from Ming
Plan approved (2026-12-14, batch 2026-12-14-1). Ming: "còn lại theo mặc định, duyệt cả 4, merge các PR đã sẵn sàng" — every batch question answered with its default (Q5: no split), see work/batches/2026-12-14-1.md.
Merge approved (2026-12-14, batch 2026-12-14-1) — High ticket: agent may merge under workspace D19 ("merge các PR đã sẵn sàng") only when DONE, reviewer PASS, no open 🔴, CI green, not draft, no conflict.
Scope defaults confirmed by Ming 2026-12-13 (D60, D61).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from E12 after PR #143 merged.
