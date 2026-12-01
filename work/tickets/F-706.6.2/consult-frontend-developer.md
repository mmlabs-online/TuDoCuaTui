# Consult — frontend-developer (F-706.6.2)

**Findings** (F-706.6.2 consult, read-only)

- Error codes are the biggest gap. `ADMIN_ERROR_CODES` at `src/data/aiAdmin.ts:9` has only `forbidden` and `not_found`.
  - `invalid_input`, `unknown_user` and `grant_key_mismatch` are not in `AI_ERROR_STATUS` (`src/shared/ai/errors.ts:4-34`).
  - The error branch at `aiAdmin.ts:91-95` maps any unknown code to `internal`, so AC3 would show a generic error.
  - Do NOT edit `src/shared/ai/errors.ts`; `server/ai/parity.test.ts` enforces it against the server mirror.
  - `adminErrorMessage` (`copy.ts:52-61`) covers the admin codes and then falls back to `aiErrorMessage`. It needs Vietnamese copy for the three new codes.
- `invalid_input` carries `{field, reason}`, and `call()` (`aiAdmin.ts:88-95`) drops everything except `code` and `requestId`. I'd keep one message plus client-side validation. Per-field copy would need optional `field` and `reason` on `AiAdminError`.
- Slice 1 has no body-less POST helper (`aiAdmin.ts:70,72`). The approve POST body contract is not in plan.md. If the server wants exactly `{}`, send `{}` like `testKey` at `:136`.
- Client extension (`aiAdmin.ts:43-50`, returned object `:104-156`):
  - Add `getGrantSettings`, `putGrantSettings`, `listPending`, `approvePending(userId)` and `addCredits(userId, amount, requestKey)`.
  - Use the existing validators (`isObj`, `isInt`, `bad()`).
  - Validate `userId` against a lowercase-UUID regex before building the path, as `keyPath` does at `:99-102`. Throw `AiAdminError(400, "invalid_input")` without calling fetch.
  - `addCredits` treats 201 and 200 `replay` as success; `call()` already accepts any `res.ok`.
- Modal and sections. `AdminModal.tsx:20-23` renders sibling sections, and each section owns its load, error and retry state (`KeysSection.tsx:28-49,108-118`).
  - Add `GrantSettingsSection`, `PendingSection` and `CreditsSection` in the same shape. This gives "one failing section doesn't blank the others" for free.
  - Copy the `forbidden` handling: no Retry button (`KeysSection.tsx:112`).
- The "Cộng credit" row action needs lifted state (`creditTarget`) shared by pending and credits. Use a small wrapper, or state in `AdminModal`.
  - For the "Tài khoản của tôi" shortcut, call `client.me()` lazily on click. That avoids changing the modal signature.
- Double tap and confirm. `KeysSection.tsx:35,52-62` uses `busyRef` plus `busy` state, and `Confirm` is used at `:205-224`.
  - Extract a small `useSingleFlight` hook rather than copy it a third time. Leave Keys alone (R7).
  - Approve needs a per-row in-flight set. Clear the confirm state before the call.
- requestKey lifecycle:
  - Keep one key per form attempt in a ref. Reuse it on retry after `network` or `internal` errors.
  - Regenerate after success, after `unknown_user` or `invalid_input`, and whenever the amount or target is edited.
  - `grant_key_mismatch` then becomes only a fallback message.
  - `crypto.randomUUID()` needs a secure context. Production is HTTPS and jsdom has it, but guard it or stub it in tests.
- Pure helpers (R8, with tests). Add `src/features/admin/credits.ts`:
  - `parseAmount` accepts integers 1–100000 only and rejects `1e3`, `1.5`, `+1` and empty.
  - `isCanonicalUuid` (lowercase; normalise pasted input).
  - `newRequestKey`.
  - Add `formatDate` to `format.ts` for the pending list.
- Pending list: at most 200 rows, oldest first. Show a truncated id with the full id in `title`, and use `overflow-wrap: anywhere` at 390px. Remove a row only after success.
- CSS (R9). `src/index.css` already has 19 `admin-*` lines. Add rows that wrap, use theme tokens only, and give inputs `inputMode="numeric"`.
- Tests:
  - Extend `fake()` at `AdminModal.test.tsx:17-26` with defaults for the new methods, so existing tests still compile.
  - `aiAdmin.test.ts` covers paths, bodies and error mapping, including the three new codes.
  - `credits.test.ts` covers parse, uuid and requestKey.
  - Component tests cover no call before confirm, a double click sending one call, the same key on retry, a new key after success, `already_approved` treated as success, and section isolation.
  - Update `copy.test.ts` so every new code has copy.

**Recommendations**
1. Extend `ADMIN_ERROR_CODES` with `invalid_input`, `unknown_user` and `grant_key_mismatch`, and add `ADMIN_ERRORS` copy for each (AC3; `aiAdmin.ts:9`, `copy.ts:52`).
2. Put the new client methods and strict response validators in `src/data/aiAdmin.ts` (R1).
3. Add three section files and one wrapper that holds `creditTarget` (AC1). Add `credits.ts` and a date helper.
4. Use a shared single-flight hook and a per-form `requestKey` ref (AC2).
5. Put all strings in `ADMIN_COPY` (R6). Do a one-off Playwright check at 390px and in dark mode (AC4).

**Risks**
- If the modal closes mid-retry, the requestKey is lost and a retry could duplicate a grant, because the server dedupes only by key. Either keep the key above the modal or document it.
- `unknown_user` also fires for a typo'd but valid UUID. The copy should say the account has no credit ledger yet.
- Guard `setState` after unmount in the new async flows.
- The slice is roughly 500+ lines and may strain one review cycle.

**Open questions**
- What is the exact approve POST body (none, or `{}`)? Check `server/adminCreditRoutes.js` and `adminValidate.js`.
- Should the PUT settings call always send both fields? The contract says exactly two fields, so yes.
- Should the success message show the granted amount from the response? Validate only the fields you display.
