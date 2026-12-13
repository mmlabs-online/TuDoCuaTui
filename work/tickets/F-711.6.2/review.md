## Attempt 1 — 2026-12-13
Verdict: REWORK

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`, no errors).
- `pnpm format:check`: exit 0. "All matched files use the correct format." (442 files)
- `pnpm build`: exit 0. "✓ built in 502ms"
- `pnpm test`, run with `TEST_DATABASE_URL` pointing at a throwaway PG16 cluster (`rev71162`, port 55450, scram-sha-256 for TCP) and `OPENAI_API_KEY` unset: exit 1. "Test Files 1 failed | 202 passed (203); Tests 1 failed | 2938 passed (2939)". Nothing was skipped, so the DB tests ran.
  - The one failure is the known flaky test, which predates this ticket: `server/ai/renderRoute.db.test.ts` › "redraw replay: same Idempotency-Key twice -> same renderId, 1 OpenAI fetch, debited once, no pending row left". It got `{ error: { code: 'ai_busy' } }` at line 350. This is a different case in the same file from the one impl-log names, with the same `ai_busy` symptom.
  - I re-ran that file alone 3 times and got "Tests 26 passed (26)" each time. `server/**` is untouched by this diff (`git diff --stat c40951d HEAD -- server/` is empty). It is not counted against this ticket.
  - The cluster was stopped and dropped afterwards. `pg_lsclusters` shows only the stock `main` cluster, down.
- My results match the impl-log's claims, apart from which test case flaked.

### Acceptance criteria
- [x] AC 1: `aiRenderAvailability` returns the right kind for every state, and a cost of 0 is tappable whatever the gates. Evidence: `tryOn.ts:20-41` checks `lookup.cost === 0` (render) before reading the credit load. Tests in `tryOn.test.ts` › "aiRenderAvailability" (lines 36-157) cover: free under every gate, nothing_to_draw, loading / load_error, gate order, text gates ignored, redraw cost. All pass.
- [x] AC 2: the reducer reaches `generating` only from a tap or a notice accept. Evidence from reading the code: `generating` is built in only three places.
  - `tryOn.ts:169` is `startPaid`, which is called only from TAP_RENDER, TAP_REDRAW and TAP_RETRY.
  - `tryOn.ts:298` is TAP_RETRY with `keyKept`.
  - `tryOn.ts:314` is ACCEPT_NOTICE.
  - The non-tap events cannot produce it. OPEN gives `looking`, or returns the same generating object for the same selection. CLOSE gives `idle`. LOOKUP_* give ready / done / blocked / failed. DECLINE_NOTICE returns `back`, whose type is `ReadyState | DoneState`, so it cannot be `generating`. RENDER_* give done / blocked / failed.
  - The table test `tryOn.test.ts:385-417` passes.
- [ ] AC 3: the key store degrades to memory when storage is blocked. FAILED, see Issue 1. Keep on unknown, mint after definitive, TTL and the cap of 10 do have passing tests (`renderOpKeys.test.ts:62-135`).
- [x] AC 4: the character choice and the notice flag persist per device and fall back safely. Evidence: `tryOnPrefs.test.ts` (8 tests) and `characters.test.ts`, including the server id parity test read as text (A22). All pass.
- [x] AC 5: boundaries hold. No new non-test file contains `/ai/render`, `/renders/`, `api/ai/render`, `images/edits` or `fetch(` (grep found nothing). `aiRender.boundary.test.ts` passes. No `server/` path is in the diff.
- [ ] AC 6: checks are green. They are green apart from the flake noted above, but PASS is withheld because of Issue 1.

Ming verification after merge: none (per the plan).

### Issues
#### Issue 1 — 🔴 blocker — idempotency / possible double charge (A7, AC 3)
- **Where**: `src/features/outfits/renderOpKeys.ts:59-76` (`load`) and `:78-88` (`save`). The gap in the tests is at `renderOpKeys.test.ts:137-156`.
- **Expected**: A7 says "blocked storage falls back to memory", and plan step 3 says "When writing throws, it keeps the array. So blocked storage still gives stable keys for the store's lifetime." A key kept after an unknown outcome must come back on the retry.
- **Actual**: `load()` uses `memory` only when `getItem` throws. When storage can be read but `setItem` throws (a full quota, or private modes that allow reads but refuse writes), `load()` re-reads storage: `null`, or an older list. It then ignores the minted key, so every `keyFor` mints a new key.
  - I reproduced it with this module and `storage: () => ({ getItem: () => null, setItem: () => { throw … } })`: `keyFor(fp)` → `k-1`, then `settle(fp, "unknown")`, then `keyFor(fp)` → `k-2`.
  - A retry after a network drop or `ai_busy` would then send a new Idempotency-Key. If the first op commits on the server, the server reserves and charges again, which breaks D59 (6), "never charges twice".
- **Fix instruction**:
  - Make the in-memory list authoritative once a write has failed. For example, keep `let writeFailed = false`, set it in `save`'s catch, and have `load()` use `memory` when `writeFailed` is true. Clear the flag on a later successful write if you want.
  - Add a test case to the "blocked storage" test with `{ getItem: () => null, setItem: boom }`, and one where `getItem` returns a stale list written earlier. In both, `keyFor` must stay stable after `settle(fp, "unknown")` and must change after `settle(fp, "definitive")`.

#### Issue 2 — 🟡 should-fix — `seq` can go backwards on DECLINE_NOTICE
- **Where**: `src/features/outfits/tryOn.ts:316-317`, with `:295-309` (TAP_RETRY keeps the `back` from before `generating`).
- **Expected**: impl-log justifies `seq` on every state "so it stays monotonic across CLOSE/OPEN". Late results are rejected only by matching `seq`.
- **Actual**: When TAP_RETRY leads to `needs_notice` (seq N+1, from `failed` N+1), its `back` is the earlier `ready`/`done` with seq N. DECLINE_NOTICE returns `state.back`, so `seq` drops to N, and the next OPEN or tap reuses N+1. I found no event still in flight that this lets through today (the N+1 request has already settled). But it contradicts the stated invariant and leaves a trap for slice 3's hook.
- **Fix instruction**:
  - Return `{ ...state.back, seq: state.seq }` from DECLINE_NOTICE.
  - Add a test: failed(render) → TAP_RETRY with the notice not accepted → DECLINE_NOTICE → `seq` is not lower than before.

#### Issue 3 — 🟡 should-fix — `done` dropped `lookup`, but redraw availability needs one
- **Where**: `src/features/outfits/tryOn.ts:57-66` (DoneState), `:25` (`lookup === null` → `checking`) and `:189` (a `checking` availability leaves the state unchanged).
- **Expected**: plan step 4 lists `done {…, lookup}`. A redraw from `done` needs `aiRenderAvailability(load, lookup, "redraw")` with a non-null lookup.
- **Actual**: `done` reached through RENDER_OK carries no lookup. Slice 3 would have to keep the lookup outside the reducer. Otherwise it passes `null`, gets `checking`, and TAP_REDRAW silently does nothing. impl-log says "renderId, stale, notShown and cached cover what slice 3 needs", but they do not cover the availability input.
- **Fix instruction**: restore `lookup: RenderLookup` on `done` as the plan says. Thread it from `looking`/`ready` through `needs_notice`/`generating`/`failed`, for example via `back`, which already carries a `ReadyState` holding the lookup. Add a test showing that a `done` reached through RENDER_OK exposes a lookup that, passed to `aiRenderAvailability(…, "redraw")`, returns `ready`.

### Judgement of the impl-log deviations
- **`seq` on every state, idle included**: accepted. Keeping `seq` through CLOSE is needed so that a CLOSE → OPEN cycle cannot accept a late result. It needs the fix in Issue 2 to actually hold.
- **`back` and `previous`**: accepted. `back` gives DECLINE_NOTICE a target without extra data. `previous` carries the old picture during a redraw (A6, A19). Both go a little beyond the plan's field list (the plan put `previous` only on `generating`, and `back` on `needs_notice`/`failed`), but they are internal to the new module and serve planned behaviour. Issue 2 is a side effect of `back`.
- **`done` without `lookup`**: not accepted as is, see Issue 3.

### A7 compared with `server/ai/paidCall.js`
Money safety holds: no code classed as `definitive` can come back while the server might still commit the op.
- **Definitive codes**:
  - `provider_unavailable` / `provider_bad_response` are refunded before the answer (`paidCall.js:178-183`), or come from the expire path, which refunds first (`:123-126`).
  - `ai_cap_reached` is refunded (`:154-157`).
  - 402 `credits_exhausted` / `welcome_pending` and 400 `op_key_mismatch` come from `mapReserve` (`:43-48`), so no op is reserved.
  - 404 / 409 / 400 / 429 come from `renderRoute.js:88-131` before `runPaidCall`.
  - A refunded key replays its error forever (`:58-66`), so minting a new key after these is correct.
- **Unknown codes**:
  - `ai_busy` is either "reservation in flight" (`:69`) or "no render slot" before any reserve (`renderRoute.js:127-128`). Keeping the key is correct in both cases.
  - `internal`, `db_unavailable`, a 200 with a bad body (`aiRender.ts:48`) and network/abort can follow a commit (`:186-188` commits before sending). Keeping the key is required.
  - A non-JSON proxy 5xx (for example a Cloudflare 524) maps to `internal` with status ≥ 500 (`aiRender.ts:128`), so it is kept.
- **Gaps to record (not blocking, both conservative)**:
  - 503 `server_misconfigured` is classed `unknown`. When it comes from `paidCall.js:155` the op is already refunded, so the same intent replays `server_misconfigured` for up to 15 min even after the config is fixed. The other sources (`renderRoute.js:87`, `:125`) come before any reserve. `definitive` would be safe in every case. A7 does not name this code, and the plan's test table chose `unknown`.
  - 408 `request_timeout` (`paidCall.js:166-168`) is only sent when the response is already destroyed, so the client really sees a network error. The op was refunded with `errorCode: "not_sent"`, which is not in `AI_ERROR_STATUS`, so a kept-key retry replays 502 `provider_unavailable`. The user sees one misleading failure, then a new key on the next tap. This is a server-side wart, not this ticket's.
  - A refunded 500 `internal` (route catch, `paidCall.js:204-208`) also locks the intent to replaying `internal` for up to 15 min. That is the trade-off A7 accepted.

### Rules (CLAUDE.md)
- No violations found in the code.
  - R1: no network or `fetch(`.
  - R3: no secrets.
  - R5: only fingerprint hashes, keys and timestamps are stored.
  - R6: the only Vietnamese strings are the character labels, in `src/constants/characters.ts`.
  - R7: only the planned files, plus workflow files.
  - R8: every module has unit tests.
- Process note for the orchestrator: the implementation commit also edits `work/backlog.md` (F-711.6.2 → REVIEW) on the ticket branch. CLAUDE.md / D16 says the board changes only on `main`.

### Blockers from review agents
None.

### Nits (do not block)
- The `only taps reach generating` table (`tryOn.test.ts:387-398`) does not include a `blocked` state or a redraw-origin `needs_notice`. The code is safe there, but adding them makes the test match its claim.
- `TAP_RETRY` without `keyKept` and with a `free` availability (`tryOn.ts:301-309` → `startPaid` → `:189`) leaves `failed` unchanged, so the retry tap does nothing. Slice 3 should then dispatch OPEN, or the reducer could go to `done`/`looking`.

### Follow-ups (out of scope)
- A24: add the new modules to the `vitest.config.ts` coverage thresholds.
- Consider classing 503 `server_misconfigured` as `definitive` in `renderOutcome`. This needs a note against A7 (see above).
- Server: make a replayed `not_sent` refund answer something clearer than 502 `provider_unavailable` (`paidCall.js:58-66`).
- The flaky `ai_busy` tests in `server/ai/renderRoute.db.test.ts`: both "replay of a refunded key" and "redraw replay: same Idempotency-Key twice" have flaked.

## Attempt 2 — 2026-12-13
Verdict: PASS

Reviewed `git diff 3793052 HEAD` (commit dfb97fd).

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0.
- `pnpm format:check`: exit 0. "All matched files use the correct format." (442 files)
- `pnpm build`: exit 0. "✓ built in 449ms"
- `pnpm test`, run with `TEST_DATABASE_URL` pointing at a throwaway PG16 cluster (`rev71162b`, port 55452, scram-sha-256 for TCP) and `OPENAI_API_KEY` unset: exit 1. "Test Files 1 failed | 202 passed (203); Tests 1 failed | 2942 passed (2943)". Nothing was skipped.
  - The one failure is the known flake: `server/ai/renderRoute.db.test.ts` › "redraw replay: same Idempotency-Key twice …", line 350. This time `a.renderId` was `undefined`, so the first request got the error (the `ai_busy` race) and the second one succeeded. Re-running the file alone 3 times gave "Tests 26 passed (26)" each time. `git diff --stat 3793052 HEAD -- server/ db/` is empty. It is not counted against this ticket.
  - The cluster was stopped and dropped afterwards. `pg_lsclusters` shows only the stock `main` cluster, down.

### Attempt 1 issues
- **Issue 1 (🔴 key store with a failing write): fixed.** `renderOpKeys.ts:58-65` adds `writeFailed`. `save` sets it in its catch (`:90`) and clears it after a successful write (`:88`). When it is set, `load()` uses `memory`. New tests `renderOpKeys.test.ts:159-182` ("write fails but read works") cover `getItem → null` and `getItem → stale list`, each with `setItem` throwing. In both the key stays stable across `settle(fp, "unknown")` and changes after `settle(fp, "definitive")`.
- **Issue 2 (🟡 `seq` on DECLINE_NOTICE): fixed.** `tryOn.ts:327` returns `{ ...state.back, seq: state.seq }`. The new test `tryOn.test.ts:277-289` checks failed → TAP_RETRY (notice not accepted) → DECLINE_NOTICE, and that `seq` stays at the failed state's seq. Two existing assertions changed from `toBe` to `toEqual`. That is correct, because the object is now a copy. Their seq is unchanged, since `needs_notice` from a TAP keeps the ready/done seq.
- **Issue 3 (🟡 `done` carries `lookup`): fixed.** `DoneState.lookup: RenderLookup` (`tryOn.ts:66`). It is set on all three `toDone` paths: LOOKUP_OK free (`:231-238`), TAP_RENDER free (`:265`) and RENDER_OK (`:341`, `state.back.lookup`, which works because both `Back` members now carry `lookup`). The new test `tryOn.test.ts:291-295` checks that a `done` reached through RENDER_OK gives `ready` for `aiRenderAvailability(…, "redraw")`.

### Do the new tests fail without the fix? (mutation check by reviewer)
I restored each non-test file to its 3793052 version, ran the matching test file, then restored HEAD. Afterwards `git status --porcelain` was identical to before (clean) and `git diff --quiet HEAD -- src` succeeded.
- `renderOpKeys.ts` reverted: "Tests 2 failed | 13 passed (15)". Both "write fails but read works" cases fail. Good.
- `tryOn.ts` reverted: "Tests 1 failed | 26 passed (27)". Only "DECLINE_NOTICE after a retry keeps seq from going backwards" fails.
  - "done reached through RENDER_OK keeps a lookup that makes redraw ready" **passes without the fix**. Without the field, `d.lookup` is `undefined`. `aiRenderAvailability` checks only `lookup === null`, and its redraw cost comes from `view.costs`, so it still returns `ready`.
  - The regression is still caught by the required checks: with the old `tryOn.ts`, `tsc --noEmit` fails with `tryOn.test.ts(294,45): error TS2339: Property 'lookup' does not exist on type 'DoneState'`. That is why this is a should-fix and not a blocker (see below).

### Acceptance criteria
- [x] AC 1: unchanged since attempt 1. Passing.
- [x] AC 2: unchanged. DECLINE_NOTICE still returns a `ReadyState | DoneState` spread, so it never yields `generating`. The table test passes.
- [x] AC 3: the key store degrades to memory when storage is blocked, including read-ok / write-fail. Evidence: `renderOpKeys.test.ts:159-182`, which passes and fails without the fix.
- [x] AC 4: unchanged. Passing.
- [x] AC 5: no `server/` path or network code in the diff. The boundary test passes.
- [x] AC 6: checks are green apart from the known unrelated flake.

Ming verification after merge: none (per the plan).

### Scope
The diff touches `renderOpKeys.ts`, `tryOn.ts`, their tests, `impl-log.md` and `ticket.md`. All of them are in the plan or are workflow files. No High path.

### Rules (CLAUDE.md)
No violations. R7: the fix is limited to the three issues. R8: each fix has a unit test.

### Issues
#### Issue 1 — 🟡 should-fix (non-blocking) — the `done.lookup` test passes at runtime without the fix
- **Where**: `src/features/outfits/tryOn.test.ts:291-295`.
- **Expected**: the test fails at runtime when `lookup` is missing from `done`.
- **Actual**: it fails only through `tsc` (see the mutation check above).
- **Fix instruction** (can ride along with slice 3): add `expect(d.lookup).toEqual(<the lookup passed to ready()>)`, or `expect(d.lookup).toBeDefined()`, before the availability assertion.

### Nits (do not block)
- `done.lookup` after RENDER_OK is the pre-render lookup: `renderId` is possibly `null` and `cost` is the first-render cost. Today it is only an availability input, and redraw cost comes from `view.costs`, so that is fine. A short comment on `DoneState.lookup` would stop slice 3 from reading `lookup.renderId` in place of `done.renderId`.
- The attempt 1 nits (the reach-generating table and TAP_RETRY with `free`) are still open.

### Follow-ups (out of scope)
- Carried over from attempt 1: the A24 coverage thresholds, classing 503 `server_misconfigured` as `definitive`, the server `not_sent` replay answer, and the flaky `ai_busy` tests in `server/ai/renderRoute.db.test.ts`.
