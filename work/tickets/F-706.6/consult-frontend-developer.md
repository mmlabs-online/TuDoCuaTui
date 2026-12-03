# Consult — frontend-developer (F-706.6)

F-706.6 consult (read-only). I did not read src/main.tsx or the Header test, and I did not check the units of the credit amounts.

## Findings
- **Server contract**
  - `GET /api/auth/me` returns `{id, email, role:"owner"|"user"}` (server/me.js:13-15, server/api.js:186). The whole `/api/admin/*` prefix is 403 for non-owners before routing (api.js:130).
  - Key routes (server/ai/adminRoutes.js):
    - `GET /api/admin/ai-keys` returns `{keys:[{provider,keyHint,updatedAt}]}`.
    - `PUT /api/admin/ai-keys/:provider` takes exactly `{apiKey}` and returns `{ok,keyHint}`.
    - `DELETE /api/admin/ai-keys/:provider` returns `{ok}`.
    - `POST /api/admin/ai-keys/:provider/test` takes a body checked by `parseTestBody` (./validate.js, which I did not read) and returns `{ok:true}`.
    - Error codes: `invalid_provider`, `invalid_key_format`, `not_configured`, `key_unreadable`, `db_unavailable`, `forbidden`.
  - Credit routes (server/ai/adminCreditRoutes.js):
    - `GET /api/admin/credits/settings` returns `{welcomeAmount,monthlyAmount,updatedAt}`. `PUT` takes exactly `{welcomeAmount,monthlyAmount}`.
    - `GET /api/admin/credits/pending` returns `{accounts:[{userId,amount,createdAt}]}`, capped at 200 (creditAdmin.js:66). It shows user ids only, with no email.
    - `POST /api/admin/credits/pending/:userId/approve` returns `{status,userId,amount,approvedAt}`, or 404.
    - `POST /api/admin/credits/users/:userId/grants` takes `{amount,requestKey}`. It returns 201 `{grant}`, or 200 `{grant,replay:true}`, or 404 `unknown_user`, or 409 `grant_key_mismatch`, or 400 `invalid_input` with `{field,reason}`.
    - `GET /api/admin/spend` returns `{period,capMicroUsd,spentMicroUsd,remainingMicroUsd,priceVersion}` (spend.js:145). The values are in micro-USD, so the $20 cap is a server constant, not hardcoded in the client.
  - Providers are `AI_PROVIDERS = ["claude","gemini"]` (src/shared/ai/catalog.ts:3). The key-test response carries no extra data.
- **Client today**
  - There is no `/auth/me` or role anywhere in `src/` (grep found nothing outside tests).
  - App.tsx builds clients with the same injected `{getToken,onAuthLost}`, memoized with `[]` (App.tsx:45-60). `AiSettingsModal` gets `client={aiClient}` and is opened from the Header gear via `onSettings` (App.tsx:136, 328-336).
  - `src/data/aiSettings.ts:33-97` is the template to copy:
    - Factory `(fetchFn, base, auth)`.
    - `createAuthedFetch` (authFetch.ts:19).
    - A typed error class (`AiSettingsError`).
    - `isServerErrorCode` from `@/shared/ai/errors`.
  - Tests fake whole clients as plain objects of `vi.fn`, passed as a prop (AiSettingsModal.test.tsx:21-32). Copy lives in `features/<x>/copy.ts` with a `copy.test.ts` next to it (R6).
- **Auth surface**: `AuthGate` only supplies `getToken`, `onSignOut` and `onAuthLost` to App via `appPropsFor` (AuthGate.tsx:239-264).

## Recommendations
1. **Data client**, `src/data/aiAdmin.ts` (new, no `src/features/auth/**` edit):
   - `createHttpAiAdmin(fetchFn, base, auth)` returning `AiAdminClient`:
     - `me(): Promise<{id,email,role}>`
     - `listKeys()`
     - `putKey(provider, apiKey)`
     - `deleteKey(provider)` (optional)
     - `testKey(provider)`
     - `getGrantSettings()`
     - `saveGrantSettings({welcomeAmount,monthlyAmount})`
     - `listPending()`
     - `approve(userId)`
     - `addCredits(userId, amount, requestKey)`
     - `spend()`
   - Use one `call()` helper with an `AiAdminError(status, code, field?, reason?)`.
   - Put the shared `/auth/me` call in the same file, or in a small `src/data/me.ts`.
   - Validate response shapes defensively, as `settingsOf` does.
   - Mint `requestKey` in the screen (`crypto.randomUUID()`), once per form attempt and reused on retry, so a double submit stays idempotent.
