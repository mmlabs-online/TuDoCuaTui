## Attempt 1 — 2026-12-29
Verdict: PASS

### Checks (run by reviewer)
Own throwaway Postgres 16.16 on port 55433, `scram-sha-256`.
- format: `pnpm format:check` — exit 0, 511 files
- typecheck: `pnpm typecheck` — exit 0
- build: `pnpm build` — exit 0
- test (`TEST_DATABASE_URL` set): `pnpm test`
  - Run 1: 1 failed, 3564 passed. `src/features/outfits/OutfitsModal.test.tsx:1220` ("the notice accepted on one card is not shown on another": render called 0 times, expected 1). The reviewer was running other Vitest processes at the same time.
  - Run 2, nothing else running, no change made: 237 files passed, 3565/3565 tests, 0 skipped, exit 0. `renderRoute.db.test.ts` 33 passed, `migrate.cli.test.ts` 7 passed.
  - Not counted against this ticket: the diff changes nothing in `src/`, and run 2 is green. Load is the likely cause but was not proven; see Follow-ups.

### Acceptance criteria
- [x] With the 50 ms delay, the file fails before the fix and passes after it; delay not committed — reproduced in a temporary worktree:

  | Test file | Delay position | Result |
  |---|---|---|
  | `origin/main` | first in the last `finally` | 8 failed, 25 passed (the 8 tests in the ticket) |
  | HEAD with only `await handled` disabled | same | 9 failed, 24 passed (the ninth is "logs:") |
  | HEAD | same | 33 passed |
  | `origin/main` | before `if (completed) {` | 8 failed, 25 passed |
  | HEAD | before `if (completed) {` | 33 passed |

  `server/ai/renderRoute.js` is identical to `origin/main`.
- [x] 20 consecutive runs without the delay — 20/20 one after another, each `33 passed (33)`. This also covers the implementer's deviation (parallel batches).
- [x] No assertion removed or weakened — the diff removes no `expect`, adds no skip, retry or timeout, and adds one `expect` (`renderRoute.db.test.ts:779`).
- [x] All checks pass with the DB tests on a real Postgres — see Checks, run 2.

Ming verification after merge: none in the plan.

### Issues
None.

### Rules (CLAUDE.md)
No violations found.
- R7: the only file outside `work/` is the one in the plan; its High path `server/**` is named there and Ming approved the plan (M-84).
- `work/backlog.md` changes on this branch. `.claude/commands/bug.md` lines 46-47 allow this for a bug fixed on its recording branch.

### Code review
- The handler promise covers the cleanup: `server/app.js` and `server/api.js` await through to the `finally` in `handleRender`, and `X-Request-Id` is set before the first `await`.
- `post()` waits for its own request only, so tests that hold another request open do not deadlock. A missing id throws, so the race cannot return silently.

### Blockers from review agents
None at the time of writing; `security-review.md` is not present yet (trigger: `server/`).

### Nits (do not block)
- None.

### Follow-ups (out of scope)
- `src/features/outfits/OutfitsModal.test.tsx:1220` failed once in two full runs. `settle()` (line 135) flushes a single `act`, so it may be timing-sensitive. Watch CI; open a bug if it recurs.
- `server/ai/renderLookup.db.test.ts` has the same `start`/`post` helpers (already in impl-log).
