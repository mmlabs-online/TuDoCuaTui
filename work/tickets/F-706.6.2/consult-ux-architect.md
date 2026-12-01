# Consult — ux-architect (F-706.6.2)

## Findings
- AdminModal renders `<SpendSection/>` then `<KeysSection/>` inside `.admin-body` (`src/features/admin/AdminModal.tsx:20-23`). It is a single grid column with 16px gap (`index.css:3095`). Each section is a bordered `.admin-section` card with `.admin-section-head`, and buttons use `.admin-btn` (min-height 44px, `index.css:3101-3122`).
- KeysSection is the template to copy:
  - `Load = loading | ready | {error, code}` (`KeysSection.tsx:10`).
  - `busyRef` guard against double taps (`:51-63`).
  - `role=alert` banner with retry, and no retry on `forbidden` (`:109-118`).
  - Per-row status as `role=status` or `role=alert` (`:194-201`).
  - `Confirm` for destructive actions (`:205-224`).
  - Loading is plain text `COPY.loading` (`:108`), not Skeleton.
- The `.admin-key-row/-info/-actions/-edit/-status` classes (`index.css:3154-3190`) already wrap to two lines at 390px and use tokens only, so dark mode comes free. New rows should reuse or generalise them instead of adding hardcoded colours.
- `ADMIN_ERROR_CODES` is only `forbidden|not_found` (`src/data/aiAdmin.ts:9`). `ADMIN_ERRORS` (`copy.ts:52-55`) falls back to `aiErrorMessage`. `unknown_user`, `grant_key_mismatch` and possibly `invalid_input` have no Vietnamese text yet. Check `AI_ERRORS` at `settings/copy.ts:34` for `invalid_input` and `already_approved` (the latter is success, not an error).
- `copy.ts` has no sections for grants, pending or manual credits yet. The "Tài khoản của tôi" shortcut needs `me().id`. `useIsOwner.ts` exists, so check whether it already exposes the id before adding a call.

