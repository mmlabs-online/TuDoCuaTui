## Findings

Paths are relative to `/home/user/TuDoCuaTui/`. This was read-only; nothing was run.

**Client**
- The wear bar is at `src/features/items/Editor.tsx:288-314`. `onWorn(n)` is fire-and-forget (`:48`, `:306`, `:309`), with no pending state and no double-submit guard.
- `Editor.tsx:57` already computes a Vietnam-date `today` with `toDateOnly` (`src/features/import-export/csv/serialize.ts:32-38`).
- `repo.wear` sends the **device-local** date (`src/data/repo.http.ts:117`, `src/lib/dates.ts:10`), not the Vietnam date.
- `useWardrobe.wear` merges only `wearCount` and `lastWorn` (`src/data/useWardrobe.ts:99-107`).
- `onWorn` applies the response with `setEditor(p => ...)` and no id check (`src/App.tsx:299-315`). A late response can patch a different item's editor.
- `.wear-bar` CSS depends on child position: `.wear-bar > div:last-child` and `.btn:first-child` (`src/index.css:2805-2823`), plus `.wear-bar > div` (`:716`). Adding a third child div would move these rules to the new row.
- Inputs are already 16px at 650px and below (`src/index.css:2585-2596`), so iOS will not zoom on focus. The wear bar is dark green in both themes (`:2022-2044`). I found no `color-scheme` declaration.
- Escape anywhere closes the editor through a window listener (`src/components/Modal.tsx:47-51`).

**Server**
- `parseWearInput` reads only `delta` and `today` and ignores other keys (`server/validate.js:189-202`). It allows Vietnam today ±1, so "tomorrow" is currently accepted.
- `wearItem` already takes any date, inserts with `on conflict do nothing` and returns `already` (`server/items.js:177-200`). The view derives `last_worn` as `max(worn_on)`.
- `server/api.js:431-432` just passes the parsed date through.

**Errors and test double**
- `dateInvalid` maps to "Ngày mua không hợp lệ" (`src/data/apiErrors.ts:40-52`), which is wrong wording for a wear. `dateFuture` is not in the list, so it shows the generic "Dữ liệu không hợp lệ".
- `memoryRepo` detects duplicates only through `lastWorn` (`src/test/memoryRepo.ts:28-49`), so it cannot detect a repeat of an earlier day.

## Recommendations

**1. UI (AC "Chọn ngày", R9, R6)**
- Add a "Chọn ngày" button (`aria-expanded`) between "−1" and "Mặc hôm nay". It reveals an inline row with a visible native `<input type="date">` (with an accessible label) and a "Ghi nhận" button. No library, no hidden input, no `showPicker()`.
- Prefill **yesterday** (Vietnam date). This is the likeliest forgotten day and avoids the blank empty date input on iOS.
- Set `max` to Vietnam today, and also check `day && day <= vnToday()` in JS at submit time. Do not rely on `max` in mobile pickers or for typed input.
- Submit only from the button or Enter, never on `change`. Desktop typing emits partial years, and mobile wheels emit intermediate values.
- Use `<form noValidate onSubmit>` so Enter works and the app's own message shows.
- Focus the input when the row opens. Return focus to the toggle when it closes.
- Handle Escape on the row by closing only the row and calling `stopPropagation()`, so the editor stays open.
- CSS: give the row its own class and do not let the positional selectors match it. Use `flex-wrap` with `flex-basis: 100%`. Give the input `min-width: 0`, `min-height: 44px`, a cream background, dark text and `color-scheme: light`, so it looks the same in both themes.
- Put all new strings in `EDITOR_COPY.wear` (`src/features/items/copy.ts:44-54`).
- Add `vnToday()` to `src/lib/dates.ts` and use it for `max`, the prefill and the check.

**2. Repo contract (R1, `wearOutfit` unchanged)**
- Add `wearOn(item: Item, day: string): Promise<WearOutcome>` to `WardrobeRepo`. Leave `wear(item, delta)` and `WearFn` as they are. A back-dated "−1" then cannot be expressed.
- Implement it in `repo.http.ts`, `useWardrobe.ts` (share the stats merge) and `memoryRepo.ts`.
- Give `Editor` a separate `onWornOn(day): Promise<void>` prop.
- In `App.tsx`, patch the editor only if `p.id` matches the item that was sent.

**3. Request shape (compatible both ways)**

| Action | Body |
|---|---|
| Today and "−1" (unchanged) | `{ delta, today }` |
| Chosen day | `{ delta: 1, wornOn: "YYYY-MM-DD" }`, **with no `today`** |

