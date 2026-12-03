Status: READY

# Plan — F-706.6.2: Owner admin screen — grant settings, welcome approvals and manual credits

## Scope summary
- `docs/feature-list.md` E7 → F-706:
  - line 288: "The admin can adjust the grant numbers and add credits manually."
  - line 305: "**F-706.6 Admin screen:** UI for F-706.3 and F-706.5, including the list of accounts waiting for welcome-credit approval."
- `work/decisions.md` D53: "the admin can change the grant numbers and add credits. **Existing accounts get the 300 welcome credits once; accounts that join later get theirs only after the admin approves them**"; "Welcome and manual credits never expire".
- D50: "**no admin role**, `TUDO_OWNER_SUB` stays the only special user" (no users table, so no email in the pending list).
- Ticket scope: the grant settings section, the welcome-approval section (ids plus signup date, no email, `already_approved` counts as success), manual credits with "one `requestKey` per form attempt, reused on retry", and extending the F-706.6 admin client and modal (R1).
- Defaults Ming approved with M-52 (ticket, Technical notes): pick the manual-credit target with a UUID field, a "Tài khoản của tôi" shortcut (`me().id`) and a "Cộng credit" action on each pending row; approve by id with the signup date, no email.

**Server contracts I checked on `main`** (`server/ai/adminCreditRoutes.js`, `adminValidate.js`, `creditAdmin.js`, `server/README.md:61-65`):
- `GET /api/admin/credits/settings` returns 200 `{welcomeAmount, monthlyAmount, updatedAt}` (`creditAdmin.js:28-42`).
- `PUT /api/admin/credits/settings`:
  - The body must be exactly `{welcomeAmount, monthlyAmount}`, both integers 1..100000 (`adminValidate.js:5,20-33`).
  - It returns 200 with the same shape as the GET.
  - A bad body is 400 `invalid_input` `{field, reason}` (`adminCreditRoutes.js:69-73`).
  - The request needs `Content-Type: application/json`, otherwise the server answers 415 (`server/http.js:67-70`). `call()` already sends that header when there is a body.
- `GET /api/admin/credits/pending` returns 200 `{accounts: [{userId, amount, createdAt}]}`, oldest first, at most 200 rows (`creditAdmin.js:66-83`). **Each row carries its own welcome `amount`**, so the approve confirm takes the amount from the row, not from settings.
- `POST /api/admin/credits/pending/:userId/approve`:
  - **No body.** The handler never reads one (`adminCreditRoutes.js:87-105`; README: "No body"; the server test posts without a body, `adminCreditRoutes.test.ts:174`).
  - It returns 200 `{status: "approved"|"already_approved", userId, amount, approvedAt}`.
  - Errors: 404 `not_found`; 400 `invalid_input` `{field:"userId", reason:"idInvalid"}`.
- `POST /api/admin/credits/users/:userId/grants`:
  - The body must be exactly `{amount, requestKey}`. `amount` is 1..100000 and `requestKey` matches `^[A-Za-z0-9_-]{1,128}$` (`adminValidate.js:6,36-45`), so `crypto.randomUUID()` fits.
  - It returns 201 `{grant:{id,userId,amount,createdAt}}`, or 200 `{grant, replay:true}` when the same key and amount come again.
  - Errors: 404 `unknown_user` (the user has no ledger row yet); 409 `grant_key_mismatch` (same key, different amount; `creditAdmin.js:154-156`).
- User id in the path:
  - It must be a canonical lowercase UUID and not the nil UUID (`adminValidate.js:7,48-51`, `server/user.js:14-17`).
  - Every route answers 403 `forbidden` to non-owners (`adminCreditRoutes.js:39-42`). A DB failure is 503 `db_unavailable`, which is already in the shared list (`src/shared/ai/errors.ts:12`).
