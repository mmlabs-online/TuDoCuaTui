# F-1202.2: Admin audit screen

| Field | Value |
|---|---|
| State | IN_PROGRESS |
| Priority | P1 |
| Size | S |
| Areas | ui, ux |
| Gate | none |
| Depends on | F-1202 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | claude@2026-12-13T09:01:43Z |
| PR | — |

## Goal
Let admins read the audit log in the admin screen, latest first.

## Scope reference
`docs/feature-list.md` E12 → F-1202 (AC5); split of F-1202 approved in batch 2026-12-13-1 (Q1). Outline: `work/tickets/F-1202/plan.md` (slice F-1202.2).

## Scope
- `listAudit` in `src/data/aiAdmin.ts` over `GET /api/admin/audit`.
- An audit section in the admin modal with "Xem thêm" paging and a readable summary per action.

## Out of scope
- Anything not listed above (R7).

## Acceptance criteria
- [ ] Entries show latest first, paged with "Xem thêm" (test).
- [ ] Each action renders a Vietnamese summary; key actions show only the provider (test).
- [ ] Data access only through `src/data/` (R1); copy in one place (R6).
- [ ] Works at 390px and in dark mode (R9).

## Technical notes
- Files per the F-1202 plan outline: `src/features/admin/{audit.ts, AuditSection.tsx, format.ts, copy.ts, AdminModal.tsx}`.
- Privacy boundary of E12 applies.

## Test plan
- One test per acceptance criterion.

## Notes / answers from Ming
Plan approved (2026-12-13, batch 2026-12-13-2). Ming: "duyệt hết, 3 câu theo mặc định, cho merge F-1202.2, F-1201.5, F-1201.2" — batch questions 1–3 answered with their defaults (see work/batches/2026-12-13-2.md).
Merge approved (2026-12-13, batch 2026-12-13-2).
Created from batch 2026-12-13-1 (Ming approved the split / follow-up with the defaults, 2026-12-13).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from batch 2026-12-13-1.
