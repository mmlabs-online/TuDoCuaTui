Status: READY

# Plan — F-501: Back-dated wear

Gate: `server/**` is a High path, so Ming approves this plan first. Please confirm the numbered items under **Assumptions**, above all **1** ("−1" cannot undo a wrong earlier date).

## Scope summary
`docs/feature-list.md` E5, lines 196-198:
> #### F-501 · Back-dated wear · P0 · M2 · S
> - "Mặc hôm nay" keeps its current behaviour; add a "Chọn ngày" option (date picker, max today).
> - **AC:** the unique-per-day rule shows a friendly message ("Đã ghi nhận ngày này rồi").

`work/decisions.md` has no entry that changes this scope. The unique-per-day rule already exists: `unique (item_id, worn_on)` in `db/migrations/20261110120000_init.sql:88`.

## Acceptance criteria → verification
| # | Criterion (ticket) | How the reviewer verifies it |
|---|---|---|
| 1 | "Mặc hôm nay" and "−1" keep their current behaviour and messages | Existing tests pass unedited: `Editor.test.tsx` › wear bar, `App.test.tsx` › "wear +1 and −1 from the editor" and "Mặc hôm nay twice…", `repo.http.test.ts` › "wear POSTs delta and today…", `wearOutfit.test.ts`. The diff does not touch `repo.http.ts` `wear()` or `wearOutfit.ts` |
| 2 | "Chọn ngày" records the chosen earlier day; count +1; "Lần cuối" changes only when that day is later than the current last wear | `api.db.test.ts` › the three `worn_on` tests; `App.test.tsx` › "Chọn ngày records an earlier day…" |
| 3 | Future dates cannot be picked, and the server refuses them | `WearDayForm.test.tsx` › `max` and future-day tests; `validate.test.ts` › `worn_on` tomorrow gives `dateFuture`; `api.test.ts` › 400 for tomorrow. This covers the new option; see assumption 3 for "Mặc hôm nay" |
| 4 | A day that already has a wear adds nothing and shows "Đã ghi nhận ngày này rồi" | `api.db.test.ts` › same day twice gives one row; `App.test.tsx` › already-recorded message |
| 5 | "Today" follows the Vietnam date, also between 00:00 and 07:00 | `validate.test.ts` › `worn_on` boundary at 17:00Z; `WearDayForm.test.tsx` › `max` at 00:30 UTC+7. For the today button see assumption 2 |
| 6 | Works at 390px and in dark mode (R9); copy in one place (R6) | Playwright check in step 8, light and dark, results in impl-log; all new strings are in `EDITOR_COPY.wear` |
| 7 | All checks pass | `pnpm format:check`, `pnpm typecheck`, `pnpm test` **with `TEST_DATABASE_URL` set** (no skipped `*.db.test.ts`), `pnpm build` |

