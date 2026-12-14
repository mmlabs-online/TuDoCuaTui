# F-1203.1: Admin user list API

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | M |
| Areas | security, db, architecture, data |
| Gate | plan-approval |
| Depends on | F-1202 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/160 |

## Goal
Give admins a paged account list with aggregates only, so they can see who uses the app without reading anyone's wardrobe.

## Scope reference
`docs/feature-list.md` E12 → F-1203.1; D61 (OQ-26, OQ-27 (b), OQ-30) amending D50(1).

## Scope
- Store email and last sign-in date from the token in a new table on sign-in (migration, RLS).
- Admin `GET` paged list: identifier, email, first-seen and last-active dates, counts (items, photos vs 500 cap, renders), render bytes, credit balance per bucket, welcome-approval state, AI notices accepted (yes/no).
- Aggregate queries only; no Drive call.

## Out of scope
- Photo bytes (OQ-30).
- Any photo, render or item content (OQ-26).

## Acceptance criteria
- [ ] Non-admins get 403 (test).
- [ ] The response schema contains only allowed fields; a test fails if an item, photo or Drive field appears.
- [ ] Email and last sign-in are stored on sign-in and only readable by admins (DB test).
- [ ] Reading the list makes no Drive call (test).
- [ ] Works with 0 accounts and more than one page (test).

## Technical notes
- Files / notes: No users table today (D50); plan must avoid a full scan per request.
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
- Agent calls: 6 (database-optimizer×1 50k, software-architect×1 104k, planner×1 opus 124k, implementer×1 opus 113k, reviewer×1 opus 74k, security×1 75k).
- Done: accounts table + admin account list API, PR #160. Reviewer PASS attempt 1; security no 🔴.
- In progress / next: CI, then agent merge (D19 "merge các PR đã sẵn sàng"); M-78 after merge.
- Gotchas: F-1203.2 / F-1204 must use accounts.js functions, never open the account-admin context elsewhere.

### 2026-12-14 — claude — MERGED
- Merged #160 by agent (squash dbf52c1) under workspace D19 ("merge các PR đã sẵn sàng"): DONE, PASS, no 🔴, CI green, not draft, no conflict.
