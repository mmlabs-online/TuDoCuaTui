Status: READY

# Plan: F-706.6 (slice 1 of 2), owner admin screen: owner wiring, shared key and monthly spend

This plan covers **slice 1** only. See `## Split proposal`. The full ticket needs roughly 900 lines of product code
plus tests, which is more than one implement/review cycle.

## Scope summary
- `docs/feature-list.md` E7 → F-706:
  - "**F-706.6 Admin screen:** UI for F-706.3 and F-706.5, including the list of accounts waiting for welcome-credit approval."
  - "**F-706.3 Shared key:** owner-only storage, replacement and test of one shared key, inactive until F-706.4." (F-706.4 is now MERGED, so the key is live.)
  - "Non-owners get 403 on every key and admin route, and no response ever contains the key or its hint for them."
  - "The admin can adjust the grant numbers and add credits manually." (slice 2)
- `work/decisions.md`:
  - D52: "The owner (`TUDO_OWNER_SUB`, the `owner` role for v1, D50) manages **one shared AI key per provider**".
  - D53: "App-wide cap $20/month counted with pessimistic per-model estimates (reservations count before the provider call; a failed call refunds the user but its estimate stays in the meter …)"; "months follow UTC+7".
  - D50: "**no admin role**, `TUDO_OWNER_SUB` stays the only special user"; "`GET /api/auth/me` returns the token identity".
- Ticket scope bullets covered by this slice: "Owner-only admin screen: shared key set/replace/test per provider (hint only), … monthly spend."; "Client wiring for the owner role (e.g. from `GET /api/auth/me`) so the entry point shows only to the owner; the server still enforces access."; "Data access through `WardrobeRepo`/`src/data/` clients only (R1)."

**Verified server contracts** (on `main`, not taken from the consults):
- `GET /api/auth/me` → `{ id: string, email: string | null, role: "owner" | "user" }` (`server/me.js:13-15`, `server/api.js:186`).
- `server/api.js:130-134`: the whole `/api/admin/*` prefix returns 403 `forbidden` for non-owners before routing. Every handler checks again (`adminRoutes.js:46-49`, `adminCreditRoutes.js:39-42`).
- `GET /api/admin/ai-keys` → `{ keys: [{ provider, keyHint, updatedAt }] }`. Only configured providers are listed. `keyHint` is already masked as `"••••" + last chars` (`appKeys.js:38-52`, `mask.js:12-14`).
- `PUT /api/admin/ai-keys/:provider`:
  - The body must be exactly `{ apiKey: string }`; anything else is 400 `bad_request` (`adminRoutes.js:22-30`).
  - Returns 200 `{ ok: true, keyHint }`.
  - Errors: 400 `invalid_provider`, 400 `invalid_key_format` (the key is trimmed and must be 20-256 printable ASCII characters, `validate.js:28-33`).
- `POST /api/admin/ai-keys/:provider/test`:
  - The body must be exactly `{}` (`validate.js:58-63`).
  - Returns 200 `{ ok: true }`.
  - Errors: 404 `not_configured`, 409 `key_unreadable`, and provider codes such as `invalid_key`, `key_forbidden` and `provider_unavailable` with their `AI_ERROR_STATUS` statuses, or 502 (`appKeys.js:140-196`).