## Ming verification after merge
- On a real phone: open an item, tap "Chọn ngày", pick an earlier day with the native picker, tap "Ghi nhận". Playwright does not show the iOS or Android picker.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/validate.js` (188-202) | `parseWearInput` accepts `worn_on`; result key `today` becomes `day` | AC 2, 3, 5 | **Yes** |
| `server/api.js` (431-432) | Use `w.day` | Follows the parser | **Yes** |
| `server/items.js` (174-185) | Rename the `today` parameter to `day`; no SQL change | It may now be any day | **Yes** |
| `server/README.md` (58) | Document both request shapes | API contract | **Yes** |
| `server/validate.test.ts` (269-307) | Tests; line 280 expects `day` | R8 | **Yes** |
| `server/api.test.ts` (near 270) | Test for the 400 | AC 3 | **Yes** |
| `server/api.db.test.ts` (near 251) | DB tests | AC 2, 4 | **Yes** |
| `src/data/repo.ts` | Add `wearOn(item, day)`; `already` comment says "that day" | R1 | No |
| `src/data/repo.http.ts` (113-124) | Implement `wearOn`; share the response mapping with `wear` | R1 | No |
| `src/data/useWardrobe.ts` (99-107) | Add `wearOn`; share the stats merge with `wear` | List and editor stay in sync | No |
| `src/test/memoryRepo.ts` | Add `wearOn` | The interface requires it | No |
| `src/features/items/wearDay.ts` (new) | Pure helpers: `yesterday`, `wearDayError`, `formatDay` | Testable logic | No |
| `src/features/items/WearDayForm.tsx` (new) | Date input and "Ghi nhận" | Keeps the 508-line `Editor.tsx` from growing | No |
| `src/features/items/Editor.tsx` (33, 48, 288-314) | "Chọn ngày" toggle, form, `onWornOn` prop | AC 2 | No |
| `src/features/items/copy.ts` (44-54) | New strings | R6 | No |
| `src/App.tsx` (299-315) | `onWornOn` handler | Messages | No |
| `src/index.css` (706-743, 1306-1315, 2022-2044, 2805-2823) | Styles for the new row | AC 6 | No |
| `src/features/items/wearDay.test.ts`, `WearDayForm.test.tsx` (new) | Tests | R8 | No |
| `src/features/items/Editor.test.tsx`, `Editor.focus.test.tsx` | New required prop in the renders; toggle tests | R8 | No |
| `src/App.test.tsx`, `src/data/repo.http.test.ts`, `src/data/useWardrobe.test.tsx` | Tests | R8 | No |

## Data model / migration
None. `wear_logs.worn_on` is a `date` with one row per item per day, and `last_worn` is `max(worn_on)` in the view (R5).

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| POST | `/api/items/:id/wear` | Unchanged: `{ delta: 1 \| -1, today }` | 200 `{ wear_count, last_worn, already }` | 400, 404 as today | Item owner |
| POST | `/api/items/:id/wear` | **New:** `{ delta: 1, worn_on: "YYYY-MM-DD" }`, without `today` | Same; `already: true` when that day exists | 400 `invalid_input` (below), 404 | Item owner |

Checks when `worn_on !== undefined`, in this order:

| Condition | Field | Reason |
|---|---|---|
| `delta` is not 1 | `delta` | `invalidValue` |
| `today` is also present | `today` | `invalidValue` |
| Not a calendar date (includes `null`) | `worn_on` | `dateInvalid` |
| Later than `vnToday(now)`, with no extra day allowed | `worn_on` | `dateFuture` |

Compatibility:
- Old tab, new server: the existing shape is untouched.
- New tab, old server: `today` is missing, so the old parser answers 400 and writes nothing. Never send both fields: the old server would ignore `worn_on` and record today.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/validate.test.ts` › `worn_on`: today, yesterday and a day years back are ok | AC 2 |
| › `worn_on`: tomorrow → `dateFuture`; `2026-02-30`, `""`, `null` → `dateInvalid` | AC 3 |
| › `worn_on` with `delta: -1` → `delta`; with `today` → `today` | Contract |
| › `worn_on: "2026-03-05"` refused at 16:59:59Z and accepted at 17:00:00Z on 2026-03-04 | AC 5 |
| `server/api.test.ts` › `worn_on` tomorrow → 400, field `worn_on`, reason `dateFuture` | AC 3 |
| `server/api.db.test.ts` › earlier `worn_on` after a wear today: count 2, `last_worn` unchanged | AC 2 |
| › `worn_on` later than the last wear moves `last_worn` | AC 2 |
| › same `worn_on` twice: `already: true`, one row in `wear_logs` | AC 4 |
| › `worn_on` on an unknown item id → 404 | Contract |
| `src/data/repo.http.test.ts` › `wearOn` sends exactly `{ delta: 1, worn_on }` and maps the result | Contract |
| `src/data/useWardrobe.test.tsx` › `wearOn` updates only the matching item and does not store `already` | List sync |
| `src/features/items/wearDay.test.ts` › `yesterday` across month, year and leap day; `formatDay`; `wearDayError` for empty, five-digit year, year below 1000, today, tomorrow | Pure logic |
| `src/features/items/WearDayForm.test.tsx` › prefill is yesterday and `max` is today at 2026-03-04T17:30Z (00:30 on 5 March in Vietnam) | AC 3, 5 |
| › empty or future day shows an error and does not submit; changing the date alone does not submit | AC 3 |
| › two quick submits make one call; it can submit again after a failure | Double submit |
| `src/features/items/Editor.test.tsx` › "Chọn ngày" toggles the row; Escape in the row closes only the row; a recorded day closes it, `false` keeps it open; no toggle for a new item | UI |
| `src/App.test.tsx` › "Chọn ngày" records an earlier day: count +1, "Lần cuối" unchanged, message with the date | AC 2 |
| › same earlier day again: "Đã ghi nhận ngày này rồi", count unchanged | AC 4 |
| › failure: `invalid_input` shows the wear message, not "Ngày mua không hợp lệ"; a network error shows its own text; the row stays open | Errors |

