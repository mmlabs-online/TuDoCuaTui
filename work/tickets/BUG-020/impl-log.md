## Attempt 1 — 2026-12-29

### Files touched
| File | Required because |
|---|---|
| `server/ai/renderRoute.db.test.ts` | `post()` returns only after the route's cleanup, which removes the race; one added assertion stops the "logs:" test passing on `ai_busy` |

`server/ai/renderRoute.js` was edited only temporarily for the evidence runs and restored (`git diff --exit-code main -- server/ai/renderRoute.js`: exit 0).

### Tests added / changed
- `server/ai/renderRoute.db.test.ts` › helpers `start()` and `post()`, `beforeEach`, the `tryonCount` comment
- `server/ai/renderRoute.db.test.ts` › "logs: ai_render carries only fixed fields..." (added `expect` for `render_store_failed`)

### Evidence (throwaway Postgres 16 on port 55432; CI uses 17)
**A. Before the fix, 50 ms delay first in the last `finally`, test file untouched:** `Tests 8 failed | 25 passed (33)`
- explicit redraw
- redraw replay
- replay of a refunded key
- two concurrent redraws
- a second render while one is in flight
- OpenAI 500
- Drive createFile throws
- garment over 2 MiB in Drive

**B. Same delay, only the new assertion added:** `Tests 9 failed | 24 passed (33)`. The ninth is the "logs:" test:
`AssertionError: expected [ { event: 'ai_render', …(8) }, …(5) ] to deep equally contain { event: 'render_store_failed', …(2) }`
50 ms was enough; the 250 ms fallback in the plan was not needed.

**C. After the fix:**
- delay still in the `finally`: `Tests 33 passed (33)`
- delay moved to just before `if (completed) {`: `Tests 33 passed (33)`

**D. Delay removed, 20 clean runs:** `20/20`, each `Tests 33 passed (33)`.
Deviation from the plan: run as 5 batches of 4 parallel processes (caller's instruction, to keep commands short), not one after another.

### Checks (actual output summary)
- format: `pnpm format` changed nothing further
- typecheck: `pnpm typecheck` exit 0
- format:check: "All matched files use the correct format." (511 files)
- test (`TEST_DATABASE_URL` set): `Test Files 237 passed (237)`, `Tests 3565 passed (3565)`
  - First run: `1 failed | 3564 passed`, `server/migrate.cli.test.ts` "exit 1 on wrong password". Cause: the cluster was created with `trust` auth (plan step 1), which accepts any password. Rerun after switching the throwaway cluster to `scram-sha-256`; no code or test changed.
- build: `pnpm build` exit 0

The cluster at `/tmp/bug020-pg` was stopped and removed.

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- `server/ai/renderLookup.db.test.ts` has the same `start`/`post` helpers; share the fix if a test that draws twice is added.
- `server/isolation.db.test.ts`: tag-photo and suggest-outfits calls were rated negligible risk by the consult, not reviewed test by test.
- A plan or local setup for DB tests should use password auth, not `trust`, so `server/migrate.cli.test.ts` passes.

### Scope self-check
- Could the diff be smaller? No.
- Diff size: +30 / -14 lines (test file)
- No `expect` removed; no skip, retry or timeout added.