- `DELETE /api/admin/ai-keys/:provider` exists, but the ticket does not ask for it. It is not used here (see Assumptions).
- Providers the server accepts: `APP_KEY_PROVIDERS = ["claude", "gemini", "openai"]` (`server/ai/appKeys.js:15`). The client's `AI_PROVIDERS` lists only claude and gemini (`src/shared/ai/catalog.ts:3`).
- `GET /api/admin/spend` → `{ period: "YYYY-MM" (UTC+7), capMicroUsd, spentMicroUsd, remainingMicroUsd, priceVersion }` (`spend.js:139-150`, `spendPrices.js:129-131`). The values are micro-USD integers. The cap is the server constant `MONTHLY_CAP_MICRO_USD`.
- Error body shape: `{ error: { code, requestId?, … } }`, the same envelope `src/data/aiSettings.ts:63-71` already parses.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | The admin screen and its entry point show only for the owner; a non-owner never sees them. | `useIsOwner.test.tsx`: `false` while loading, `false` for `role:"user"`, `false` on a rejected `me()` or a malformed body, `true` only for `role:"owner"`. `Header.test.tsx`: there is no "Quản trị AI" button without `onAdmin`. `App.test.tsx`: with the default stub there is no "Quản trị AI" button; with `/api/auth/me` stubbed to `role:"owner"` the button appears and opens the modal. `AdminModal.test.tsx`: a `forbidden` error shows the owner-only message and no data. |
| 2 | The owner can set, replace and test the shared key; the key is never displayed after saving, only its hint. | `AdminModal.test.tsx` key tests: set calls `putKey(provider, key)` once and then shows `Đã lưu: ••••…`. After save, success or failure, `document.body.innerHTML` does not contain the key and the input is gone or empty. Replace asks for confirmation first. Test success and failure show inline per-row messages. A double click calls the client once. `aiAdmin.test.ts`: PUT body is exactly `{apiKey}`, test body is exactly `{}`. |
| 3 | The owner can change grants, add credits and approve accounts waiting for welcome credits from the screen. | **Not in this slice**: slice 2 (see `## Split proposal`). |
| 4 | The monthly spend against $20 is shown. | `format.test.ts` (`formatUsd`, `spendPercent`, `spendLevel`, `periodLabel`). `AdminModal.test.tsx` spend tests: `$3.50 / $20.00`, the cap comes from `capMicroUsd`, `role="progressbar"` with `aria-valuenow`, a $0 empty state, and at or over the cap the "AI tạm tắt" text with the bar clamped at 100. |
| 5 | Works at 390px and in dark mode (R9; one-off Playwright check, D42); Vietnamese copy stays in one place per feature (R6). | The impl-log records a one-off Playwright run (`pnpm dev` with stubbed `/api` routes, or `page.route`) with screenshots at 390×844 in light and dark: header with the owner button (no overflow), modal loading, error and populated states, no horizontal scroll. `copy.test.ts` checks that every admin error code has a message. A grep shows no Vietnamese literals in `src/features/admin/*.tsx` outside `copy.ts`. |
| 6 | All checks pass (format, typecheck, test, build). | `pnpm format:check && pnpm typecheck && pnpm test && pnpm build` |

