# Consult — ux-architect (F-706.6)

## Findings
- Header already has 3 icon buttons: theme, AI settings (`Icon "ai"`, label "Cài đặt"), sign-out (`src/features/layout/Header.tsx:36-49`). `onSettings` is optional and gated by prop presence, so an owner-only `onAdmin?` prop fits the same pattern.
- `App.tsx` holds modal flags as local state (`:80-88`) and renders modals at `:328-336`. There is no role or `/api/auth/me` read anywhere in `src/` (grep found nothing). Notes `ai-stylist-notes.md:71` confirm this. The owner flag needs a small new data client (for example `src/data/adminClient.ts`) via `createAuthedFetch`, the same shape as `src/data/aiSettings.ts:33-97`.
- `AiSettingsModal` (`src/features/settings/AiSettingsModal.tsx`) is the pattern to copy:
  - It has a `Load = loading | ready | {error, code}` state (`:22`) with retry (`:139-145`).
  - It has a status banner using `role=status/alert` (`:210-217`).
  - It has a destructive `Confirm` (`:240-252`).
  - The key input is `type=password`, `autoComplete=new-password`, and revealed only on click, with autofill rejection (`:28-34`, `:183-198`).
  - The saved key shows only a hint (`:204-206`).
  - The footer uses `.modal-footer` (`index.css:744`).
- Reusable components: `Modal` (`wide` prop, Escape stack, `src/components/Modal.tsx`), `Btn`, `Field`, `Confirm`, `Empty`, `Skeleton`, `Toast`, `Icon`.
- Styles: tokens `--bg --surface --text --muted --border --green --soft --danger` in light and dark (`index.css:5-26`, and a second theme set around `:1359-1381`). Classes `.ai-settings-body/hint/status/error` are at `index.css:2483-2506`. `.modal-wide` has mobile overrides at `:1285`, `:2368` and `:2704`. Dark mode works by the `.dark` class, so tokens are enough and no hardcoded colours are needed.
- Copy: one file per feature (R6). `src/features/settings/copy.ts` has `SETTINGS_COPY` plus `AI_ERRORS` and `aiErrorMessage`. `AI_ERRORS` already has `ai_cap_reached`, `credits_exhausted`, `welcome_pending`. Admin copy should go in a new `src/features/admin/copy.ts`, and any new error codes (for example `forbidden_owner`) go in both mirrors (`notes:72`).
- F-706 AC (`feature-list.md:299-318`): welcome 300 credits and monthly grants, cap $20, months follow UTC+7 (OQ-4), owner uses credits like anyone (OQ-3). Sticker prices run about $0.04 each, so 10 credits is about $0.04 (an inference from the 30 stickers = $1.20 line, `:290`). Welcome credits are approved per new account (D53).

## Recommendations

**Entry point**
- Put a second header icon button, shown only when `isOwner`, with aria-label "Quản trị AI". Use a new `Icon` name, or reuse a shield/key icon if one exists. Place it next to the AI settings button.
- Do not hide it inside `AiSettingsModal`. That modal is for everyone and F-706.7 will rewrite it (the BYOK form is retired).
- `App.tsx` stays at wiring only: one `adminOpen` state, one `isOwner` value from a hook, and the `<AdminModal client={adminClient} …/>` line. This respects the hotspot note in the ticket.
- Owner detection: a `useIsOwner(client)` hook calling `GET /api/auth/me`. Default to `false` while loading or on error, so the button never flashes for non-owners. The server enforces access; every admin call can still return 403, which the UI must handle by showing "Không có quyền" and not crashing.
- Gate note: reading the role may touch `src/features/auth/**` (High). Prefer a new file under `src/data/` or `src/features/admin/` and avoid editing auth files, so the High tier is not triggered. Ask Ming only if `/auth/me` is unavailable.

**Container and layout**
- Use a `Modal wide` titled "Quản trị AI", with eyebrow "CHỦ SỞ HỮU". The app has no router, and a modal matches every other feature.
- Single scrolling column of cards; no tabs. This is better at 390px, and the screen has only 5 short sections.
- Keep the header with a close button sticky. Put actions inside each section (not one global footer), because each section saves independently.

