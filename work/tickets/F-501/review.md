## Attempt 1 — 2026-12-29
Verdict: PASS

### Checks (run by reviewer)
- `pnpm format:check` — exit 0, "All matched files use the correct format." (515 files)
- `pnpm typecheck` — exit 0
- `pnpm test` with `TEST_DATABASE_URL` (own Postgres 16, scram-sha-256, port 55434, removed afterwards) — exit 0, "Test Files 239 passed (239)", "Tests 3591 passed (3591)", none skipped. One run, no flaky failure. Matches impl-log.
- `pnpm build` — exit 0

### Acceptance criteria
- [x] "Mặc hôm nay" and "−1" keep their behaviour and messages — existing wear tests in `App.test.tsx`, `Editor.test.tsx`, `repo.http.test.ts` and `useWardrobe.test.tsx` pass with no assertion edited or removed (only the new required prop was added to renders); `src/features/outfits/**` is not in the diff. For the `repo.http.ts` clause see "Plan conflict".
- [x] "Chọn ngày" records the chosen day; count +1; "Lần cuối" moves only for a later day — `api.db.test.ts` › "an earlier worn_on after a wear today…", "a worn_on later than the last wear moves last_worn"; `App.test.tsx` › "Chọn ngày records an earlier day…"
- [x] Future dates cannot be picked and the server refuses them — `WearDayForm.test.tsx` › `max` and future-day tests; `validate.test.ts` › "worn_on: tomorrow -> dateFuture…"; `api.test.ts` › "worn_on tomorrow -> 400…". "Mặc hôm nay" keeps its ±1 day tolerance (approved default 3).
- [x] A day that already has a wear adds nothing and shows "Đã ghi nhận ngày này rồi" — `api.db.test.ts` › "the same worn_on twice: already true, one row"; `App.test.tsx` › same test as above, second half
- [x] "Today" follows the Vietnam date, also 00:00-07:00 — `validate.test.ts` › "worn_on follows the Vietnam date at 17:00Z"; `WearDayForm.test.tsx` › prefill and `max` at 00:30 UTC+7. "Mặc hôm nay" keeps the device date (approved default 2).
- [x] 390px, dark mode, copy in one place — I read the implementer's Playwright script, its `out.txt`, and 7 of its 18 screenshots (390 light closed/open, 390 dark open/error, 800 light closed, 800 dark open, 1100 light error); I did not re-run the script. No overflow, three buttons on one line at 390px, 44px targets, readable error. The new strings are in `EDITOR_COPY.wear`.
- [x] All checks pass — see above

### Plan conflict (AC 1 row versus file table)
The implementer's choice is accepted; not a blocker. The plan's AC 1 row says the diff does not touch `wear()` in `src/data/repo.http.ts`, while its file table tells the implementer to share the response mapping with `wear`; both cannot hold. The ticket's criterion is about behaviour, and that is unchanged: `wear()` still sends `{ delta, today: localToday() }` to the same URL, `postWear` maps the response with the same expressions, and the existing request test passes unedited.

### Ming verification after merge
- On a real phone: open an item, tap "Chọn ngày", pick an earlier day with the native picker, tap "Ghi nhận".

### Issues
None.

### Rules (CLAUDE.md)
No violations found. Every changed file is in the plan's table or is a workflow file; the High-path files (`server/**`) are all named in the approved plan.

### Blockers from review agents
<Left for the orchestrator: security-review.md was not read for this review.>

### Nits (do not block)
- `src/index.css:744`: with the third button the bar now wraps at 800px wide, and the button row touches "Lần cuối …" (no row gap; `light-800-closed.png`). A `row-gap: 8px` next to `flex-wrap: wrap` fixes it. 390px and 1100px are fine.
- `src/features/items/Editor.tsx:334-343`: closing and reopening the row while a request is pending lets the late success close the reopened row and move focus.
- `server/api.test.ts` › "worn_on tomorrow" actually sends `9999-01-01` (its comment says why); the real tomorrow boundary is covered in `validate.test.ts`.

### Follow-ups (out of scope)
- From impl-log: `onWorn` in `src/App.tsx` patches the open editor without an id check; a fast double tap on "−1" can remove two days; two outfit tests look timing-sensitive under load.
- "−1" cannot undo a wrong earlier date (approved default 1); add removal of a specific day to F-204.