## Approach
1. **Server.** Add the `worn_on` branch to `parseWearInput` before the `today` check, reusing `isCalendarDate` and `vnToday`. Return `{ delta, day }` from both branches. `wearItem` already accepts any date and reports `already`, so only its parameter name changes.
2. **Data layer (R1).** `wearOn(item: Item, day: string): Promise<WearOutcome>`. `wear` and its `localToday()` stay as they are.
   In `memoryRepo`, keep a `Map<itemId, Set<day>>` of days added through `wearOn`. A day is `already` when it is in the set or equals `lastWorn`; otherwise add 1 and set `lastWorn` to the later date. When the day is today, also set `prevWorn` as `wear` does. Leave its `wear` alone; the DB tests cover "−1" for real.
3. **Pure helpers** in `wearDay.ts`.
   - `wearDayError(day, today)` returns `"dayRequired"`, `"dayFuture"` or `null`.
   - It must match `^\d{4}-\d{2}-\d{2}$` and be at least `1000-01-01` (the server's lower bound) before comparing strings. Otherwise a typed five-digit year such as `12026-…` sorts before today and passes.
4. **`WearDayForm`**: props `onSubmit(day): Promise<boolean>` and `onClose()`.
   - `<form noValidate onSubmit>` with a labelled, visible native `<input type="date">` and a `type="submit"` button. No library, no `showPicker()`.
   - Today is `toDateOnly(new Date().toISOString())`, as in `Editor.tsx:57`. Compute it on render for `max` and again at submit. Prefill yesterday. Focus the input on mount.
   - Submit only through the form, never on `change`: typing and mobile wheels emit intermediate dates.
   - Guard with a `useRef` flag, released in `finally`. Use `aria-disabled` plus the busy label, not `disabled`, so focus is not lost.
   - Show the validation error inline with `role="alert"` and `aria-invalid`.
   - Escape inside the form: `stopPropagation()`, then `onClose()`. `Modal` listens on `window` (`Modal.tsx:47-65`), so this keeps the editor open.
5. **`Editor`**: add `onWornOn: (day: string) => Promise<boolean>`. The "Chọn ngày" button (`type="button"`, `aria-expanded`, `aria-controls`) goes between "−1" and "Mặc hôm nay". `true` closes the row; `false` keeps it open to pick another day or retry. Closing returns focus to the toggle.
6. **`App`**: `onWornOn` calls `wardrobe.wearOn` and patches the editor only if its `id` is still the one sent. It returns `true` only for a new wear.
   For an `ApiError` with code `invalid_input`, show `EDITOR_COPY.wear.dayRejected`; for anything else `wardrobe.message(e)`. Without this, `dateInvalid` maps to the purchase-date text (`apiErrors.ts:40-52`).
   Copy to add to `EDITOR_COPY.wear` (R6):

   | Key | Text |
   |---|---|
   | `pickDay` | Chọn ngày |
   | `dayLabel` | Ngày đã mặc |
   | `confirmDay` / `confirmingDay` | Ghi nhận / Đang ghi… |
   | `wornOn(day)` | Đã ghi nhận mặc ngày dd/mm/yyyy |
   | `alreadyWornOn` | Đã ghi nhận ngày này rồi |
   | `dayRequired` | Vui lòng chọn ngày hợp lệ |
   | `dayFuture` | Ngày mặc không được ở tương lai |
   | `dayRejected` | Chưa ghi được ngày này — tải lại trang rồi thử lại |

7. **CSS (R9).** The form is the last child of `.wear-bar`, so the button group is no longer `div:last-child`.
   - Give the button group the class `wear-actions` and change `.wear-bar > div:last-child` (lines 1310 and 2811) to `.wear-bar > .wear-actions`.
   - Desktop: `flex-wrap: wrap` on the bar and a full-width form row. At 650px and below the bar is a column: use `nowrap`, and `flex: 0 0 auto` on the form.
   - Input: `min-width: 0`, `min-height: 44px`, background `#fff8eb`, text `#1a1a1a`, `color-scheme: light`. The bar is dark green in both themes. The submit button keeps its natural width.
8. **Browser check.** One-off Playwright script outside the repo, at 390px in light and dark: row closed and open, no horizontal overflow, three buttons on one line, error text readable, Escape closes only the row. Record it in impl-log. Playwright is not a repo dependency; do not add it.
9. **Checks with a real Postgres.** Without `TEST_DATABASE_URL` the DB tests are skipped. Use a throwaway cluster with password auth: `trust` breaks `server/migrate.cli.test.ts` ("exit 1 on wrong password"). If the path or port is taken, choose others; do not touch an existing cluster.
   ```sh
   cd /tmp && test ! -e /var/lib/postgresql/f501 \
     && runuser -u postgres -- sh -c 'umask 077; echo f501pw > /var/lib/postgresql/f501.pw' \
     && runuser -u postgres -- /usr/lib/postgresql/16/bin/initdb -D /var/lib/postgresql/f501 -U postgres \
          -A scram-sha-256 --pwfile=/var/lib/postgresql/f501.pw \
     && runuser -u postgres -- /usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/postgresql/f501 -l /var/lib/postgresql/f501/server.log \
          -o "-p 55501 -k /var/lib/postgresql/f501 -c listen_addresses=127.0.0.1" -w start
   cd /home/user/TuDoCuaTui
   pnpm format && pnpm format:check && pnpm typecheck \
     && TEST_DATABASE_URL=postgres://postgres:f501pw@127.0.0.1:55501/postgres pnpm test && pnpm build
   # always clean up, also after a failure
   cd /tmp && runuser -u postgres -- /usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/postgresql/f501 -m fast -w stop
   rm -rf /var/lib/postgresql/f501 /var/lib/postgresql/f501.pw
   ```

Follow-ups, not in this diff (R7):
- The existing `onWorn` handler patches the open editor without an id check (`App.tsx:302`), so a late answer can land on another item.
- A fast double tap on "−1" can remove two days.

## Specialist input used
From `consult-frontend-developer.md`, checked against the code:
- **Adopted:** inline row with a native date input, yesterday as prefill, submit guard, Escape handling, separate `wearOn`, a request without `today`, wear-specific error text, id check, the `div:last-child` CSS trap.
- **Changed:** the field is `worn_on`, not `wornOn`, to match the DB column, the backup file and the API's other snake_case fields.
- **Changed:** no new `vnToday()` in `src/lib/dates.ts`; `toDateOnly` already does this and the editor uses it.
- **Rejected:** moving "Mặc hôm nay" to the Vietnam date (assumption 2).
- **Added:** the five-digit-year check, which the consult's `day <= vnToday()` misses.

## Assumptions
Ming confirms 1-6 when approving the plan.

1. **"−1" cannot undo a wrong earlier date.** It always removes the **latest** wear. If you record 1 March by mistake and the item was also worn on 10 March, "−1" deletes 10 March and the wrong 1 March stays. The app then has no way to remove it. Default: accept this for now and leave "−1" as it is; F-204 (wear history) is the natural place to remove a specific day, but its current scope only lists dates, so that would have to be added.
2. **"Mặc hôm nay" keeps using the device's date**; "Chọn ngày" uses the Vietnam date. They are the same on a device set to Vietnam time and can differ by a day abroad. Reason: the feature list says the button "keeps its current behaviour", and outfits share the same call.
3. **The server still accepts Vietnam today ±1 day from "Mặc hôm nay"**, for devices in other time zones and tabs still open on the old version. The strict "no future date" rule applies to "Chọn ngày".
4. **No limit on how far back** a wear can go, and days before the purchase date are allowed.
5. **The success message names the day**: "Đã ghi nhận mặc ngày dd/mm/yyyy", because "Lần cuối" often does not change.
6. **Picking today in "Chọn ngày" is allowed**. If today is already recorded it shows "Đã ghi nhận ngày này rồi".

Hotspots: `src/App.tsx`, `Editor.tsx` and `index.css` are shared files, but no other ticket is open on the board, so no rebase is expected.

## Blocking questions
None.

## Split proposal
None. Rough estimate: 150-200 changed lines of code and CSS plus about 200 of tests, so near the 400-line guide but one coherent slice.