- `invalid_input`, `unknown_user` and `grant_key_mismatch` are **not** in `AI_ERROR_STATUS`. `call()` maps unknown codes to `internal` (`src/data/aiAdmin.ts:91-95`). `src/shared/ai/errors.ts` stays untouched because `server/ai/parity.test.ts` mirrors it.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | The owner can change grants, add credits and approve accounts waiting for welcome credits from the screen (F-706.6 AC 3). | `AdminModal.test.tsx` › "grant settings: loads, validates, saves both fields", "pending: approve after confirm removes the row", "credits: add after confirm shows the granted amount", "pending row 'Cộng credit' prefills the credit form without sending", "'Tài khoản của tôi' fills me().id". `aiAdmin.test.ts` covers paths, methods and exact bodies for the 5 new methods. |
| 2 | Add credits and approve ask for confirmation; a double tap sends one request; a retry reuses the same `requestKey`. | `AdminModal.test.tsx` › "approve and add credits make no call before Confirm; Cancel makes no call", "a double click on Confirm/Save sends one request", "retry after a network error reuses the requestKey", "a new requestKey after success and after editing amount or target", "grant_key_mismatch mints a new key". `credits.test.ts` › `newRequestKey` matches the server key regex. |
| 3 | Server errors (`invalid_input`, `not_found`, `unknown_user`, `grant_key_mismatch`, `forbidden`) show Vietnamese messages; one failing section does not blank the others. | `copy.test.ts` (every code in `ADMIN_ERROR_CODES` has copy; the three new codes are listed). `aiAdmin.test.ts` › "maps invalid_input, unknown_user and grant_key_mismatch (no longer internal)". `AdminModal.test.tsx` › "settings and pending fail independently: the other sections stay rendered", "forbidden: no Retry in the new sections", "approve not_found shows the 'no longer pending' copy and reloads", "unknown_user shows its copy". |
| 4 | Works at 390px and in dark mode (R9; one-off Playwright check, D42); copy in `src/features/admin/copy.ts` (R6). | The impl-log records the one-off Playwright run (not committed). Setup: `pnpm dev`, `page.route` stubs for `/healthz` and `/api/**`, viewport 390x844, light and dark. States captured: loading, error (one section 500, one 403), empty pending, populated pending with 2 rows, credit form with a validation error, and the open Confirm. Checks: no horizontal overflow, `.admin-btn` min height 44px. The reviewer also greps `src/features/admin/*.tsx` (non-test files) and finds no Vietnamese literals. |
| 5 | All checks pass (format, typecheck, test, build). | `pnpm format:check && pnpm typecheck && pnpm test && pnpm build` |

## Ming verification after merge
- On production, as the owner:
  - Open "Quản trị AI" and approve a real pending account. Confirm it leaves the list and that its balance gets the welcome amount.
  - Add a small manual credit to "Tài khoản của tôi" and confirm the balance rises once.
  - Change the monthly amount and change it back. The "Chỉ áp dụng cho lần cấp sau" hint is shown.
