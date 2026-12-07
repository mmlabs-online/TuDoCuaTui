
## Attempt 1

Ming's defaults applied: (1) `ownerSub` narrowed through `app.js` plus 4 test files; (2) resend button and notices removed, `email_unverified` error text kept.

### Files touched
- `src/features/auth/identityClient.ts` (+ `ACCOUNT_EMAIL_MAX = 320`, filter): email cap.
- `src/features/auth/identityClient.test.ts`: cap test (320 kept, 321 dropped, Vietnamese local part).
- `src/features/auth/SignInScreen.tsx`, `types.ts` (`SignInScreenProps`), `AuthGate.tsx`, `preview/AuthPreview.tsx`: resend action and notices removed from sign-in; T-029 retry props untouched.
- `src/features/auth/SignInScreen.test.tsx`: old resend test replaced by the AC2 test; unused `AuthErrorCode` import dropped.
- `src/features/auth/AuthGate.test.tsx`: AC3 test. Verified it fails with the old SignInScreen/AuthGate/types/AuthPreview (stashed) and passes after.
- `server/README.md`: 401 `unauthorized`, 503 `auth_unavailable` (`Retry-After: 30`) in the error paragraph (now line 72).
- `server/me.js`, `server/api.js`, `server/app.js`: `ownerSub` JSDoc `UserId | null`; braces on the `auth/me` `match()` entry.
- `server/app.test.ts`: `afterEach(() => vi.restoreAllMocks())` in `identity auth`, removed from the log test; `startIdentity` ownerSub typed `UserId | null`, callers use `toUserId(...) as UserId`.
- `server/photoQuota.db.test.ts`, `server/ai/tagPhoto.test.ts`, `server/ai/suggestOutfits.test.ts`: type-only `ownerSub` annotations (each imports `UserId`).
- `server/jwks.js`: `isUsableKey(k: unknown): k is JWK` with a local cast, same checks.
- `server/jwks.test.ts`: cold single-flight test renamed with truthy asserts; new stale-set test (imports `FRESH_MS`).

### Differences from the plan
- Line numbers moved (main changed): README paragraph is line 72; `AuthGate` `<SignInScreen>` at ~595; `AuthPreview` had `onResend` on 4 screens, only the SignInScreen one removed. `ownerSub` test annotations matched the current code. No scope added.

### Checks
- `pnpm format` then `pnpm format:check`: all files formatted.
- `pnpm typecheck`: exit 0.
- `pnpm test`: 2305 passed, 313 skipped.
- `pnpm build`: exit 0.

### Out-of-plan files
None.

### Follow-ups
None.

### Scope self-check
Only plan files changed; no runtime server change.
