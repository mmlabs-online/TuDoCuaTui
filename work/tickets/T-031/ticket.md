# T-031: Auth and server tidy-ups from T-028

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P3 |
| Size | S |
| Areas | security |
| Gate | plan-approval |
| Depends on | BUG-008 |
| Needs Ming | M-48 (plan approval) |
| Attempts | 1 |
| Created | 2026-11-19 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/129 |

## Goal
Small hardening and cleanup items left by the T-028 reviews, done in one pass.

## Scope reference
D50; follow-ups in T-028.1, T-028.3 and T-028.4 review.md / security-review.md (PRs #89, #91, #92).

## Scope
- `identityClient.accounts()`: cap the email length (~320 chars); drop longer entries.
- Remove the now-unreachable `email_unverified` banner + resend from `SignInScreen` (and its tests).
- `server/README.md`: list 401 `unauthorized` and 503 `auth_unavailable` in the error-code paragraph.
- `server/me.js` / `api.js`: narrow the `ownerSub` JSDoc to `UserId | null`; braces on the new `match()` entry.
- `server/app.test.ts`: move `vi.restoreAllMocks()` in the log test to `afterEach`.
- `jwks.js`: `isUsableKey` typed instead of `any`; the single-flight test on a warm cache.

## Out of scope
- Behaviour changes beyond the list; SPA use of `/api/auth/me` (no screen needs it yet).

## Acceptance criteria
- [ ] Each item above done, with a test where behaviour changes (email cap; banner removal).
- [ ] No other behaviour change (existing tests green).
- [ ] All checks pass.

## Technical notes
- Files: `src/features/auth/identityClient.ts`, `SignInScreen.tsx`, tests; `server/README.md`, `server/me.js`, `server/api.js`, `server/jwks.js`, server tests.
- High paths (`server/**`, `src/features/auth/**`): plan approval.

## Notes / answers from Ming
- Plan approved (2026-12-07, batch 2026-12-07-1) — Ming: "M-48 duyệt theo mặc định": (1) narrow `ownerSub` also in `server/app.js` `createApp` plus type annotations in the 4 test files; (2) remove the resend button and resend notices only, keep the `email_unverified` error text.

## Handoff

### 2026-11-23 — claude — BLOCKED
- Done: plan.md (Status READY). No consult (Areas: security only).
- In progress / next: Ming approves the plan (M-48). Then wait for T-029's PR to merge, rebase `ticket/T-031` onto main, and /run T-031 resumes at IMPLEMENT.
- Gotchas: overlaps T-029 in SignInScreen.tsx, types.ts, AuthGate.tsx, AuthPreview.tsx and their tests; T-031 must keep T-029's retry props and T19–T20. Planner could not read the T-029 branch; the orchestrator confirmed the overlap list against T-029's diff.
- 2026-12-05 (solo): State BACKLOG → BLOCKED to match the board. BUG-008 is MERGED; the only blocker is Ming's plan approval (M-48).

### 2026-12-07 — claude — BACKLOG
- Agent calls: 0.
- Done: claim from batch 2026-12-07-1 released; Ming said that batch's session was abandoned. Plan approval (M-48) stays valid.
- In progress / next: runnable with `/run T-031` (resumes at IMPLEMENT); not part of batch 2026-12-07-2.
- Gotchas: none new.

### 2026-12-07 — claude — DONE (waiting for Ming's merge, High)
- Agent calls: 3, tokens ~137k total (implementer×1 default 51k, reviewer×1 default 43k, security-ai-generated-code-auditor×1 default 43k).
- Done: plan (approved via M-48) carried over from `ticket/T-031` to `claude/hopeful-hypatia-4rj79w` (session's mandated branch); implement attempt 1; review attempt 1 PASS; security review no 🔴. PR #129, tier high.
- In progress / next: Ming reviews and merges PR #129. No post-merge verification.
- Gotchas: plan line references had moved since 2026-11-23; implementer applied the same intent (impl-log).