- On a phone: the 5-section modal scrolls, and the iOS keyboard does not hide the amount input.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/data/aiAdmin.ts` | modify | Extend `ADMIN_ERROR_CODES` (`:9`) with `invalid_input`, `unknown_user` and `grant_key_mismatch`. Add the types `AdminGrantSettings`, `AdminPendingAccount`, `AdminApproveResult` and `AdminGrantResult`. Add the methods `getGrantSettings`, `putGrantSettings`, `listPending`, `approvePending` and `addCredits` to `AiAdminClient` (`:43-50`) and to the returned object (`:104-156`), with strict response validation. Add a `userPath()` guard like `keyPath` (`:99-102`). | no |
| `src/data/aiAdmin.test.ts` | modify | Paths, methods, exact bodies, no body on approve, response validation, the new error codes, and refusing a bad user id without calling fetch | no |
| `src/features/admin/credits.ts` | new | Pure helpers: `parseAmount(raw)`, `normalizeUserId(raw)`, `newRequestKey()`, `shortId(id)`, `MAX_AMOUNT` | no |
| `src/features/admin/credits.test.ts` | new | Unit tests for the helpers (R8) | no |
| `src/features/admin/format.ts` | modify | Add `dateLabel(iso)`: an ISO timestamp becomes `DD/MM/YYYY` in UTC+7. An invalid input returns `""`. | no |
| `src/features/admin/format.test.ts` | modify | `dateLabel` cases, including the UTC/UTC+7 day boundary | no |
| `src/features/admin/sectionState.tsx` | new | Shared pieces for the 3 new sections: `SectionLoad<T>` type, `loadError(e)`, `messageOf(e)`, a `<LoadError load onRetry>` banner (no Retry on `forbidden`) and a `useSingleFlight()` hook (a busy ref plus state, like `KeysSection.tsx:34-35,51-63`). KeysSection and SpendSection are **not** refactored (R7). | no |
| `src/features/admin/GrantSettingsSection.tsx` | new | Two numeric inputs. Save is enabled only when both values are valid and changed. One PUT with both fields. Status line after the save. | no |
| `src/features/admin/PendingSection.tsx` | new | Load, empty state, rows with a short id, the signup date and the row amount. "Duyệt" opens a Confirm and then approves (single flight). A row is removed only after success. "Cộng credit" calls `onAddCredits(userId)`. | no |
| `src/features/admin/CreditsSection.tsx` | new | UUID input, "Tài khoản của tôi" chip (lazy `client.me()`), amount input, Confirm, then `addCredits`. Manages the per-attempt `requestKey`. Accepts a `prefill` prop. | no |
| `src/features/admin/AdminModal.tsx` | modify | Section order: Spend, Pending, Credits, GrantSettings, Keys. Holds the `prefill` state (`{userId, nonce}`) passed from Pending to Credits. | no |
| `src/features/admin/AdminModal.test.tsx` | modify | Extend `fake()` (`:17-26`) with defaults for the 5 new methods so existing tests keep passing. Add the tests listed below. | no |
| `src/features/admin/copy.ts` | modify | Add `ADMIN_COPY.pending`, `.credits` and `.grants` groups, plus `ADMIN_ERRORS` entries for the 3 new codes (the exhaustive `Record` at `:52` forces them) | no |
| `src/features/admin/copy.test.ts` | modify | Assert that the 3 new codes have their own copy, not the generic fallback | no |
| `src/index.css` | modify | Append about 6 classes after `:3194`: `.admin-field`, `.admin-field-row`, `.admin-id` (monospace, ellipsis), `.admin-confirm-id` (`overflow-wrap:anywhere`), `.admin-chip`, `.admin-hint`. Theme tokens only (`--border`, `--surface`, `--muted`, `--danger`, `--soft`). Rows reuse `.admin-key-row/-info/-actions/-status/-error`. | no |

No file matches a High path (`supabase/migrations/**`, `src/features/auth/**`, deploy config). `src/App.tsx` does not change: `AdminModal` keeps its `{client, onClose}` signature.

## Data model / migration
None.

## API contract
No endpoint changes. This ticket consumes these existing endpoints:

| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/admin/credits/settings` | none | `{welcomeAmount, monthlyAmount, updatedAt}` | 200, 403, 503 | owner |
| PUT | `/api/admin/credits/settings` | exactly `{welcomeAmount, monthlyAmount}` (int 1..100000) | same as the GET | 200, 400 `invalid_input`, 403, 503 | owner |
| GET | `/api/admin/credits/pending` | none | `{accounts:[{userId, amount, createdAt}]}` (≤200, oldest first) | 200, 403, 503 | owner |
| POST | `/api/admin/credits/pending/:userId/approve` | **no body** | `{status:"approved"\|"already_approved", userId, amount, approvedAt}` | 200, 400 `invalid_input`, 404 `not_found`, 403, 503 | owner |
| POST | `/api/admin/credits/users/:userId/grants` | exactly `{amount, requestKey}` | 201 `{grant}` / 200 `{grant, replay:true}` | 400 `invalid_input`, 404 `unknown_user`, 409 `grant_key_mismatch`, 403, 503 | owner |

Client method signatures to add to `AiAdminClient`:
```ts
getGrantSettings(): Promise<AdminGrantSettings>;            // {welcomeAmount, monthlyAmount, updatedAt}
putGrantSettings(s: { welcomeAmount: number; monthlyAmount: number }): Promise<AdminGrantSettings>;
listPending(): Promise<AdminPendingAccount[]>;              // {userId, amount, createdAt}[]
approvePending(userId: string): Promise<AdminApproveResult>; // {status: "approved" | "already_approved", amount}
addCredits(userId: string, amount: number, requestKey: string): Promise<AdminGrantResult>; // {amount, replay}
```
- `approvePending` calls `call("POST", userPath(...) + "/approve")` with no body argument, so it sends neither a `Content-Type` nor a body.
- `userPath(id)` throws `AiAdminError(400, "invalid_input")` without calling fetch unless `id` matches `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$` and is not the nil UUID. It builds `/admin/credits/pending/${id}` or `/admin/credits/users/${id}`.
- Validators reuse `isObj`, `isInt` and `bad()`. An unexpected shape is `internal`. Every int field must be an integer, and `status` must be one of the two values.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `aiAdmin.test.ts` › "getGrantSettings GETs /api/admin/credits/settings and validates ints" | path, shape, rejects `1.5` |
| `aiAdmin.test.ts` › "putGrantSettings PUTs exactly {welcomeAmount, monthlyAmount}" | exact body, `Content-Type: application/json` |
| `aiAdmin.test.ts` › "listPending GETs /api/admin/credits/pending and rejects malformed rows" | path, `accounts` array, bad row → `internal` |
| `aiAdmin.test.ts` › "approvePending POSTs with no body and accepts approved and already_approved" | `init.body === undefined`, no Content-Type, unknown status → `internal` |
| `aiAdmin.test.ts` › "addCredits POSTs exactly {amount, requestKey}; 201 and 200 replay both resolve" | body, `replay` flag |
| `aiAdmin.test.ts` › "approvePending/addCredits refuse a non-canonical or nil user id without calling fetch" | uppercase, `../x`, nil UUID → `invalid_input`, fetch not called |
| `aiAdmin.test.ts` › "maps invalid_input, unknown_user and grant_key_mismatch" | the three codes keep their names and statuses |
| `credits.test.ts` › `parseAmount` | `"300"`→300, `" 40 "`→40, rejects `""`, `"0"`, `"100001"`, `"1.5"`, `"1e3"`, `"+1"`, `"-5"`, `"０１"` (full-width), `"12a"`; `"100000"` ok |
| `credits.test.ts` › `normalizeUserId` | trims and lowercases pasted input; rejects nil, a short value, missing hyphens, and an empty string |
| `credits.test.ts` › `newRequestKey` | matches `^[A-Za-z0-9_-]{1,128}$`; two calls differ |
| `credits.test.ts` › `shortId` | first 8 characters + "…"; a short input is returned unchanged |
| `format.test.ts` › `dateLabel` | `2026-11-27T17:30:00Z` → `28/11/2026` (UTC+7 boundary); invalid → `""` |
| `AdminModal.test.tsx` › "settings and pending fail independently: the other sections stay rendered" | AC3 isolation (pending 500 with Retry; settings, credit form and keys still rendered) |
| `AdminModal.test.tsx` › "forbidden in the new sections shows the owner-only message and no Retry" | AC3 |
| `AdminModal.test.tsx` › "grant settings: loads, validates, saves both fields" | Save disabled while unchanged or `0`/`100001`/empty; one PUT with both fields; success status; the baseline resets |
| `AdminModal.test.tsx` › "grant settings: invalid_input from the server shows its copy" | AC3 |
| `AdminModal.test.tsx` › "pending: empty state" | `COPY.pending.empty` |
| `AdminModal.test.tsx` › "pending: approve after confirm removes the row; cancel makes no call" | AC1, AC2; the confirm names the row amount |
| `AdminModal.test.tsx` › "pending: already_approved counts as success" | row removed, `COPY.pending.approved` status |
| `AdminModal.test.tsx` › "pending: a double click on Confirm sends one approve" | AC2 (deferred promise, called once, other row buttons disabled) |
| `AdminModal.test.tsx` › "pending: not_found shows the 'no longer pending' copy and reloads" | AC3; `listPending` called twice |
| `AdminModal.test.tsx` › "pending row 'Cộng credit' prefills the credit form without sending" | `addCredits` not called; UUID input value equals the row id |
| `AdminModal.test.tsx` › "'Tài khoản của tôi' fills me().id" | AC1 |
| `AdminModal.test.tsx` › "credits: Add is disabled until UUID and amount are valid" | client-side validation, no call |
| `AdminModal.test.tsx` › "credits: add after confirm shows the granted amount; cancel makes no call" | AC1, AC2 |
| `AdminModal.test.tsx` › "credits: a double click on Confirm sends one request" | AC2 |
| `AdminModal.test.tsx` › "credits: retry after a network error reuses the requestKey" | AC2: 2nd call has the same key as the 1st |
| `AdminModal.test.tsx` › "credits: a new requestKey after success and after editing amount or target" | AC2 |
| `AdminModal.test.tsx` › "credits: grant_key_mismatch and unknown_user show their copy; mismatch mints a new key" | AC3 |
| `copy.test.ts` › "has a message for every admin and AI error code" (extended) | the three new codes map to `ADMIN_ERRORS`, not the generic fallback |

In tests, stub `crypto.randomUUID` with `vi.spyOn(crypto, "randomUUID")` returning a sequence (pattern at `src/data/repo.http.test.ts:151`), so key equality is deterministic.

## Approach
1. **Client (R1).** In `src/data/aiAdmin.ts`, extend `ADMIN_ERROR_CODES`, add the types and the 5 methods, and add `userPath`. Write `aiAdmin.test.ts` first.
2. **Pure helpers (R8).** Write `credits.ts` and `credits.test.ts`:
   - `parseAmount(raw: string): number | null` accepts trimmed `/^[0-9]+$/` within 1..100000.
   - `normalizeUserId(raw): string | null` trims, lowercases, checks the UUID regex and rejects the nil UUID.
   - `newRequestKey = () => crypto.randomUUID()`.
   - `shortId`.
   Then add `dateLabel` to `format.ts`, using a +7h offset like `src/features/import-export/csv/serialize.ts:29-37` but self-contained.
3. **Copy (R6).** Add the groups to `copy.ts`. Proposed strings (the implementer may polish wording; every string lives here):
   - `pending`:
     - `title` "Chờ duyệt credit chào mừng"
     - `empty` "Không có tài khoản nào đang chờ duyệt"
     - `signedUp(d)` "Đăng ký {d}"
     - `amount(n)` "{n} credit"
     - `approve` "Duyệt"
     - `addCredits` "Cộng credit"
     - `idLabel` "Mã tài khoản"
     - confirm: `title(id, n)` "Duyệt {n} credit chào mừng cho {id}?", `confirm` "Duyệt", `cancel` "Chưa duyệt"
     - `approved(n)` "Đã duyệt {n} credit"
     - `notFound` "Tài khoản này không còn chờ duyệt"
   - `credits`:
     - `title` "Cộng credit thủ công"
     - `userLabel` "Mã tài khoản (UUID)"
     - `userPlaceholder` "Dán mã tài khoản"
     - `mine` "Tài khoản của tôi"
     - `amountLabel` "Số credit"
     - `submit` "Cộng credit"
     - `badUser` "Mã tài khoản không hợp lệ"
     - `badAmount` "Nhập số nguyên từ 1 đến 100000"
     - `hint` "Credit cộng tay không hết hạn"
     - confirm: `title(n)` "Cộng {n} credit?", `body(id)` "Cho tài khoản {id}. Không thể hoàn tác.", `confirm` "Cộng", `cancel` "Huỷ"
     - `done(n)` "Đã cộng {n} credit"
     - `retryHint` "Chưa rõ đã cộng hay chưa. Bấm Cộng credit lần nữa để gửi lại cùng yêu cầu (không bị cộng hai lần)."
   - `grants`:
     - `title` "Cài đặt tặng credit"
     - `welcome` "Credit chào mừng"
     - `monthly` "Credit hằng tháng"
     - `hint` "Chỉ áp dụng cho lần cấp sau"
     - `save` "Lưu"
     - `saved` "Đã lưu cài đặt"
     - `badAmount` (shared with credits)
   - `ADMIN_ERRORS`:
     - `invalid_input` "Dữ liệu không hợp lệ, kiểm tra lại mã tài khoản và số credit"
     - `unknown_user` "Tài khoản này chưa có sổ credit (chưa từng đăng nhập) hoặc mã bị sai"
     - `grant_key_mismatch` "Yêu cầu trước đó khác nội dung. Bấm Cộng credit lần nữa để gửi yêu cầu mới"
4. **Shared section pieces.** Write `sectionState.tsx`. `useSingleFlight()` returns `{busy, run(fn)}`: `run` returns early while the ref is set, then sets the ref and state, awaits `fn`, and clears them in `finally`. It also tracks unmount with an `alive` ref, so `setBusy` is skipped after unmount.
5. **GrantSettingsSection.**
   - Load with `getGrantSettings`. Keep `baseline` and the two string inputs (`inputMode="numeric"`).
   - Validity comes from `parseAmount`, with an inline `.admin-key-error` per field.
   - Save runs `putGrantSettings` through single flight. On success, set the baseline from the response and show a `role=status` message. On failure, show a `role=alert` with `messageOf`.
   - No confirm: the ticket requires one only for add and approve, and settings affect future grants only.
6. **PendingSection.**
   - Load with `listPending`. Head has the title and a "Làm mới" button.
   - Each row is `.admin-key-row[data-user-id]`:
     - info: `shortId` in `.admin-id` with `title` = the full id, `signedUp(dateLabel(createdAt))` and `amount(n)`;
     - actions: "Duyệt" and "Cộng credit".
   - "Duyệt" sets `confirmFor` to the row. On Confirm, clear `confirmFor` first, then `run(approvePending)`.
   - Outcomes:
     - success (either status): remove the row and show `approved(amount)`;
     - `not_found`: show `pending.notFound` and refetch quietly;
     - any other error: show `messageOf` and keep the row.
   - Row buttons are disabled while `busy`.
7. **CreditsSection** (props `{client, prefill}`).
   - Holds the `userRaw` and `amountRaw` strings, plus `keyRef = useRef<string | null>(null)`.
   - Any `onChange` of either field, and any applied `prefill`, sets `keyRef.current = null`.
   - Submit (enabled when `normalizeUserId` and `parseAmount` pass) opens Confirm. The body shows the **full** UUID in `.admin-confirm-id`.
   - On Confirm: clear the confirm state; `keyRef.current ??= newRequestKey()`; then `run(() => client.addCredits(id, amount, keyRef.current))`.
   - Outcomes:
     - success (201 or replay): `done(amount)`, set `keyRef = null`, clear the amount, keep the UUID;
     - `grant_key_mismatch`: set `keyRef = null` and show its copy;
     - `network`, `internal`, `db_unavailable` or `unauthorized`: keep the key and show `messageOf` + `retryHint`;
     - other errors (`unknown_user`, `invalid_input`, `forbidden`): keep the key (harmless, nothing was stored) and show `messageOf`.
   - The "Tài khoản của tôi" chip calls `client.me()` on click, sets `userRaw` and resets the key. A failure shows `messageOf`.
   - A `useEffect` on `prefill.nonce` sets `userRaw`, resets the key, focuses the amount input and calls `scrollIntoView?.({block:"nearest"})` (optional call because jsdom has no `scrollIntoView`).
   - UUID input attributes: `autoCapitalize="off"`, `autoComplete="off"`, `spellCheck={false}`, `.admin-id` font.
8. **AdminModal.** `const [prefill, setPrefill] = useState<{userId: string; nonce: number} | null>(null)`. Render `<PendingSection client onAddCredits={(id) => setPrefill(p => ({userId: id, nonce: (p?.nonce ?? 0) + 1}))}/>` and `<CreditsSection client prefill={prefill}/>` in the order from the Files table.
9. **CSS (R9).** Append the classes. No fixed widths. Inputs are `width:100%` inside `.admin-field`. The two row buttons wrap under the info via the existing `.admin-key-row` flex-wrap.
10. **Tests.** Extend `fake()` and add the component tests, then run the checks. Run the one-off Playwright check (D42) and record it in impl-log.

Rules:
- R1: steps 1 and 7; components only call `client.*`.
- R6: step 3, with no literals in `.tsx`.
- R7: Keys and Spend are untouched; anything else goes to follow-ups.
- R8: steps 1 and 2 have unit tests.
- R9: step 9 plus the Playwright check.
- R3 and R4: not affected.
- R2: no migration.

## Specialist input used
- frontend-developer:
  - adopted:
    - extend `ADMIN_ERROR_CODES` rather than `src/shared/ai/errors.ts` (parity test);
    - client methods with strict validators and a pre-fetch UUID guard;
    - one section file per area, each with its own load state;
    - `useSingleFlight`, without touching Keys;
    - the requestKey ref lifecycle;
    - `credits.ts` helpers plus a date helper;
    - extend `fake()` with defaults;
    - lazy `me()` on click (`useIsOwner` returns only a boolean, `useIsOwner.ts:6-18`).
  - Open question on the approve body: resolved as **no body** (verified).
  - Changed: regenerate the key on success, on an edit and on `grant_key_mismatch` only, not after `unknown_user`/`invalid_input`. Keeping the key there is harmless (nothing was stored), and the rule stays simpler.
  - Rejected: per-field `invalid_input` copy (the client validates first, so one message is enough).
- ux-architect:
  - adopted:
    - the section order (Spend, Pending, Credits, Settings, Keys);
    - row layout with a short id plus `title`, the signup date, and the two actions reusing `.admin-key-*`;
    - "Cộng credit" on a row only prefills and focuses the form;
    - the full UUID in the add confirm;
    - no confirm for settings, Save disabled until valid and changed, and the "future grants only" hint;
    - the contextual `not_found` copy plus a refetch;
    - copy for `grant_key_mismatch`;
    - a token-only CSS addition;
    - the Playwright state list.
  - Changed: the approve confirm amount comes from the pending row's own `amount` (the server returns it), not from the settings GET, so Pending does not depend on Settings loading.
  - Changed: one single-flight per section instead of a per-row ref. While one approve is in flight, every row button is disabled, so neither a double tap nor two rows can race.
  - Not adopted: refactoring KeysSection onto `sectionState` (R7).

## Assumptions
- **requestKey across modal close.** The key lives in CreditsSection, so closing the modal after an uncertain failure (network or 5xx) drops it. A new attempt after reopening could then double-credit if the first request actually landed. Mitigation in this slice: the `retryHint` copy tells the owner to press again *before* closing. A sturdier store (for example sessionStorage) is a follow-up. This is acceptable for an owner-only tool with small amounts.
- `unknown_user` also covers a valid-looking but mistyped UUID. The copy names both causes.
- The approve confirm uses the row's stored `amount`. The server keeps that amount on approve (`creditAdmin.js:86`), so it is what the user will get.
- Manual grant bounds are 1..100000, the same as the server `MAX_AMOUNT`. Negative adjustments stay out of scope.
- The pending list cap of 200 is shown as returned, with no pagination (the server has none).
- Hotspots: `src/features/admin/**` and `src/index.css`. No other ticket is in `IN_PROGRESS`, `REVIEW` or `DONE` on these files (`work/backlog.md`). F-707.4 (PLANNING, UI) may also append to `src/index.css`. Expect a trivial rebase if it lands first. Append only at the end of the `.admin-*` block (after `index.css:3194`).
- Follow-ups (not in this diff): email in the pending list (needs a server change), persisting the requestKey across modal close, ledger history, and moving KeysSection/SpendSection onto `sectionState.tsx`.

## Blocking questions
None.

## Split proposal
None. The estimate is about 550 lines of product code (client +70, helpers 35, sectionState 40, three sections about 330, copy +60, CSS +40, modal +15) plus about 400 lines of tests. That is above the ~400 guide. I keep it as one slice because:
- it is already the result of the F-706.6 split Ming approved (M-52);
- the "Cộng credit" row action couples Pending and Credits.

Fallback if the implementation exceeds ~700 product lines:
- **F-706.6.2a**: client, helpers, copy, `sectionState`, GrantSettings and Pending, without the row action.
- **F-706.6.2b**: the Credits form, the row action and "Tài khoản của tôi".

Record the fallback as a split in impl-log rather than growing the diff.
