# F-501: Back-dated wear

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P0 |
| Size | S |
| Areas | ui, data, security |
| Gate | plan-approval |
| Depends on | — |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-29 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/179 |

## Goal
Let the user record a wear for an earlier day, so a forgotten day still counts in the wear history.

## Scope reference
`docs/feature-list.md` E5 → F-501. T-002 already did the "today" case ("Đã ghi nhận hôm nay rồi"). R1, R5, R6 and R9 in `CLAUDE.md`.

## Scope
- In the item editor, keep "Mặc hôm nay" as it is and add a "Chọn ngày" option: a date picker with today as the latest date.
- The wear endpoint accepts an earlier day for a +1 and refuses a future one. Today it refuses any date more than one day from the Vietnam date (`todayOutOfRange`).
- When the item already has a wear on the chosen day, show "Đã ghi nhận ngày này rồi".

## Out of scope
- List of wear dates on the item (F-204), quick wear from the grid (F-502), wear calendar (F-503).
- Back-dated wear for a whole outfit ("Mặc bộ này hôm nay" stays today only).
- Removing a wear on a chosen day, unless Ming asks for it (see Open questions).

## Acceptance criteria
- [x] "Mặc hôm nay" and "−1" keep their current behaviour and messages.
- [x] "Chọn ngày" records a wear on the chosen earlier day; the wear count goes up by 1, and "Lần cuối" changes only when that day is later than the current last wear.
- [x] Future dates cannot be picked, and the server refuses them too.
- [x] Picking a day that already has a wear adds nothing and shows "Đã ghi nhận ngày này rồi".
- [x] "Today" follows the Vietnam calendar date, also between 00:00 and 07:00 (UTC+7).
- [x] Works at 390px and in dark mode (R9); Vietnamese copy stays in one place (R6).
- [x] All checks pass.

## Technical notes
- Files: `src/features/items/Editor.tsx` (wear bar), `src/features/items/copy.ts`, `src/App.tsx` (`onWorn`), `src/data/repo.ts`, `src/data/repo.http.ts`, `src/data/useWardrobe.ts`, `src/test/memoryRepo.ts`, `server/validate.js` (`parseWearInput`), `server/api.js`, `server/items.js` (`wearItem`).
- `server/**` is a High path, so the plan needs Ming's approval. No migration expected: `wear_logs.worn_on` is a date with one row per item per day.
- `wearItem` already returns `already` when the day exists, and `wear_count` / `last_worn` come from the view (R5).
- Keep the current request shape working for app tabs that are still open on the old version.
- `src/features/outfits/wearOutfit.ts` also uses `wear`; its behaviour must not change.

### Open questions (neither blocks the plan)
1. "−1" removes the **latest** wear, not the one just added. After a wrong back-dated entry it would delete a different day. Default: leave "−1" as it is; correcting a specific day waits for F-204.
2. How far back may a wear go? The feature list sets no limit. Default: no limit in the past.

## Test plan
- Unit: `parseWearInput` (past, today, future, invalid date); HTTP repo sends the chosen date; editor shows the right message for new, already recorded and failed.
- DB: `wearItem` on an earlier day changes the count but not `last_worn`; the same day twice adds one row.
- Manual: one-off Playwright check at 390px in light and dark.

## Notes / answers from Ming

- 2026-12-29: Plan approved (Ming: "Duyệt plan F-501"), with all six defaults, including that "−1" cannot undo a wrong earlier date for now.

## Handoff

### 2026-12-29 — claude — BLOCKED
- Agent calls: 2 (frontend-developer 77k tokens; planner usage not reported)
- Done: consult and plan READY.
- In progress / next: Ming approves the plan (M-85), then implement, review and PR.
- Gotchas: the full test run needs a local Postgres with password auth.

### 2026-12-29 — claude — DONE
- Agent calls: 3 since approval (implementer 114k tokens, security auditor 104k, reviewer not reported); the planner used 140k before approval
- Done: "Chọn ngày" in the item editor, `worn_on` on the wear endpoint; review PASS on attempt 1; no security blockers.
- In progress / next: Ming merges the PR, then tries the date picker on a real phone after release.
- Gotchas: worked on the session's designated branch, not `ticket/F-501`. Two try-on UI tests are load-sensitive; see the PR follow-ups.
