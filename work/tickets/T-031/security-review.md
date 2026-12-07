# Security review — T-031 (security-ai-generated-code-auditor)

## Attempt 1 — 2026-12-07
Verdict: no blockers and no should-fix findings. Read the files as they are on the branch (no git diff available).

### Findings
🟢 **1. The JWKS key filter still rejects unusable keys** (`server/jwks.js:18-27`).
- `isUsableKey(k: unknown): k is JWK` returns false for falsy or non-object values; arrays pass the object check but fail on `kty`.
- It still requires `kty === "EC"`, `crv === "P-256"`, `use` missing or `"sig"`, `alg` missing or `"ES256"`. The cast at :20 is type-only.
- :108 still filters `json.keys`; :109 still treats "no usable key" as a parse failure, so a set with only bad keys never builds a `createLocalJWKSet`.
- Key-filter tests remain at `server/jwks.test.ts:266-290` (non-EC, only non-EC, `use: enc` / `ES384`, non-object entries).

🟢 **2. Narrowing `ownerSub` changes no runtime authorization.**
- `server/me.js:4-7`: `isOwner` keeps loose params and the same strict comparison; only the `meBody` JSDoc changed (:10).
- `server/api.js:91`, `server/app.js:34`: JSDoc only; default `ownerSub = null` at `app.js:52` unchanged.
- `/api/admin` gate at `api.js:135` uses the same `isOwner(userId, ownerSub)`.
- `/api/auth/me` at `api.js:42-44` now has braces; still matches only `parts.length === 4` and only `GET`.
- In production `server/auth.js:24-25` already runs `TUDO_OWNER_SUB` through `toUserId` and refuses to start if invalid, so the narrower type matches reality.
- `toUserId(...) as UserId` casts are only in tests (`server/app.test.ts`).

🟢 **3. The stored-accounts email cap is correct** (`src/features/auth/identityClient.ts:34,185-194`).
- `ACCOUNT_EMAIL_MAX = 320`, checked as `it.email.length <= 320` inside the existing UUID / non-empty filter (UTF-16 code units). Over-cap entries are dropped before AuthGate's cap of 5.
- `identityClient.test.ts:235-239` asserts the actual lengths (321 and 320).
- The email renders as React text (`SignInScreen.tsx:87-91`, `break-all`), so no HTML injection.

🟢 **4. The auth UI exposes no new secrets or tokens.**
- `src/features/auth/SignInScreen.tsx:10-24,74`: no `onResend`/`resend` props; errors only via `authErrorMessage(error)` with no action.
- `src/features/auth/AuthGate.tsx:594-611`: `<SignInScreen>` no longer gets `resend`/`onResend`; T-029 retry sign-out props remain. Also removes the stale "resend sent" notice after a remote sign-out (AC3).
- `SignUpScreen` (`AuthGate.tsx:589-590`) and `UnverifiedScreen` still offer resend, as planned.
- No new `VITE_*` variable, hardcoded value or token/URL/key logging; the JWKS failure log is still `{event, reason}` (`jwks.js:132-135`).

🟢 **5. Test isolation fixed** (`server/app.test.ts:9,261`): `afterEach(() => vi.restoreAllMocks())` cleans up the console spies (:540) even when a test fails.

### Follow-ups (out of scope, existing behaviour)
- `jwks.js:18-27`: `isUsableKey` accepts a JWK without `kid` or with the private field `d`. Rejecting `d` would be cheap hardening against a misconfigured Identity endpoint; it does not affect verification safety (jose uses the public part).
- `server/ai/adminRoutes.js:39`, `adminCreditRoutes.js:25`, `weather.js:116` still type `ownerSub` as `string | null`; fine at runtime, narrow later for consistency.

### Not verified
- No git diff: "key-filter tests unchanged" and "server `.js` changes are JSDoc only" come from reading the current files and impl-log.
- Checks not re-run by this agent (impl-log reports them green).