**Section order** (most critical and most frequent first)
1. Chi tiêu tháng này: a progress bar `$X.XX / $20.00`, a percent, and the month label (UTC+7). Text colour changes at 80% and 100%. Show "AI đang tạm tắt" at the cap, using the same wording as `ai_cap_reached`. Use `role=progressbar` with aria-valuenow.
2. Chờ duyệt credit chào mừng: list of accounts, each row with an identifier (email, or short id if email is unavailable), signup date, and an "Duyệt" button. Add "Duyệt tất cả" only if the API supports it; otherwise skip it.
3. Cộng credit thủ công: account selector or id field, an amount (integer), an optional note, and an "Cộng credit" button.
4. Cài đặt tặng credit: welcome amount (default 300), monthly amount, with "Lưu".
5. Khoá AI dùng chung: per provider (Claude, Gemini) a row with status ("Đang dùng" or "Chưa có key"), hint, and the actions "Đặt key / Thay key", "Kiểm tra".
Rationale: sections 1 and 2 are what the owner opens the screen for. Key setup is rare, so it goes last, but it is also the first-time setup path, so on an empty state (no key) show a top banner "Chưa có key AI dùng chung" that scrolls to section 5.

**Flows**
- Set/replace key:
  - Button reveals the same masked input as `AiSettingsModal` (reuse the autofill guard; consider extracting it into a shared helper rather than copying, but that touches `AiSettingsModal` and is a follow-up, R7).
  - Save sends the key and returns only a hint, shown as "Đã lưu: …abcd". Clear the input state immediately after the save call, in both success and failure. Never put the key in a toast, a log or an error message.
  - Saving a key does not activate it for users until F-706.4 (inactive until cutover); show a one-line note: "Key chỉ có hiệu lực sau khi bật chế độ credit".
  - Replace needs a confirm ("Thay key cho Claude? Key cũ sẽ bị ghi đè.") since it is destructive. Test is a non-destructive action with no confirm; give it a spinner and disable all other buttons while it runs. Show the result inline in that provider's row ("Key hoạt động" or "Kiểm tra thất bại: …"), reusing `testOk`/`testFailed`.
- Add credits: validate the amount client-side (positive integer, upper bound, such as 10,000, agreed with the API). Always confirm because credits are money-like and the action cannot be undone: "Cộng 300 credit cho <tài khoản>?". After success: toast, clear the form, refresh the spend and balance if shown. Prevent double-submit with a `busy` flag (`savingRef` style as in `App.tsx:102-110`). If the API accepts an idempotency key, generate one per form submit.
- Approve: single tap with a lightweight confirm ("Duyệt 300 credit chào mừng cho <tài khoản>?"), because the approval spends the cap. On success the row disappears optimistically and returns on failure with an error; add a per-row busy state. Confirm is cheap, so keep it.
- Grants: save disabled until the value changes; confirm only if the values change by large factors (optional); otherwise a toast is enough. A changed grant only affects future grants, not existing balances; say so in the hint text.

**States**
- Loading: `Skeleton` per card (not one global "Đang tải…"), so sections can load independently, with a failure in one not blocking the others. Use `Promise.allSettled` or separate hooks per section.
- Error: per-section `role=alert` with "Thử lại", using the `ai-settings-error` styling. 403: "Chỉ chủ sở hữu mới xem được" and close the modal. 401 uses the existing `unauthorized` copy.
- Empty: pending list shows `Empty` "Không có tài khoản nào đang chờ duyệt". Key row: "Chưa có key". Spend at $0: bar empty, "Chưa phát sinh chi phí tháng này".
- Partial or stale: a "Làm mới" button on spend and pending sections (the data changes while the screen is open); refetch on open and after each mutation.

**Vietnamese copy suggestions** (all in `src/features/admin/copy.ts`)
- Title "Quản trị AI"; eyebrow "CHỦ SỞ HỮU"
- "Chi tiêu tháng này", "Đã dùng $X / $20", "Đã chạm giới hạn, AI tạm tắt đến hết tháng"
- "Chờ duyệt credit chào mừng", "Duyệt", "Đã duyệt", "Không có tài khoản nào đang chờ duyệt"
- "Cộng credit thủ công", "Số credit", "Ghi chú (không bắt buộc)", "Cộng credit"
- "Cấp credit tự động", "Credit chào mừng", "Credit hằng tháng", "Chỉ áp dụng cho lần cấp sau"
- "Khoá AI dùng chung", "Đặt key", "Thay key", "Kiểm tra", "Đã lưu: {hint}", "Key không được hiển thị lại sau khi lưu"
- Errors: "Không có quyền", "Không tải được, thử lại"