2. **Owner wiring**, no auth-feature changes needed:
   - Add `useIsOwner(client)` (hook in `src/features/admin/`) that fetches `me()` once on mount. It returns `false` while loading or on any error (fail closed). The server still enforces access.
   - In App.tsx add only: one memoized `aiAdmin` client, `const isOwner = useIsOwner(aiAdmin)`, an `adminOpen` state, and `{adminOpen && isOwner && <AdminScreen client={aiAdmin} onClose=.../>}`.
   - `Header` gets an optional `onAdmin` prop, passed only when `isOwner`, mirroring `onSettings` (Header.tsx:40).
   - To keep the App.tsx diff to roughly 8 lines, put the hook, the lazy import (`React.lazy` would keep owner code out of the main bundle) and the modal in `src/features/admin/`.
3. **Components** in `src/features/admin/`:
   - `AdminScreen.tsx`, a modal styled like `AiSettingsModal`, with four sections:
     - `KeysSection`: one row per provider (claude, gemini) showing the hint, a password input for replace, and Test and Delete buttons.
     - `GrantSettingsSection`
     - `PendingSection`, with an approve button per row.
     - `SpendSection`: a progress bar (`role="progressbar"`, with aria-valuenow) and a "$x / $20" line, converting micro-USD with a pure `formatUsd` helper.
   - Also `copy.ts` (+ `copy.test.ts`), `form.ts` (amount parse and validate, with tests) and `useAdminData.ts` (independent per-section load, error and retry state). One failing section must not blank the others.
   - After a successful key save, clear the input at once and never keep the key in state or the DOM. Show only `keyHint`.
   - Map server `reason` codes (`amountInvalid`, `keyInvalid`, `idInvalid`) and error codes to Vietnamese copy in `copy.ts`.
   - R9: single-column layout at 390px, theme tokens only, buttons at least 44px.
4. **Tests** (Vitest + RTL, fake client objects like the settings modal):
   - Owner and non-owner visibility, tested via `useIsOwner` with a fake `me`, and via Header rendering `onAdmin` only when it is passed. If App is tested, mock fetch for `/api/auth/me`.
   - `me()` rejecting leaves the entry point hidden.
   - A key save calls `putKey` once, shows only the hint, and the key text is absent from `document.body.innerHTML`.
   - Test key success and failure.
   - Approve removes the row. A 404 on approve shows a message.
   - Add-credit retry reuses the same `requestKey`. A 409 is surfaced.
   - Spend renders "x / $20" and handles 0 and a value over the cap.
   - HTTP client test in `src/data/aiAdmin.test.ts` using a fake `fetchFn`, in the style of `aiSettings.test.ts`: paths, methods, bodies, bearer header, error mapping.

## Risks
- **App.tsx hotspot**, and F-706.7 also edits the AI settings area (App.tsx:328-336 and Header). Keep this ticket's edits to a separate block and say in the plan which lines it touches, to avoid a merge conflict.
- **High tier**: if the plan puts `me()` or role state in `src/features/auth/**` (AuthGate or `AppAuthProps`), it needs Ming's plan approval. The approach above avoids that. If the role were passed through AuthGate, it would change the High path.
- A `me()` fetch on every App mount adds one request. Consider a per-session cache or reuse if F-706.7 also needs the role.
- A stale or failed `me()` hides the entry point from a real owner. Provide a retry, or fall back to a 403 handler in the screen. Treat 403 from any admin call as "not owner" and close the screen.
- `listPending` shows raw `userId`s and has no email, so the owner can't tell who they are approving. This is a UX gap (see Open questions).
- Showing a failed `test` may leak a provider error. Show only mapped codes, never raw messages.
- `AiSettingsError` takes only `AiErrorCode`. The admin error codes (`invalid_key_format`, `not_configured`, `forbidden`, `unknown_user`, and others) may not be in `@/shared/ai/errors`, so use a separate error type or extend that list, which is a shared change.

## Open questions
- Should the pending list include an email or display name? That needs a server change in F-706.5 (out of scope here), or the owner works with ids only.
- Is the credit amount in whole credits or a currency unit? I did not check creditAdmin or the validators (`isAmount` bounds). Ask before writing labels and input limits.
- Is `GET /api/admin/credits/users/...` meant to exist for looking up a user before a manual grant? It is not in the routes. Is the owner expected to paste a user id from the pending list or elsewhere?
- Should the screen allow deleting a shared key? The server supports it, but the ticket scope lists only set, replace and test.
- Where does the entry point live: the Header, or inside `AiSettingsModal` (owner section)? This affects the F-706.7 conflict.
- Provider list: hardcode `AI_PROVIDERS` from catalog.ts for the key rows (claude, gemini), or derive it from the server?
