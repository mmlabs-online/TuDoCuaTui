# F-1203.2: Admin user list screen

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | S |
| Areas | ui, ux |
| Gate | plan-approval |
| Depends on | F-1203.1 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/161 |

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

### 2026-12-14 — claude — DONE
- Agent calls: 4 (planner×1 sonnet 59k, implementer×1 opus 105k, reviewer×1 opus 61k, security×1 66k).
- Done: account list + detail screen and detail endpoint, PR #161. Reviewer PASS attempt 1; security no 🔴/🟡.
- In progress / next: CI, then agent merge (D19).
- Gotchas: T-034 renamed AdminModal → AdminPage; F-1204.2 mounts its panel at the marker in AccountDetail.tsx.

### 2026-12-14 — claude — MERGED
- Merged #161 by agent (squash cbad542) under workspace D19 after a BUG-018 flake re-run: DONE, PASS, no 🔴, CI green, not draft, no conflict.