## Ming verification after merge
- On production, as the owner: open "Quản trị AI", set the real Gemini (and, if wanted, Claude) shared key, press "Kiểm tra" and confirm "Key hoạt động". Reopen the screen and confirm only the hint is shown.
- Signed in as a non-owner account: the header has no "Quản trị AI" button.
- The spend meter matches the expected month (UTC+7) and is plausible against the provider console.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/data/aiAdmin.ts` | new | HTTP client `createHttpAiAdmin(fetchFn, base, auth)` with `me`, `listKeys`, `putKey`, `testKey` and `spend`, plus `AiAdminError` and response-shape validation (R1; same pattern as `aiSettings.ts`) | no |
| `src/data/aiAdmin.test.ts` | new | Paths, methods, exact bodies, bearer header, error mapping and shape validation | no |
| `src/features/admin/adminProviders.ts` | new | `ADMIN_KEY_PROVIDERS = ["claude","gemini","openai"] as const` mirroring `server/ai/appKeys.js:15`, plus the `AdminKeyProvider` type and `isAdminKeyProvider` | no |
| `src/features/admin/format.ts` | new | Pure helpers: `formatUsd(micro)`, `spendPercent(spent, cap)`, `spendLevel(spent, cap)`, `periodLabel("YYYY-MM")` | no |
| `src/features/admin/format.test.ts` | new | Unit tests for the helpers | no |
| `src/features/admin/useIsOwner.ts` | new | Hook: one `me()` call on mount; fails closed | no |
| `src/features/admin/useIsOwner.test.tsx` | new | Owner and non-owner, loading, error, malformed, unmount | no |
| `src/features/admin/AdminModal.tsx` | new | `Modal wide` shell (eyebrow, title, close) with `SpendSection` then `KeysSection` | no |
| `src/features/admin/SpendSection.tsx` | new | Spend meter with its own load, error, retry and refresh state | no |
| `src/features/admin/KeysSection.tsx` | new | One row per provider: status, hint, set/replace with masked input, test | no |
| `src/features/admin/AdminModal.test.tsx` | new | Screen states and flows against a fake client | no |
| `src/features/admin/copy.ts` | new | `ADMIN_COPY`, `ADMIN_ERRORS` and `adminErrorMessage` (R6) | no |
| `src/features/admin/copy.test.ts` | new | Every error code has copy; nothing key-like or server-only appears in the copy | no |
| `src/features/layout/Header.tsx` | modify | Optional `onAdmin?` prop that renders an owner-only icon button (mirrors `onSettings`, `Header.tsx:40-44`) | no |
| `src/features/layout/Header.test.tsx` | modify | Owner button present only when `onAdmin` is passed, and it calls the handler | no |
| `src/App.tsx` | modify | Wiring only: the `aiAdmin` client memo, `useIsOwner`, `adminOpen` state, the Header prop and the modal render block (hotspot) | no |
| `src/App.test.tsx` | modify | Owner and non-owner entry-point tests. Make the existing fetch-count assertion (`App.test.tsx:123,126`) count only `/api/ai-settings` calls, because App now also calls `/api/auth/me` | no |
| `src/index.css` | modify | Append an `.admin-*` block (sections, key rows, meter) using theme tokens only, with 390px wrapping | no |

No file under `src/features/auth/**`, `server/**`, `db/migrations/**` or any other High path is touched. `src/shared/ai/errors.ts` is **not** edited, because it is mirrored by `server/ai/*.js` and enforced by `server/ai/parity.test.ts`.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `src/data/aiAdmin.test.ts` › me GETs /api/auth/me with bearer and returns {id,email,role} | AC1 contract |
| `aiAdmin.test.ts` › me rejects a body without a valid role (AiAdminError internal) | AC1 fail closed |
| `aiAdmin.test.ts` › listKeys GETs /api/admin/ai-keys and returns the keys; drops or rejects malformed entries | AC2 |
| `aiAdmin.test.ts` › putKey PUTs exactly {apiKey} to /api/admin/ai-keys/gemini and returns keyHint | AC2 |
| `aiAdmin.test.ts` › putKey/testKey refuse a provider outside ADMIN_KEY_PROVIDERS without calling fetch | AC2 path safety |
| `aiAdmin.test.ts` › testKey POSTs exactly {} to …/gemini/test and resolves on {ok:true} | AC2 |
| `aiAdmin.test.ts` › spend GETs /api/admin/spend and validates the integer micro-USD fields | AC4 |
| `aiAdmin.test.ts` › maps 403 forbidden, 404 not_configured, 400 invalid_key_format, an unknown code → internal (with requestId), a thrown fetch → network, an auth 401 → unauthorized, a non-JSON body → internal | errors |
| `src/features/admin/format.test.ts` › formatUsd: 0 → "$0.00", 3_500_000 → "$3.50", 20_000_000 → "$20.00", rounding 1_234_567 → "$1.23" | AC4 |
| `format.test.ts` › spendPercent clamps to 0..100 and handles cap 0; spendLevel ok / warn (≥80%) / full (≥100% or spent ≥ cap) | AC4 edge cases |
| `format.test.ts` › periodLabel("2026-12") → "12/2026"; a malformed period is returned unchanged | UTC+7 month label (server-computed; no client date math) |
| `src/features/admin/useIsOwner.test.tsx` › false while me() is pending; true for owner; false for user; false when me() rejects; no state update after unmount | AC1 |
| `src/features/layout/Header.test.tsx` › shows the "Quản trị AI" button only with onAdmin and calls it on click | AC1 |
| `src/App.test.tsx` › a non-owner (default stub) sees no "Quản trị AI" button | AC1 |
| `App.test.tsx` › with /api/auth/me role "owner" the button shows and opens "Quản trị AI" | AC1 wiring |
| `src/features/admin/AdminModal.test.tsx` › spend and keys sections load independently: one failing shows its alert + "Thử lại" while the other renders | partial failure |
| `AdminModal.test.tsx` › forbidden from a section shows the owner-only message and no retry | AC1 server enforcement |
| `AdminModal.test.tsx` › key rows: configured provider shows "Đã lưu: ••••abcd"; unconfigured shows "Chưa có key" and Test is disabled | AC2 |
| `AdminModal.test.tsx` › set key (no existing key): putKey called once with the trimmed key; hint shown; key absent from document.body.innerHTML; input closed | AC2 |
| `AdminModal.test.tsx` › replace key asks Confirm first; cancel does not call putKey | AC2 |
| `AdminModal.test.tsx` › save failure (invalid_key_format) shows the mapped message and still clears the input; key absent from the DOM | AC2 leak |
| `AdminModal.test.tsx` › an invalid format typed client-side disables Save and makes no call | AC2 |
| `AdminModal.test.tsx` › Test success shows "Key hoạt động" in that row; failure (invalid_key) shows "Kiểm tra thất bại: …" with mapped copy only | AC2 |
| `AdminModal.test.tsx` › double click on Save/Test calls the client once; other key buttons are disabled while busy | AC2 double submit |
| `AdminModal.test.tsx` › spend shows "$3.50 / $20.00", the progressbar aria-valuenow 18 and the month label; $0 shows the no-spend text; spent ≥ cap shows the AI-off text with aria-valuenow 100 | AC4 |
| `src/features/admin/copy.test.ts` › every code in ADMIN_ERROR_CODES and every AI code has a non-empty message; unknown → generic; copy has no "AI_KEK", "ai_app_keys" or "TUDO_OWNER_SUB" | AC5 R6 |

## Approach
1. **Pure modules first** (R8):
   - `adminProviders.ts`.
   - `format.ts` with its tests:
     - `formatUsd(micro) = "$" + (Math.round(micro / 10_000) / 100).toFixed(2)`.
     - `spendPercent = cap > 0 ? clamp(round(spent * 100 / cap), 0, 100) : 100`.
     - `spendLevel`: `full` when spent ≥ cap, `warn` from 80%, `ok` otherwise.
     - `periodLabel` formats `YYYY-MM` as `MM/YYYY`.
   - The client does no month math, because the server already computes the UTC+7 period.
2. **Data client** `src/data/aiAdmin.ts`, copying the `aiSettings.ts:33-73` structure (`createAuthedFetch`, `cache:"no-store"`, `credentials:"same-origin"`, `redirect:"manual"`, the same envelope parsing). Details:
   - `AiAdminError(status, code: AdminErrorCode, requestId?)`.
   - `AdminErrorCode` is `AiServerErrorCode | "forbidden" | "not_found" | "network"`. A local `ADMIN_ERROR_CODES = ["forbidden","not_found"]` plus `isServerErrorCode` decides whether a code is known; anything else becomes `internal`. The shared `errors.ts` is not edited (parity with the server mirror).
   - Interface:
     ```ts
     interface AiAdminClient {
       me(): Promise<{ id: string; email: string | null; role: "owner" | "user" }>;
       listKeys(): Promise<{ provider: AdminKeyProvider; keyHint: string; updatedAt: string }[]>;
       putKey(provider: AdminKeyProvider, apiKey: string): Promise<string>; // returns keyHint
       testKey(provider: AdminKeyProvider): Promise<void>;
       spend(): Promise<{ period: string; capMicroUsd: number; spentMicroUsd: number; remainingMicroUsd: number }>;
     }
     ```
   - `putKey` and `testKey` re-check `isAdminKeyProvider` before building the path, and reject with `invalid_provider` without fetching.
   - Every response is shape-checked; a bad shape throws `internal`.
   - The key exists only as a function argument and in the PUT body. It is never logged and never included in an error.
3. **`useIsOwner(client)`**:
   - `useState(false)`, then `client.me().then(m => alive && setOwner(m.role === "owner"), () => {})` in a `useEffect` keyed on `[client]`, with an `alive` flag.
   - It fails closed. The server stays authoritative (api.js:130).
4. **Copy** `src/features/admin/copy.ts`:
   - `ADMIN_COPY`: `open: "Quản trị AI"`, `eyebrow: "CHỦ SỞ HỮU"`, `title: "Quản trị AI"`, `close: "Đóng"`, plus the spend, key, confirm, empty and refresh texts. The UX consult's wording is the starting point.
   - Provider labels: `{claude:"Claude", gemini:"Gemini", openai:"OpenAI"}`.
   - `ADMIN_ERRORS`: `{forbidden: "Chỉ chủ sở hữu mới dùng được trang này", not_found: "Không tìm thấy"}`.
   - `adminErrorMessage(code, requestId)` uses `ADMIN_ERRORS` for admin codes and otherwise delegates to `aiErrorMessage` from `@/features/settings/copy`, so the AI codes are not duplicated.
   - The spend label says "ước tính" (estimate), because D53 says failed calls keep their estimate in the meter.
5. **Components** (styled like `AiSettingsModal`; reuse `Modal`, `Btn`, `Field`, `Confirm` and `Icon`; theme tokens only, R9):
   - **`AdminModal`**: `<Modal wide onClose>`, a header with the close button, then `<SpendSection client/>` and `<KeysSection client/>` in a single scrolling column. No tabs and no global footer.
   - **`SpendSection`**:
     - Load state `loading | ready | {error, code}`. On error: a `role="alert"` with "Thử lại", except for `forbidden`, which has no retry. A "Làm mới" button refetches.
     - Shows the heading "Chi tiêu tháng này (ước tính)", the month label `periodLabel(period)`, the text `formatUsd(spent) / formatUsd(cap)` with a percent, and a `role="progressbar"` bar with `aria-valuemin 0`, `aria-valuemax 100` and `aria-valuenow = spendPercent`.
     - The bar track uses `--soft`. The fill uses `--green`, or `--danger` when the level is `full`. The `warn` level is shown in the text too, not by colour alone.
     - At $0 it shows "Chưa phát sinh chi phí tháng này". At `full` it shows the AI-off text.
   - **`KeysSection`**:
     - Loads `listKeys()` and renders one row per `ADMIN_KEY_PROVIDERS`: label, status ("Đã lưu: {hint}" or "Chưa có key"), the button "Đặt key" or "Thay key", and "Kiểm tra" (disabled without a saved key).
     - Clicking set/replace reveals a `type="password"`, `autoComplete="new-password"` and `spellCheck={false}` input for that row only, with the `:autofill` guard copied from `AiSettingsModal.tsx:28-34` (the BYOK modal is retired by F-706.7, so the copy does not last). The input shows a client format error (`validateApiKeyFormat` from `@/shared/ai/validate`) that disables Save.
     - Save, when a key already exists, first opens `Confirm` ("Thay key cho {provider}? Key cũ sẽ bị ghi đè."). Then it calls `putKey(provider, key.trim())`. In a `finally` block it clears the key state and closes the input, whether the call succeeded or failed. On success the row hint is set to the returned `keyHint`.
     - One `busy` state plus a `busyRef` guard per section disables every key button while a save or test runs.
     - Test results show inline in the row, with `role="status"` or `role="alert"`, using mapped copy only (never raw provider text).
     - The key never goes into a toast, the console or an error message.
6. **Header**: add an optional `onAdmin` prop. When it is passed, render `<button className="icon-btn" aria-label={ADMIN_COPY.open}><Icon name="settings"/></button>` next to the AI settings button. The existing gear icon `settings` (`Icon.tsx:73`) is reused, so `Icon.tsx` is not edited.
7. **App.tsx** (wiring only, about 12 lines in separate blocks, to limit conflicts with F-706.7):
   - Imports for `createHttpAiAdmin`, `useIsOwner` and `AdminModal`.
   - `const aiAdmin = useMemo(() => createHttpAiAdmin(undefined, undefined, { getToken, onAuthLost }), [])` next to the other client memos (`App.tsx:45-60`).
   - `const isOwner = useIsOwner(aiAdmin)` and `const [adminOpen, setAdminOpen] = useState(false)`.
   - The Header prop `onAdmin={isOwner ? () => setAdminOpen(true) : undefined}`.
   - `{adminOpen && isOwner && <AdminModal client={aiAdmin} onClose={() => setAdminOpen(false)} />}` placed right after the `settingsOpen` block (`App.tsx:328-336`) without editing that block.
8. **CSS**: append an `.admin-*` block to `src/index.css`:
   - Section cards with `--surface` and `--border`.
   - Key rows use flex-wrap, so at 390px the label and status sit above the actions.
   - Buttons have a minimum height of 44px.
   - Meter track and fill as above.
   - No fixed widths. The hint uses an ellipsis with the full value in `title`.
9. **Fix up `App.test.tsx`**: count only `/api/ai-settings` calls in the existing load assertion, then add the owner and non-owner tests. In the owner test the stub returns `{id,email,role:"owner"}` for `/api/auth/me` and `{settings}` otherwise.
10. Run the checks. Run the one-off Playwright check at 390px, light and dark (D42), and record it in impl-log.

Rules:
- R1: all access goes through a `src/data/` client, following the `aiSettings`/`aiOutfits` precedent; components never call `fetch`.
- R3: there are no secrets in client code; the pasted key exists only transiently.
- R6: copy lives in `src/features/admin/copy.ts`.
- R7: deleting a key, email in the pending list, and anything from slice 2 stay out of this diff.
- R8: the client and helpers have unit tests.
- R9: covered by step 8 and the Playwright check.

## Specialist input used
- frontend-developer:
  - **Adopted**: a separate `src/data/aiAdmin.ts` client in the `aiSettings.ts` style; `useIsOwner` failing closed; no `src/features/auth/**` edit; a Header `onAdmin?` prop; App kept to wiring; fake-client tests; the key is never in the DOM after save; a separate error type instead of extending the shared `AiErrorCode`. I verified that the shared list is parity-checked against the server mirror, so editing it would mean a `server/**` (High) change.
  - **Rejected**: `React.lazy` for the admin modal (adds Suspense handling in tests for a small saving); `deleteKey` (not in the ticket scope).
  - **Corrected**: the provider list is claude, gemini and openai (server `APP_KEY_PROVIDERS`), not only `AI_PROVIDERS`; the test body must be exactly `{}`; a key-test 404 means `not_configured`.
- ux-architect:
  - **Adopted**: a header icon button only for the owner (not inside `AiSettingsModal`, which F-706.7 rewrites); `Modal wide` with eyebrow "CHỦ SỞ HỮU"; a single column with per-section actions; per-section loading, error and retry, so one failure does not blank the rest; spend first with the progressbar, percent, month label and "ước tính"; Confirm on replace, but not on set or test; clearing the input on both success and failure; mapped test errors only; 44px targets and tokens only; Playwright screenshots in light and dark.
  - **Dropped**: the "Key chỉ có hiệu lực sau khi bật chế độ credit" note, because F-706.4 is merged and the key is live.
  - **Deferred to slice 2**: the empty-state banner that scrolls to the key section.
- Both consults' open questions about grants, pending and manual credit are moved to slice 2; they do not affect this slice.

## Assumptions
- **Key rows**: the screen shows all three server-accepted providers (claude, gemini, openai, `server/ai/appKeys.js:15`). D52 expects Gemini by default and a second provider only if F-705 picks it; showing an unused row is harmless and avoids a later UI change.
- **No key delete**: the ticket scope says "set/replace/test" only. The server's `DELETE` route stays unused, and a delete button goes to the follow-ups if Ming wants one.
- **No per-session caching**: `me()` is called once per App mount. F-706.7 can reuse `aiAdmin.me()` or `useIsOwner` later.
- **Forbidden**: a `forbidden` from any admin call shows the owner-only message in that section. It does not sign out (consistent with T-030: 403 does not sign out) and does not auto-close the modal, so the message is readable.
- **Hotspots**: `src/App.tsx`, `src/features/layout/Header.tsx` and `src/index.css`.
  - F-706.7 (currently BLOCKED) will also edit the AI settings area in App.tsx and Header. This plan keeps its App.tsx edits in separate blocks and does not touch the `settingsOpen` block or `AiSettingsModal`; expect a small rebase for whichever lands second.
  - No ticket in `IN_PROGRESS`, `REVIEW` or `DONE` lists these files in its plan.
- **Test stubs**: the App tests' existing global fetch stub returns `{settings}` for `/api/auth/me`, so `me()` fails its shape check and the entry point stays hidden. That is the intended fail-closed default for non-owner tests.
- **Gate**: no High path in `.claude/loop.config.md` is touched. The ticket's `plan-approval` gate was set because of a possible `src/features/auth/**` edit, which this plan avoids. The orchestrator still applies the ticket's gate as recorded.

## Blocking questions
None.

## Split proposal
The whole ticket is roughly 900 lines of product code plus tests: client, five sections, form helpers, copy and CSS. That is more than one implement/review cycle.

- **Slice 1 (this plan, ticket F-706.6)**: owner wiring and entry point, the admin modal shell, the shared-key section (set, replace, test, hint only), and the monthly spend meter. Covers AC 1, 2, 4, 5 and 6.
- **Slice 2 (new follow-up ticket, e.g. `F-706.6.2`, depends on F-706.6)**: grant settings, welcome-approval list and manual credits. Covers AC 3, plus AC 5 and 6 for the new sections. Contract notes for its planner (verified):
  - `GET/PUT /api/admin/credits/settings`:
    - `{welcomeAmount, monthlyAmount, updatedAt}`; the PUT body is exactly `{welcomeAmount, monthlyAmount}`.
    - Integers from 1 to 100000 (`adminValidate.js:5,20-33`).
    - Errors: 400 `invalid_input` with `{field, reason: "amountInvalid" | "shape"}`.
    - Changes apply only to future grants (`creditAdmin.js:45`).
  - `GET /api/admin/credits/pending`:
    - `{accounts: [{userId, amount, createdAt}]}`, at most 200, oldest first.
    - **User ids only, no email.** There is no users table (D50), so the server has no email to show.
  - `POST /api/admin/credits/pending/:userId/approve`:
    - Returns `{status: "approved" | "already_approved", userId, amount, approvedAt}`. Treat `already_approved` as success.
    - Errors: 404 `not_found`; 400 `invalid_input` with `idInvalid`.
  - `POST /api/admin/credits/users/:userId/grants`:
    - The body is exactly `{amount, requestKey}`. `requestKey` must match `^[A-Za-z0-9_-]{1,128}$`; `crypto.randomUUID()` fits.
    - Returns 201 `{grant}`, or 200 `{grant, replay: true}`.
    - Errors: 404 `unknown_user` (the user has no ledger row yet); 409 `grant_key_mismatch`.
    - The user id must be a canonical lowercase UUID (`adminValidate.js:7,48-51`).
  - Questions for slice 2's planner:
    - How does the owner pick the target of a manual grant? There is no user lookup endpoint. Proposed default: a UUID field, plus a "Tài khoản của tôi" shortcut that uses `me().id`, plus a "Cộng credit" action on each pending row.
    - Is approving by id with the signup date acceptable without an email? Proposed default: yes; the email is a follow-up that needs a server change.
