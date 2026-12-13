# BUG-018: Render replay with the same Idempotency-Key can get 503 ai_busy (flaky render route tests)

| Field | Value |
|---|---|
| Type | bug |
| State | BLOCKED |
| Severity | S2 |
| Priority | P1 |
| Size | S |
| Areas | security, architecture |
| Gate | plan-approval |
| Found in | main (local test runs and CI), 2026-12-12 |
| Introduced in | F-711.4 (24a84b4, render route) |
| Depends on | — |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | |
| PR | — |

## Report
Ming, 2026-12-13: agreed ("có") to record the flaky render route tests as a bug. Observed by the loop: `server/ai/renderRoute.db.test.ts` "redraw replay: same Idempotency-Key twice -> same renderId, 1 OpenAI fetch, debited once, no pending row left" and "replay of a refunded key -> same error code, 0 extra fetches" intermittently get `503 ai_busy` (once a 2 s timeout). Seen in 3 of 5 full local runs on the F-711.5.2 branch, 1 of 5 on `origin/main`, several runs during F-711.6.x, and it failed CI on PR #139 (the re-run passed).

## Environment
- Node API with real Postgres 16 (DB tests, `TEST_DATABASE_URL`), stub Drive, fake provider; also GitHub Actions `ci`.

## Steps to reproduce
1. Run `pnpm test` (or `server/ai/renderRoute.db.test.ts` alone, repeatedly) with `TEST_DATABASE_URL` set.
2. In the replay tests, the second POST with the same `Idempotency-Key` is sent as soon as the first response arrives.

## Expected
- A replay with the same key returns the stored result (or the stored refunded error) every time, never `ai_busy` because the first request's after-response cleanup is still running.

## Actual
- Sometimes the second POST gets `503 ai_busy` (`Retry-After: 5`).

## Root cause
**Confirmed** from the code and the CI failure log (PR #139, `AssertionError: expected { error: { code: 'ai_busy' } }`); not reproduced deterministically.
- `server/ai/renderRoute.js:127-128` takes the per-user render slot (`ai.renderSlots.tryAcquire`, 1 per user) before the claim and before `runPaidCall`'s idempotency replay check.
- `runPaidCall` sends the HTTP response inside the call, but the slot is released only in `finally` (`server/ai/renderRoute.js:271-294`), after the post-response work: `deleteSupersededRenders` + `deleteRenderFiles` (`:253-264`) and `abandonRender` (`:273-283`).
- So a client that sends the same key right after reading the first response can find the slot still held and get `ai_busy` (`:128`), and a pending claim not yet abandoned can also give `ai_busy` at `:142`.
- Real-user impact is small (the client keeps the key on `ai_busy` and retries only by tap, F-711.6.2 A7), but it makes CI flaky and can block merges.

## Scope
- Fix the cause above so a same-key replay never depends on the first request's cleanup timing (e.g. release the slot and abandon the claim before the response is sent or before post-response cleanup, or answer a known op key's replay before taking the slot), keeping D59(6): one provider call per key, no double charge.
- Make the two tests deterministic (no reliance on timing).

## Out of scope
- Other render route behaviour, rate limits, slot sizes.

## Acceptance criteria
- [ ] A regression test reproduces the bug: it fails on `main` before the fix and passes after (e.g. hold the post-response cleanup open with a gated stub, send the same-key replay, expect the stored result, not `ai_busy`).
- [ ] The expected behaviour above holds; the existing replay, refund and concurrency tests keep their assertions (1 provider call, debited once, no pending row left).
- [ ] `server/ai/renderRoute.db.test.ts` passes 20 runs in a row locally.
- [ ] All checks pass.

## Technical notes
- Files: `server/ai/renderRoute.js`, `server/ai/renderRoute.db.test.ts`; possibly `server/ai/paidCall.js` if the replay check moves.
- High path (`server/**`) → plan approval.
- Test level: DB test (real Postgres), per the F-711.4 tests.

## Notes / answers from Ming
Waiting for Ming: plan approval (High tier), M-71.

## Handoff

### 2026-12-13 — claude — BLOCKED
- Agent calls: software-architect×1 opus 58k, planner×1 opus.
- Done: recorded (Ming chose "fix now"); consult saved; plan READY: read-only `credits.find`, shared `answerReplay` helper (pure extraction from paidCall.js), early replay branch before the render slot; deterministic regression tests R1 (gated Drive delete) and R2 (gated abandonRender).
- In progress / next: Ming approves the plan (M-71), then implement (tests-first commit, then fix).
- Gotchas: none yet.