- Old tab against new server: the existing path is untouched.
- New client against old server: `today` is missing, so it returns 400 `dateInvalid` and writes nothing.
- Do not send `{ today, wornOn }`: the old server would ignore `wornOn` and record **today** silently.
- Do not reuse `today` for the chosen day: that removes the ±1 protection against a wrong device clock.
- Server rules when `wornOn !== undefined`:
  - `delta` must be 1.
  - `today` must be absent.
  - `isCalendarDate(wornOn)` must hold.
  - `wornOn <= vnToday(now)`, with no +1 allowance; otherwise `dateFuture`.
- If the parser returns the chosen day in the existing `value.today` (or a renamed `day`), `items.js` needs no change and `api.js` at most a rename.
- In the `onWornOn` catch, map `invalid_input` to wear-specific copy (for example "Chưa ghi được ngày này, tải lại trang rồi thử lại"). Otherwise the user sees the purchase-date message.

**4. Messages and double submits**
- `already` shows "Đã ghi nhận ngày này rồi" for the picker, even when the chosen day is today. The "today" button keeps "Đã ghi nhận hôm nay rồi".
- On success, name the date in the message, since "Lần cuối" may not change.
- The database makes a repeated +1 harmless, but the second response would replace the success message with "already". Guard with a synchronous `useRef` flag and disable the confirm button while the request is in flight.
- Guarding "Mặc hôm nay" and "−1" with the same flag is optional. A fast double "−1" sent sequentially can delete two days, but changing that goes beyond AC1.
- Keep the row open after a failure so the user can retry. A retry is safe.
- Disabling a focused button can drop focus to `body`, so restore it or use `aria-disabled`.

**5. Tests (R8)**
- `server/validate.test.ts` (near `:269`):
  - Past day, including more than 1 day back, and today are accepted.
  - Tomorrow returns `dateFuture`.
  - Invalid date and `null` are rejected.
  - `delta: -1` with `wornOn` and both fields together are rejected.
  - The Vietnam boundary at `17:00Z`.
  - Legacy `{ delta, today }` cases stay as they are.
- `server/api.db.test.ts` (near `:251`):
  - An earlier day raises the count and leaves `last_worn`.
  - A later past day moves `last_worn`.
  - The same day twice gives `already` and one row.
- `src/data/repo.http.test.ts` (near `:354`): `wearOn` sends exactly `{ delta: 1, wornOn }`, and `wear` still sends `{ delta, today }`.
- `src/lib/dates.test.ts`: `vnToday` at 00:30 Vietnam time. `vitest.config.ts:7` pins the TZ to Vietnam, so assert from a UTC instant through a pure function that does not depend on the TZ.
- `Editor.test.tsx` (near `:830`):
  - Toggle, `max` and prefill.
  - An empty or future value does not call `onWornOn`.
  - Two clicks make one call.
  - Escape closes only the row.
  - The new required prop must be added to the existing renders here and in `Editor.focus.test.tsx:25`.
- `App.test.tsx` (near `:345`): the three messages (new, already recorded, failed).
- `memoryRepo`: keep a set of worn days per item, seeded from `lastWorn`, so repeats of earlier days are detected.
- Manual: the planned Playwright check at 390px in light and dark. Also try a real iPhone and Android phone; emulation does not show their native pickers.

## Risks
- The native picker on iOS or Android may let a user choose a future day despite `max`. The JS check and the server check cover this.
- The legacy path still accepts Vietnam today +1, so "server refuses future dates" holds strictly only for `wornOn`. A device east of UTC+7 pressing "Mặc hôm nay" can record a Vietnam-future day.
- "−1" after a back-dated entry removes a different, later day (ticket open question 1). Once "Chọn ngày" exists this is easy to hit, and there is no in-app way to undo a wrong back-date while a later wear exists. Ming should see this in the plan approval.
- During a deploy or a rollback, a new client on the old server cannot back-date. It fails without writing anything.

## Open questions
1. Should "Mặc hôm nay" switch from the device date to the Vietnam date (`repo.http.ts:117`)? It would be identical for users in Vietnam and consistent with the picker, and the server already accepts it. AC1 says "keep current behaviour" while the Vietnam-date AC says today follows Vietnam. I lean towards switching; Ming or the planner should decide.
2. What should the back-dated success message say? The ticket defines only the duplicate one. My suggestion is "Đã ghi nhận mặc ngày dd/mm/yyyy".
3. Should the picker allow days before the item's purchase date? The default is yes, in line with "no limit in the past".
