## Attempt 1 — 2026-12-12

Plan F-711.4 (approved with defaults A1-A14). No commit made (asked not to). Postgres 16 was set up for the DB tests and removed afterwards.

### Files touched
| File | Required because |
|---|---|
| `server/ai/renderPlan.js` (new) | `parseRenderBody`, `planGarments`, `renderCacheKey`, `redrawClaimKey`, `renderRequestHash`, `isStaleRender`, timing constants (AC 5, 6) |
| `server/ai/renderPlan.test.ts` (new) | R8 unit tests for the above |
| `server/ai/renderRoute.js` (new) | `handleRender`: the route (AC 1-6) |
| `server/ai/renderRoute.db.test.ts` (new) | Route against real Postgres via `createApp` (AC 1-5, isolation) |
| `server/ai/renders.js` | `loadRenderSources`, `findLatestRender`, `deleteSupersededRenders`; order comment fixed |
| `server/ai/renders.db.test.ts` | Tests for the three new functions |
| `server/ai/paidCall.js` | Additive: optional `present(result)` (default identity) at the two `sendJson` sites; `getInput({replay})` |
| `server/ai/paidCall.test.ts` | Hook and flag tests; existing tests unchanged |
| `server/ai/openai.js` | `checkRenderInputs` (extracted, `buildRenderForm` calls it); `parseRenderResponse` / `openAiRenderCall` return `usage` |
| `server/ai/openai.test.ts` | `checkRenderInputs`, `usage`, form size bound |
| `server/ai/readCapped.js` | `readBytesCapped(stream, maxBytes)` |
| `server/ai/readCapped.test.ts` | Under, over (cancelled) and aborted cases |
| `server/ai/outfitSuggest.js` | `arrange` exported (one word) |
| `server/ai/rateLimit.js` | `render` limits (20 / 24 h per user, 200 / 24 h global) |
| `server/ai/routes.js` | `AiContext` typedef: `renderSlots`, limiter kind `render` |
| `server/app.js` | `renderSlots: createInFlight({ perUser: 1, total: 2, exempt: ownerSub })` |
| `server/api.js` | `POST /api/ai/render` match and dispatch |
| `server/ai/cutover.test.ts` | `renderRoute.js` in the runner test; code-path test for AC 6 |
| `server/README.md` | One paragraph for the route |

### Tests added / changed
- `renderPlan.test.ts`: parseRenderBody (valid / invalid), planGarments (slots, no photo, invalid outfits, all category combinations never > 4 garments), renderCacheKey (incl. a fixed vector, checked against an independent sha256), redrawClaimKey, renderRequestHash, isStaleRender, timing order.
- `openai.test.ts`: checkRenderInputs vs buildRenderForm table, 4 x 2 MiB + 400 KiB form size bound, parseRenderResponse usage.
- `readCapped.test.ts`: readBytesCapped under / over / aborted.
- `paidCall.test.ts`: present hook (raw result committed), replay flag and no second call, default identity.
- `renders.db.test.ts`: loadRenderSources, findLatestRender, deleteSupersededRenders.
- `renderRoute.db.test.ts` (24 tests): miss draws once; hit; stale hit after character bump; normal replay; redraw (old kept until new ready, then deleted); redraw replay; refunded replay; two app instances (two pools) one fetch; two concurrent redraws one fetch; in-flight slot busy while a hit still answers; OpenAI 500 refund; Drive write failure refund; over-size and non-JPEG garment `not_sent`; no photos; notShown order; invalid outfit / missing id / bad bodies / missing key / 413; lease lost; foreign items 404; key unset 409; character missing 409; insufficient credits 402; log fields.
- `cutover.test.ts`: renderRoute uses the runner and calls no reserve / commit / refund / settle; `openAiRenderCall` and `buildRenderForm` referenced only in the allowed files; `handleRender` only in `api.js`; no `src/` file names the route; no timers in the route.

### Checks (actual output summary)
Run with `TEST_DATABASE_URL` pointing at a local Postgres 16 (scram-sha-256 password auth, own data dir under `/var/lib/postgresql`, stopped and deleted afterwards).
- typecheck: `tsc --noEmit && tsc -p tsconfig.server.json` exit 0
- format:check: "All matched files use the correct format." exit 0
- test: `Test Files 193 passed (193)`, `Tests 2779 passed (2779)`, 0 skipped. DB files ran, including `renderRoute.db.test.ts` (24 tests, two-instance concurrency tests among them), `renders.db.test.ts` (18) and `migrate.cli.test.ts` ("exit 1 on wrong password").
- build: exit 0 (`built in 449ms`)

### Out-of-plan files
None.

### Deviations from the plan text
- `planGarments(rows)` takes no `arrange` argument; it imports the exported `arrange` directly (smaller, same behaviour).
- `checkRenderInputs` returns `{ refExt } | null` (not a boolean) so `buildRenderForm` needs no second check.
- `usage` is `{ inputTokens, outputTokens, imageTokens }` or `null` (all three must be valid, else null).
- The "two processes" test uses two `createApp` instances with separate pools in one test process; each has its own `renderSlots` and in-memory limiter, so correctness rests on the DB claim as intended.
- The route answers before it frees a claim (`abandonRender`) and before it deletes superseded renders, so the DB tests poll for those two cleanups.
- `folders` is cast to `any` when passed to `storeRenderFile` (its typedef says `resolve` returns `Promise<string>`; the resolver's typedef says `string | null`; at runtime `create` defaults to true).

### Follow-ups (noticed, not done)
- `renderFiles.js` `storeRenderFile` typedef for `folders.resolve` could be widened to `string | null` (or the resolver typed per call) to drop the cast.
- A13 items stay for F-711.5 (photo deleted mid-render, `nosniff` + exact Content-Type on the serve route) and F-711.6 (pre-tap cost lookup).
- The serialised `credit_ops` replay of a normal-tap key is served as a hit (`cached: true`), by design (A1); F-711.6 should not rely on `cached: false` for a replay of a paid tap.

### Scope self-check
- Could the diff be smaller? No; every file is on the plan's list and each production change has a test.
- Diff size: tracked files +480 / -20 (tests and README included); new files `renderPlan.js` 113 + `renderRoute.js` 304 production lines, `renderPlan.test.ts` 202 + `renderRoute.db.test.ts` 656 test lines.
