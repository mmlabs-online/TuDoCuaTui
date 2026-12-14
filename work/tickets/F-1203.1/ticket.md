# F-1203.1: Admin user list API

| Field | Value |
|---|---|
| State | PLANNING |
| Priority | P1 |
| Size | M |
| Areas | security, db, architecture, data |
| Gate | plan-approval |
| Depends on | F-1202 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | claude@2026-12-14T00:52:36Z |
| PR | — |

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
Scope defaults confirmed by Ming 2026-12-13 (D60, D61).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from E12 after PR #143 merged.
