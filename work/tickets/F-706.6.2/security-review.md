# Security review — F-706.6.2 (security-ai-generated-code-auditor)

## Attempt 1

## Security review: F-706.6.2, attempt 1 (read-only)

**Verdict: no blockers.** I found no 🔴 and no 🟡. There are three 🟢 notes; none of them needs a change in this ticket.

I had only Read, Grep and Glob, so I did not run git or the checks. I read the files listed in the brief in full, plus `server/ai/adminCreditRoutes.js`, `server/ai/adminValidate.js`, the matching parts of `server/api.js` and `server/ai/creditAdmin.js`, `src/data/authFetch.ts` and `aiErrorMessage` in `src/features/settings/copy.ts`. I did not review `src/index.css` for security; it is styling only.

### Focus areas, checked with evidence

1. **User ids are validated before a URL is built.**
   - `/home/user/TuDoCuaTui/src/data/aiAdmin.ts:149-153`: `userPath` rejects anything that is not a lowercase UUID, and the all-zero UUID, before building the path. Both `approvePending` (line 225) and `addCredits` (line 235) go through it.
   - The only values in the path are the fixed area name and the checked id, so there is no way to inject `/`, `..`, `?`, `#` or `%`.
   - Every source of the id in the UI is cleaned the same way: typed input, `me().id` and the prefill from the pending list all pass `normalizeUserId` (`/home/user/TuDoCuaTui/src/features/admin/credits.ts:15-18`, `CreditsSection.tsx:39`). Pending-list ids go straight to `userPath`.
   - The server checks again: `server/ai/adminValidate.js:48-51` accepts only the canonical UUID, never decodes the path, and returns 400 `invalid_input` otherwise (`adminCreditRoutes.js:86-91, 108-111`).

2. **A retry or double tap cannot grant twice.**
   - `/home/user/TuDoCuaTui/src/features/admin/CreditsSection.tsx:57`: a key is created only if none exists, so a retry reuses it.
   - `/home/user/TuDoCuaTui/src/features/admin/sectionState.tsx:53-55`: `useSingleFlight` uses a ref that is set synchronously, so a second tap on Confirm before React re-renders is dropped. That second call would carry the same key anyway.
   - The key is cleared when it should be: on success (line 62), when the user id changes (line 93), when the amount changes (line 118), on prefill (line 33), on "Tài khoản của tôi" (line 48), and on `grant_key_mismatch` (line 67).
   - Unclear outcomes (`network`, `internal`, `db_unavailable`, `unauthorized`, line 12) keep the key, and the message tells the owner to resend. A Cloudflare 5xx page that is not JSON becomes `internal`, which correctly counts as unclear.
   - When `authFetch` retries after a 401 (`src/data/authFetch.ts:44-49`), it resends the same body and key, so the retry is safe.
   - The server makes this binding: the key is unique per (user, key) with `on conflict (user_id, grant_key) do nothing`, and a replay with a different amount returns 409 (`server/ai/creditAdmin.js:139-155`). Because the scope includes the user, reusing a key for another user could not cross-grant even if the client reset failed.
   - The approve action is safe to repeat on the server (`already_approved`), and the client also single-flights it.
   - The settings PUT sets absolute values, so repeating it does no harm.

3. **The owner-only UI is cosmetic; the server enforces it.**
   - `server/api.js:130`: every `/api/admin/*` path returns 403 for non-owners before any route matching.
   - `server/ai/adminCreditRoutes.js:39-42`: a second `isOwner` check.
   - The client never sends a role or owner flag. `AdminModal` does no gating of its own, and hiding or showing it is not relied on for security.

4. **No raw server text reaches the UI.**
   - `/home/user/TuDoCuaTui/src/data/aiAdmin.ts:136-140`: only error codes from a known list are kept; anything else becomes `internal`. The server's `field`/`reason` details are dropped.
   - `messageOf` and `adminErrorMessage` (`/home/user/TuDoCuaTui/src/features/admin/copy.ts:104-108`) map codes to fixed Vietnamese text.
   - Success responses are shape-checked, and only numbers or a fixed status value are displayed.
   - User ids are rendered as React text and attributes, which are escaped. There is no `dangerouslySetInnerHTML`.

5. **No secrets in the new client code.** Grep of `src/features/admin` for secret, key, token and `VITE_` patterns found only a fake test key (`AdminModal.test.tsx:10`, built at runtime). `copy.test.ts:23-24` asserts that server secret names do not appear in the UI copy. The request key is a random UUID with no sensitive meaning. Neither side logs ids, amounts or keys (`adminCreditRoutes.js:11, 38`).

### Findings

- 🟢 **The server's `requestId` is shown as-is with no length or character limit.** `/home/user/TuDoCuaTui/src/data/aiAdmin.ts:135`, rendered by `src/features/settings/copy.ts:71` as `(mã ${requestId})`. React escapes it, so there is no XSS risk, but a broken or hostile upstream could push a long string into the status line. Fix (follow-up, because `aiErrorMessage` is shared and older than this ticket): only accept `requestId` matching something like `/^[A-Za-z0-9_-]{1,64}$/`.

- 🟢 **The inputs stay editable while a grant is in flight, which can produce a second legitimate grant.** `/home/user/TuDoCuaTui/src/features/admin/CreditsSection.tsx:84-97, 111-122`. If the owner edits a field (even typing a character and deleting it) after an unclear failure, the key resets. A resend then counts as a new grant, while the first one may already have been stored. This is a usability edge case, not a vulnerability: the owner can only grant within the 1..100000 limit, and the warning text covers it. Optional fix: disable both inputs while `busy`, and keep the key while the normalized `(userId, amount)` pair is unchanged instead of resetting on every keystroke.

- 🟢 **`crypto.randomUUID` only exists in secure contexts.** `/home/user/TuDoCuaTui/src/features/admin/credits.ts:21`. Production runs over HTTPS through the Cloudflare Tunnel, and `localhost` dev is a secure context, so this is fine. Over plain-HTTP LAN access the function is missing and Submit throws before any request, so the failure is safe and nothing is granted. No action needed.

### Follow-ups (outside this ticket)
- Limit `requestId` in the shared `aiErrorMessage` path, as in the first finding.
- Functional, not security: `GrantSettingsSection` reuses `parseAmount` (minimum 1). The server also requires at least 1 (`adminValidate.js:20-21`), so they agree. If Ming ever wants a welcome amount of 0 to turn welcome credits off, both sides would need a decision.
