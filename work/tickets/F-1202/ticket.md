# F-1202: Admin audit log

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | S |
| Areas | security, db |
| Gate | plan-approval |
| Depends on | F-1200 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/148 |

## Goal
Keep an append-only record of every admin action, so changes by different admins can be traced.

## Scope reference
`docs/feature-list.md` E12 → F-1202; D60, D61 (OQ-29).

## Scope
- New append-only table (migration with RLS/narrow access path): actor user id, time, action, target user id (if any), old and new values; no secrets, key hints or user content.
- Existing admin actions write to it: key replace, grant settings, approvals, manual credits, character generate.
- Owner/admin can read it in the admin screen (latest first, paged).

## Out of scope
- Audit entries for F-1201/F-1203/F-1204 actions (added in those tickets).

## Acceptance criteria
- [ ] No admin route succeeds without its audit row in the same transaction (test).
- [ ] The table has no update or delete path from the app (DB test).
- [ ] A key change records only "replaced", never the key or its hint (test).
- [ ] Entries record which admin acted (actor user id) (test).
- [ ] The admin screen lists entries latest first, paged; 390px and dark mode.

## Technical notes
- Files / notes: High path `db/migrations/**`, `server/**`. Retention: kept indefinitely (OQ-29).
- Privacy boundary of E12 applies (no photo, render or item contents in admin responses).

## Test plan
- Unit/DB: one test per acceptance criterion above.
- Manual: admin screen at 390px and dark mode where UI changes.

## Notes / answers from Ming
Plan approved (2026-12-13, batch 2026-12-13-1). Ming: "duyệt hết, 7 câu theo mặc định, cho merge F-1201.3" — batch questions 1–7 answered with their defaults (see work/batches/2026-12-13-1.md).
Split approved (batch Q1): this ticket keeps the audit table, helper and read API (plan slice F-1202.1); the audit screen is F-1202.2.
Scope defaults confirmed by Ming 2026-12-13 (D60, D61).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from E12 after PR #143 merged.

### 2026-12-13 — claude — DONE
- Agent calls: 5 (database-optimizer×1 opus 34k, planner×1 opus 139k, implementer×1 opus 138k, reviewer×1 opus 72k, security-auditor×1 opus 37k).
- Done: slice F-1202.1 (audit table, helper, same-transaction writes, read API); review PASS; security PASS (🟡 owner/runtime role split). PR #148. Added M-72 (apply migration).
- In progress / next: Ming merges PR #148 (High), then `/run-batch --resume` builds F-1201.1 (slice a).
- Gotchas: F-1201.1 must add its maintenance value to `ADMIN_AUDIT_WRITERS` and `alter policy admin_audit_insert`; tests enforce it.