## Recommendations
1. Placement (builds on the earlier consult order, now adapted to slice 1's structure). Order inside `.admin-body`:
   1. Spend
   2. Chờ duyệt (new)
   3. Cộng credit thủ công (new)
   4. Cài đặt tặng credit (new)
   5. Keys

   Spend stays first because it shows the cap. Keys stay last because they are a rare action. Each new section is its own component file (`PendingSection.tsx`, `CreditsSection.tsx`, `GrantSettingsSection.tsx`) taking `{client}` and a shared `Load` pattern. Extract `Load`, `messageOf` and the banner into a small `sectionState.tsx` rather than copying them a third time (a refactor of KeysSection only if the diff stays small, R7). Each section fetches independently, so one failure never blanks the others (AC 3). The `forbidden` case keeps its no-retry rule.
2. Pending rows:
   - Row = short id (first 8 characters, full UUID in `title`, ellipsis) above the signup date ("Đăng ký 28/11/2026"), with a "Duyệt" button and a "Cộng credit" button in `.admin-key-actions`. Reuse `format.ts` for the date.
   - "Duyệt" opens a `Confirm`: "Duyệt credit chào mừng cho tài khoản …a1b2c3d4?" with the amount named, e.g. "300 credit" from the loaded settings. Labels: "Duyệt" / "Chưa duyệt".
   - Use a per-row busy ref in addition to the section `busyRef`. Disable the row buttons while one approve is in flight, so a double tap sends one request. Treat `already_approved` as success and show "Đã duyệt". Remove the row on success, and re-fetch the list quietly afterwards.
   - Empty state: "Không có tài khoản nào đang chờ duyệt". Add a "Làm mới" button in the head.
   - "Cộng credit" on a row should not send anything. It scrolls to or focuses the manual form with the UUID prefilled. This is a shared-state lift in `AdminModal` (`target` plus a ref to the form), which keeps the form as the single path with a single confirm.
3. Manual credits form (fields: UUID, amount):
   - Fields: a UUID text input (`inputMode="text"`, `autoCapitalize="off"`, `spellCheck=false`, monospace, paste-friendly) and an amount input (`inputMode="numeric"`). Between them, a "Tài khoản của tôi" chip button that fills `me().id`.
   - Client validation: UUID regex, and an amount integer within 1–100000 (the same bound as settings; confirm the grant cap with the server). Show errors inline and disable "Cộng credit" until valid.
   - Confirm: "Cộng 300 credit cho …a1b2c3d4? Không thể hoàn tác." (the UUID prefix is also shown in full, 36 characters wrap with `overflow-wrap:anywhere`).
   - `requestKey`: generate with `crypto.randomUUID()` when the form is first edited or opened, hold it in a ref, and keep it across retries after a network or server error. Regenerate only after success, or when UUID or amount change (otherwise `grant_key_mismatch` fires). On `grant_key_mismatch`, regenerate and tell the owner to retry once; the message is "Yêu cầu trước đó khác nội dung. Thử lại để gửi mới".
   - After success: `role=status` "Đã cộng 300 credit", clear the amount (keep the UUID so the owner can add again), then refresh the pending list.
4. Grant settings: two numeric inputs "Credit chào mừng" and "Credit hằng tháng", Lưu disabled until valid and changed, a hint "Chỉ áp dụng cho lần cấp sau". No confirm is needed, since the change only affects future grants (a result `role=status` is enough). Bounds 1–100000, with an inline error. Keep the loaded values as a baseline, and reset after a save. Surface the welcome amount to the Pending confirm text.
5. Vietnamese copy to add to `ADMIN_COPY` (new `pending`, `credits`, `grants` groups) and `ADMIN_ERRORS`:
   - `invalid_input`: "Dữ liệu không hợp lệ, kiểm tra lại số credit và mã tài khoản".
   - `unknown_user`: "Không tìm thấy tài khoản với mã này".
   - `not_found`: "Không tìm thấy" is too vague for a pending approve, so use "Tài khoản này không còn chờ duyệt" there, then re-fetch.
   - `grant_key_mismatch`: as above.
   - `forbidden`: the existing text.
   - Extend `ADMIN_ERROR_CODES` and its `Record` type in `src/data/aiAdmin.ts:9`, so the exhaustive `Record` forces the copy (the same R6 mirror as the earlier consult).
6. 390px and dark (R9): single column, buttons 44px, no fixed widths. The two buttons on a pending row wrap under the id. UUID shown with ellipsis, never forcing horizontal scroll. Add only a few classes such as `.admin-field`, `.admin-pending-row`, using `--border/--surface/--muted/--danger` only. The Playwright one-off should screenshot the loading, error, empty and populated states at 390px, light and dark, and the open Confirm.
7. Tests: the fake client; confirm gating for approve and add credits; a double tap sends one call; a retry reuses the `requestKey` and a changed amount mints a new one; `already_approved` is treated as success; one section failing leaves the others rendered.

## Risks
- The shared `busyRef` in KeysSection is per section. Per-row busy state is needed in Pending, or a double tap on two rows races.
- The `requestKey` rule: reuse across changed input yields `grant_key_mismatch`, and regeneration on a timed-out request risks a double credit. Regenerate only on a success or an edit.
- A UUID pasted wrong looks plausible, and `unknown_user` is the only safety net. Show the full UUID in the confirm.
- The "Cộng credit" shortcut on a pending row bypasses the approval, so a user could get credits without a welcome approval. Label it clearly and keep it as a different, confirmed flow.
- A long modal (5 sections) on 390px scrolls inside `.admin-body`. Check that the keyboard on iOS does not hide the amount input, and that a `Confirm` over a scrolled modal stays centred.

## Open questions
1. Does `me()` already return `id` (`useIsOwner.ts`), or does the shortcut need a new call?
2. Does the server say which amount a welcome approval grants (to show in the confirm), or should the UI take it from the settings GET?
3. Is the pending list paginated or capped?
4. Is a manual grant limited to 1–100000, same as settings? Negative adjustments are not in scope.
5. Is it right that the pending-row "Cộng credit" only prefills the form (recommended), rather than sending a grant directly?

Files: /home/user/TuDoCuaTui/src/features/admin/AdminModal.tsx, /home/user/TuDoCuaTui/src/features/admin/KeysSection.tsx, /home/user/TuDoCuaTui/src/features/admin/copy.ts, /home/user/TuDoCuaTui/src/data/aiAdmin.ts, /home/user/TuDoCuaTui/src/index.css (:3095-3190).
