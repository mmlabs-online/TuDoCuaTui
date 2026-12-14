# F-1204.2: Admin delete-user flow

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P2 |
| Size | S |
| Areas | security, ui |
| Gate | plan-approval |
| Depends on | F-1204.1 |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-13 |
| Claimed by | |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/164 |

## Goal
Let admins schedule, cancel and complete an account deletion with strong safeguards.

## Scope reference
`docs/feature-list.md` E12 → F-1204.2; D60, D61 (OQ-31, OQ-34).

## Scope
- Admin route and screen to schedule and cancel deletion.
- Preview of what will be removed; typed confirmation checked by the server.

## Out of scope
- Bulk deletion.
- Deleting the mmlabs Identity account.

## Acceptance criteria
- [ ] The owner's account, the acting admin's own account and any admin's account cannot be deleted (403, no button; test).
- [ ] The screen shows counts and render bytes and says it cannot be undone and that the Identity account is untouched.
- [ ] Typed confirmation of the account identifier; the server checks it (test).
- [ ] Scheduling, cancelling and completing each write an audit entry with counts only (test).
- [ ] A repeated request does nothing extra (test); 390px and dark mode (R9).

## Technical notes
- Files / notes: Deletion only on a person's request or for an abandoned account (OQ-34).
- Privacy boundary of E12 applies (no photo, render or item contents in admin responses).

## Test plan
- Unit/DB: one test per acceptance criterion above.
- Manual: admin screen at 390px and dark mode where UI changes.

## Notes / answers from Ming
Plan approved (2026-12-14, batch 2026-12-14-1). Ming: "còn lại theo mặc định, duyệt cả 4, merge các PR đã sẵn sàng" — every batch question answered with its default (Q5: no split), see work/batches/2026-12-14-1.md.
Merge approved (2026-12-14, batch 2026-12-14-1) — High ticket: agent may merge under workspace D19 ("merge các PR đã sẵn sàng") only when DONE, reviewer PASS, no open 🔴, CI green, not draft, no conflict.
2026-12-14 (batch 2026-12-14-1, Q5): Ming: "câu 5 không tách" — F-1204.1 is not split; its runner and purge ship in F-1204.1 (no F-1204.1.2).
Scope defaults confirmed by Ming 2026-12-13 (D60, D61).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from E12 after PR #143 merged.

### 2026-12-14 — claude — DONE
- Agent calls: 6 (implementer×2, reviewer×2 [opus, sonnet], security auditor×2).
- Done: admin deletion routes, panel and typed-confirmation dialog. Rework 1 restored "Huỷ xoá" for a scheduled job on a target that became protected. PR #164 (risk:high). R9 checked by the reviewer with Playwright screenshots.
- In progress / next: CI, then merge under D19, then batch close.
- Gotchas: deploy after M-78 and M-79.

### 2026-12-14 — claude — MERGED
- PR #164 squash-merged by claude under D19 (9ff6cec): DONE, reviewer PASS, no 🔴, CI green, clean, no deploy. Deploy after M-78 and M-79.
