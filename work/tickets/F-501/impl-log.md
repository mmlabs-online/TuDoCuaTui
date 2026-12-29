## Attempt 1 — 2026-12-29

### Files touched
| File | Required because |
|---|---|
| `server/validate.js` | `parseWearInput` accepts `worn_on`; result key `today` is now `day` |
| `server/api.js`, `server/items.js` | Follow the parser (`day`); no SQL change |
| `server/README.md` | Documents the new request shape |
| `server/validate.test.ts`, `api.test.ts`, `api.db.test.ts` | Server and DB tests |
| `src/data/repo.ts`, `repo.http.ts`, `useWardrobe.ts` | `wearOn`; response mapping and stats merge shared with `wear` |
| `src/test/memoryRepo.ts` | Interface requires `wearOn` |
| `src/features/items/wearDay.ts`, `WearDayForm.tsx` (new) | Pure helpers and the date row |
| `src/features/items/Editor.tsx`, `copy.ts`, `src/App.tsx`, `src/index.css` | Toggle, copy, handler and messages, styles |
| Test files under `src/` | Tests; new required `onWornOn` prop in existing renders |

### Tests added / changed
- `server/validate.test.ts` › four `worn_on` tests; the delta test now expects `day`
- `server/api.test.ts` › "worn_on tomorrow -> 400 ..."
- `server/api.db.test.ts` › earlier day keeps `last_worn`; later day moves it; same day twice; unknown id 404
- `src/data/repo.http.test.ts` › `wearOn` request and mapping
- `src/data/useWardrobe.test.tsx` › `wearOn` updates only the matching item
- `src/features/items/wearDay.test.ts`, `WearDayForm.test.tsx` (new)
- `src/features/items/Editor.test.tsx` › "Chọn ngày" (5 tests)
- `src/App.test.tsx` › records an earlier day then refuses it; two failure cases

### Checks (actual output summary)
Run on the final code, with a throwaway Postgres 16 (scram-sha-256) under `/tmp`, stopped and removed afterwards.
- typecheck: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`)
- format:check: exit 0, "All matched files use the correct format." (515 files)
- test (`TEST_DATABASE_URL` set): exit 0, "Test Files 239 passed (239)", "Tests 3591 passed (3591)"
- build: exit 0, "built in 347ms"

One earlier full run had 2 failures in files this diff does not touch: `TryOnPanel.test.tsx` › "generating longer than
TRYON_SLOW_MS ..." and `OutfitsModal.test.tsx` › "try-on: the notice accepted on one card is not shown on another".
Both files passed alone (153/153) and the next two full runs passed.

### Browser check (Playwright, one-off, not in the repo)
`pnpm dev` with `/healthz` and `/api/**` mocked by route interception (no real server or DB). Chromium, light and
dark, 390px (touch), plus 800px and 1100px.
- No horizontal overflow (page, form column, wear bar) in any state; all controls inside the bar.
- 390px: the three buttons are on one line (56 / 91 / 169 px wide, 44px high); input and "Ghi nhận" are 44px high.
- Prefill 2026-12-28, `max` 2026-12-29, input focused on open.
- Empty date: "Vui lòng chọn ngày hợp lệ" readable (light text on the dark green bar) in both themes.
- Escape closes only the row; the editor stays; focus returns to "Chọn ngày".
- Request body is `{"delta":1,"worn_on":"2020-01-15"}`; success message, then "Đã ghi nhận ngày này rồi" with the row
  still open. No page errors.
- Not covered: the native iOS/Android date picker (Ming verification in the plan).

Scripts and screenshots: `/tmp/claude-0/s/259411345917/scratchpad/f501/`.

### Out-of-plan files
None.

### Notes on the plan
- AC 1 says the diff does not touch `repo.http.ts` `wear()`, while the file table says to share its response mapping.
  I followed the file table: `wear()` now calls `postWear`. Request and result are unchanged and its test passes unedited.
- "Ghi nhận" uses the existing `btn-plain` class (no "↗" badge).
- `WearDayForm` takes an `id` prop in addition to the planned props, for `aria-controls`.

### Follow-ups (noticed, not done)
- The existing `onWorn` handler patches the open editor without an id check (`src/App.tsx`).
- A fast double tap on "−1" can remove two days.
- The two outfit tests above look timing-sensitive under the full parallel run.

### Scope self-check
- Could the diff be smaller? No.
- Diff size: +402 / -30 lines in existing files, plus 180 lines in 4 new files (tests included).
