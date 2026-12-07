## Attempt 1 — 2026-12-07
Verdict: PASS

### Checks (run by reviewer)
- `pnpm format:check` — exit 0, "All matched files use the correct format." (407 files)
- `pnpm typecheck` — exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`)
- `pnpm test` — exit 0, Test Files 166 passed | 18 skipped; Tests 2305 passed | 313 skipped (matches impl-log)
- `pnpm build` — exit 0, built in 353ms

### Acceptance criteria
- [x] AC1 email cap 320 — evidence: `identityClient.ts:34` `ACCOUNT_EMAIL_MAX = 320`, filter at `:190-191`; test `identityClient.test.ts › accounts: an email of 320 chars is kept, 321 is dropped; other entries survive` passes (Vietnamese `ễ` local part, length asserted in code units; order preserved).
- [x] AC2 SignInScreen has no resend action/notices; `email_unverified` text kept — evidence: `SignInScreen.tsx:74` plain error notice; `SignInScreenProps` no longer has `onResend`/`resend` (typecheck green with AuthGate/AuthPreview updated); test `SignInScreen.test.tsx › email_unverified shows the message only: no resend button, no status notice` passes; existing `renders error $code` rows pass.
- [x] AC3 no stale "resend sent" after remote sign-out — evidence: `AuthGate.test.tsx › cross-tab and sign-out warning › unverified -> resend sent -> remote sign-out -> sign-in shows only the signed-out notice` passes. Fails-before claim recorded in impl-log; consistent with code reading: `onRemoteSignOut` path does not reset `resend` (`AuthGate.tsx` setResend calls at 138/305/322 are other paths) and the old SignInScreen rendered the `resendSent` notice whenever `resend.status === "sent"`.
- [x] AC4 README — evidence: `server/README.md:72` lists 401 `unauthorized` and 503 `auth_unavailable` (`Retry-After: 30`, see Identity tokens).
- [x] AC5 `ownerSub` narrowed to `UserId | null` — evidence: `me.js:10`, `api.js:91`, `app.js:34`; 4 test files type-only; typecheck green; no runtime lines changed in server `.js` besides braces.
- [x] AC6 braces on `/api/auth/me` `match()` entry — evidence: `api.js:42-44`.
- [x] AC7 `vi.restoreAllMocks()` in `afterEach` — evidence: `app.test.ts:261`, removed from the log test; suite green.
- [x] AC8 `isUsableKey(k: unknown): k is JWK` — evidence: `jwks.js:14-27`, same four checks plus object guard; existing key-filter tests pass unchanged.
- [x] AC9 single-flight cold + stale — evidence: `jwks.test.ts › concurrent cold requests share one fetch and both resolve a key (single-flight)` (truthy asserts added) and `› concurrent requests on a stale set share one refetch and both resolve a key` (seeded, clock moved past `FRESH_MS`, 2 fetches total, both truthy); both pass.
- [x] AC10 no other behaviour change; all checks green — see Checks.

Ming verification after merge: none (plan).

### Issues
None.

### Scope
All 18 changed code/doc files are in the plan's file list (plus ticket work files). No out-of-plan files. High paths touched (`server/**`, `src/features/auth/**`) are all named in the plan; plan approved by Ming (M-48), and Ming's two answers are followed: narrowing through `app.js` + 4 test files; only resend button/notices removed, `email_unverified` text kept.

### Rules (CLAUDE.md)
No violations found. R1: no new `fetch`. R3: no secrets. R6: no new copy; `actions.resend*` still used by other screens. R7: inside the plan. R8: new logic (email cap) has a unit test. R9: pure removal of a button/notice from SignInScreen; no layout widening possible.

### Blockers from review agents
None at the time of writing (security-ai-generated-code-auditor runs in parallel; the orchestrator copies any 🔴 here).

### Nits (do not block)
- `app.test.ts:453,464`: `toUserId(X) as UserId` works, but a small `uid()` helper (or `OWNER_A`-style constants already typed `UserId`) would read cleaner.
- `photoQuota.db.test.ts:13`: the new `import type { UserId }` sits between `./test/auth.js` and `./test/fake-drive.js`; ordering only.

### Follow-ups (out of scope)
- None new. BUG-008 security finding 3 remains the existing `debt` follow-up (plan A6).
