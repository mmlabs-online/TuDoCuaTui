# BUG-020: Render route DB tests fail intermittently on CI

| Field | Value |
|---|---|
| Type | bug |
| State | MERGED |
| Severity | S3 |
| Priority | P1 |
| Size | S |
| Areas | architecture |
| Gate | plan-approval |
| Found in | CI on `main` and PRs (2026-12-16 to 2026-12-29) |
| Introduced in | F-711.4 (route and test file added) |
| Depends on | — |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-29 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/178 |

## Report
The `ci` job fails at random in `server/ai/renderRoute.db.test.ts`, each time in a different test. Ming, 2026-12-29: "Tạo bug & sửa race". P1 rather than the S3 default P2, because it turns `main` and unrelated PRs red.

## Environment
- GitHub Actions `ci` job (`pnpm test:coverage`, Postgres 17). Local runs without `TEST_DATABASE_URL` skip the file.
- Failed runs: `main` 49703663359, 49713719494, 49970665980; PR 177 run 52425788668 (attempts 1 and 2).

## Steps to reproduce
1. Set `TEST_DATABASE_URL` to a Postgres server.
2. In `handleRender` (`server/ai/renderRoute.js`), add a 50 ms delay as the first line of the last `finally` block. This only widens the existing window.
3. Run `npx vitest run server/ai/renderRoute.db.test.ts`.

## Expected
- All 33 tests pass, whatever the cleanup takes.

## Actual
- 8 of 33 fail with the delay. Without it, 3 of 3 local runs passed and CI fails at random.
- Errors: `ai_busy` instead of the expected answer; a leftover `tryon_renders` row; an `until()` timeout.
- Tests: "explicit redraw", "redraw replay", "replay of a refunded key", "two concurrent redraws", "a second render while one is in flight", "OpenAI 500", "Drive createFile throws", "garment over 2 MiB".

## Root cause
**Confirmed** (2026-12-29, unmodified `main` plus the delay, Postgres 16): `handleRender` sends the response inside `runPaidCall`, and only then deletes superseded renders, calls `abandonRender` and frees the render slot (`release`). Tests that send the next request or count rows right after the response race with that cleanup. The helper `tryonCount()` already polls for this reason, but these tests do not use it or need the slot too.

Open for the plan: a client that taps again immediately after a response can get the same short `ai_busy`. Decide whether that matters in the product or only in tests.

## Scope
- Make the affected tests deterministic. Check every test in the file for the same pattern, not only the 8 above. The consult found a ninth, "logs: ai_render carries only fixed fields", which passes silently.

## Out of scope
- Skipping, retrying or loosening a test.
- Changing the credit, spend or dedupe behaviour of the route.

## Acceptance criteria
- [x] Regression evidence: with the 50 ms delay, the file fails before the fix and passes after it (recorded in impl-log; the delay is not committed).
- [x] Without the delay, the file passes 20 consecutive runs against a real Postgres.
- [x] No assertion is removed or weakened.
- [x] All checks pass, with the DB tests running against a real Postgres.

## Technical notes
- Files: `server/ai/renderRoute.db.test.ts`; `server/ai/renderRoute.js` only if the plan shows a product race worth fixing. `server/**` is a High path.
- Other DB test files that call paid routes may share the pattern; list them as follow-ups.

## Notes / answers from Ming
- 2026-12-29: record and fix in a separate PR.

- 2026-12-29: Plan approved (Ming: "Duyệt plan BUG-020"), including the default that a short, uncharged `ai_busy` right after a render stays accepted.

## Handoff

### 2026-12-29 — claude — BLOCKED
- Agent calls: 2, about 166k tokens in total (software-architect 88k, planner 78k; input/output split not reported)
- Done: race reproduced and recorded; plan READY (test-only, `server/ai/renderRoute.db.test.ts`).
- In progress / next: Ming approves the plan (M-84), then implement, review and PR.
- Gotchas: wait per request, not for all requests; three tests hold one request open on purpose.

### 2026-12-29 — claude — DONE
- Agent calls: 3 since approval (implementer 49k tokens, security auditor 55k, reviewer not reported)
- Done: `post()` waits for its request's handler; one assertion added; review PASS on attempt 1; no security findings.
- In progress / next: Ming merges the PR.
- Gotchas: a local cluster needs password auth, or `server/migrate.cli.test.ts` fails. Watch `OutfitsModal.test.tsx:1220`: it failed once under load.
