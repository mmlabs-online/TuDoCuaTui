# F-1204.1: Account deletion engine

| Field | Value |
|---|---|
| State | IN_PROGRESS |
| Priority | P2 |
| Size | M |
| Areas | security, db, architecture |
| Gate | plan-approval |
| Depends on | F-1202, F-1203.1 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | claude@2026-12-14T00:52:36Z |
| PR | — |

## Goal
Remove one account's data from the DB and Drive safely, in a resumable way, shared with F-104.

## Scope reference
`docs/feature-list.md` E12 → F-1204.1, F-104; D61 (OQ-31, OQ-32, OQ-33).

## Scope
- Delete one account's rows (items, photos, wear logs, locations, renders, AI notices, per-user settings, credits and grants) and Drive files (file by file, never the folder).
- Spend meter rows kept without the user id (OQ-32).
- Crash-safe, idempotent, re-runnable; 7-day grace with writes blocked (OQ-31).

## Out of scope
- The admin route and screen (F-1204.2).
- Deleting the mmlabs Identity account.
- Self-service delete (F-104 scheduling is Ming's call).

## Acceptance criteria
- [ ] After completion no row with that user id remains in user-data tables and no Drive file for it remains except tagged files for the sweep (DB test + Drive mock test).
- [ ] Deleting one account never touches another account's rows or files (test).
- [ ] A re-run after a crash finishes the job; a repeat does nothing extra (test).
- [ ] During the grace period the account cannot write (test).
- [ ] Deletion waits for or refuses an in-flight render or upload (plan picks one; test).
- [ ] Re-joining starts empty and needs welcome approval again (test).

## Technical notes
- Files / notes: May need a split at planning (architect estimated L). Drive README: never delete or trash a user folder.
- Privacy boundary of E12 applies (no photo, render or item contents in admin responses).

## Test plan
- Unit/DB: one test per acceptance criterion above.
- Manual: admin screen at 390px and dark mode where UI changes.

## Notes / answers from Ming
Plan approved (2026-12-14, batch 2026-12-14-1). Ming: "còn lại theo mặc định, duyệt cả 4, merge các PR đã sẵn sàng" — every batch question answered with its default (Q5: no split), see work/batches/2026-12-14-1.md.
Merge approved (2026-12-14, batch 2026-12-14-1) — High ticket: agent may merge under workspace D19 ("merge các PR đã sẵn sàng") only when DONE, reviewer PASS, no open 🔴, CI green, not draft, no conflict.
2026-12-14 (batch 2026-12-14-1, Q5): Ming: "câu 5 không tách" — do not split; this ticket keeps the whole scope (job table, write gate, schedule/cancel/preview, runner, Drive + DB purge, in-flight wait, re-join).
Scope defaults confirmed by Ming 2026-12-13 (D60, D61).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from E12 after PR #143 merged.