**390px and dark mode (R9)**
- Single column; rows wrap to two lines (identifier above, action below); touch targets at least 44px; no fixed widths and no horizontal scroll in the pending list (truncate with ellipsis, full value in `title`).
- Number inputs use `inputMode="numeric"`. Use the `.modal-wide` mobile override at `index.css:1285/2368/2704` as the starting point and check that the sticky header does not hide content behind the keyboard.
- Use only tokens (`--surface`, `--border`, `--danger`, `--green`, `--muted`); the progress bar track uses `--soft` and the fill `--green`, with `--danger` at 100%. Do not rely on colour alone; add text for the percent.
- The one-off Playwright check (D42) should screenshot at 390px in light and dark, in each of the loading, error and populated states.

**Tests** (feature plan + unit)
- Fake `AdminClient` (like `AiSettingsModal.test.tsx`): non-owner sees no button (and App test shows no "Quản trị AI"); each section in loading/error/empty/populated; confirm gating on replace/add/approve; double-click on approve calls the client once; the key is cleared from state after save and never appears in the DOM (assert the container text does not contain it).

## Risks
- Owner detection depends on `/api/auth/me` returning a role (not verified in this consult; the F-706.5 server routes are not present yet, so exact payloads are unknown). The UI check is only cosmetic; the server must be the authority.
- High path: touching `src/features/auth/**` for the role needs Ming's approval at the plan gate. Avoiding it is feasible, as described above.
- `App.tsx` and `AiSettingsModal` are shared with F-706.7 (merge conflicts). Keep the App diff to about 6 lines and put the owner hook in the admin feature.
- Key leakage: the pasted key sits in React state and the DOM; clear it after save and avoid logging. Password managers can autofill; reuse the existing guard.
- A mistaken approval or credit add is irreversible without a reverse-entry feature; confirms mitigate that, but an undo or negative adjustment is not in scope.
- Spend numbers include estimates for failed calls (`feature-list.md:311`), so the displayed figure can exceed the provider bill; label it "ước tính".
- Month boundary is UTC+7 while the provider bills in a different month; label the month range on the meter.
- Grants changes apply lazily to new grants only; the copy needs to be clear to avoid the owner expecting retroactive effects.

## Open questions
1. Exact response shapes from F-706.3 and F-706.5 (provider list, key hint, pending-account fields such as email vs. id, spend as USD or micro-units, pagination of the pending list, batch approve, the idempotency key support). Does `GET /api/auth/me` return `{role}` or `{isOwner}`?
2. Can the owner look up an account by email for manual credits, or only pick from known accounts? Need a user list endpoint or an id/email text field with a validation error ("Không tìm thấy tài khoản").
3. Is "Duyệt" also expected to have a "Từ chối" action? The ticket lists only approve.
4. Per-provider key: is a single active provider selected (and by whom), or are both keys active? This changes whether a "Dùng provider này" control is needed.
5. Does the owner need to see per-account credit balance or the ledger history? The ticket does not say; recommend no for v1 (follow-up list, R7).
6. Should the admin button be hidden from sight in the UI for the owner at 390px if the header is crowded (4 icons plus buttons)? Fallback: an overflow menu, a separate decision.

Key files: `/home/user/TuDoCuaTui/src/App.tsx` (:87, :129-138, :328-336), `/home/user/TuDoCuaTui/src/features/layout/Header.tsx` (:40-44), `/home/user/TuDoCuaTui/src/features/settings/AiSettingsModal.tsx`, `/home/user/TuDoCuaTui/src/features/settings/copy.ts`, `/home/user/TuDoCuaTui/src/data/aiSettings.ts`, `/home/user/TuDoCuaTui/src/index.css` (:5-26, :2483-2506), `/home/user/TuDoCuaTui/docs/feature-list.md` (:299-318), `/home/user/TuDoCuaTui/docs/ai-stylist-notes.md` (:71-72).
