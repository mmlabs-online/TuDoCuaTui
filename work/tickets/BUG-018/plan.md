Status: READY

> Gate `plan-approval` (High path `server/**`): READY means the plan is complete. Implementation still waits for
> Ming's approval of this plan and of the assumptions A1–A8 below.

# Plan — BUG-018: Render replay with the same Idempotency-Key can get 503 ai_busy (flaky render route tests)

## Scope summary
Bug ticket. The scope reference is the bug report in `work/tickets/BUG-018/ticket.md`:

- Expected: "A replay with the same key returns the stored result (or the stored refunded error) every time, never
  `ai_busy` because the first request's after-response cleanup is still running."
- Scope: "Fix the cause above so a same-key replay never depends on the first request's cleanup timing (... or
  answer a known op key's replay before taking the slot), keeping D59(6): one provider call per key, no double
  charge." and "Make the two tests deterministic (no reliance on timing)."
- Out of scope: "Other render route behaviour, rate limits, slot sizes."

`work/decisions.md` D59(6): "One provider call per tap, no automatic retry. The client idempotency key replays the
stored result (`credit_ops`); concurrent requests for the same user and cache key make exactly one provider call. A
failed call refunds the user's credits".

### Root cause (confirmed, with one correction of detail)
The ticket's root cause holds. Checked against the code on `bug/BUG-018`:
- `server/ai/renderRoute.js:127-128` takes the per-user render slot (`renderSlots`, `createInFlight({perUser:1,
  total:2})`, `server/app.js:99`) before the claim (`:133-142`) and before `runPaidCall`'s replay check
  (`server/ai/paidCall.js:115-134`).
- `runPaidCall` sends the response inside the call: replay at `paidCall.js:132`, success at `:203`, refund at
  `:179-183` (refund first, then `s.fail`). The route then runs `deleteSupersededRenders` + `deleteRenderFiles`
  (`renderRoute.js:253-264`), and `finally` runs `abandonRender` (`:273-283`) before `release?.()` (`:284`).
- So a same-key replay sent as soon as the first response arrives can find the slot still held → 503 at `:128`.
- Refined from the consult (Findings 2 and 3): the claim race at `:142` happens only in the **refunded** case (the
  pending row lives until `abandonRender`). The **redraw** replay fails only through the slot: by then the first
  redraw's row is `ready`, so the replay claims a new `redrawClaimKey(base, newId)` and does not hit `:142`.
- Ledger state is final before any response: `credits.commit` runs before `sendJson` (`paidCall.js:187`), and
  `credits.refund` runs before `s.fail` (`:145`, inside `abandon`). `committed` and `refunded` are terminal
  (`credits.js:172-173`, `:142-147`). A lock-free read of `credit_ops` therefore gives the final answer for that key
  once the client has a response.
- Side note (not a change): `renderSlots` exempts `ownerSub` (`app.js:99`). Tests run with `ownerSub = null`
  (`app.js:55`), so the slot race shows up in tests and for non-owner users.

Fix: consult option (c). Answer a known `committed`/`refunded` `outfit_render` key **before** the slot and the claim,
through a read-only ledger lookup and a replay helper shared with `runPaidCall`. The slot keeps covering cleanup.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | A regression test reproduces the bug: it fails on `main` before the fix and passes after | Tests R1 and R2 (below) exist in `server/ai/renderRoute.db.test.ts`. `impl-log.md` has a section "Regression tests before the fix" containing the base commit SHA, the exact command, and the failing assertion lines (`expected 503 to be 200` for R1, `expected 503 to be 502` / `ai_busy` for R2) from a run on the unchanged code. The reviewer reruns both tests on the branch: they pass. Optional spot check: `git stash` the `server/ai/renderRoute.js` change, rerun R1/R2, and see them fail. |
| 2 | A same-key replay returns the stored result or the stored refunded error every time, never `ai_busy`; existing replay, refund and concurrency tests keep their assertions (1 provider call, debited once, no pending row left) | R1 and R2 pass. The existing tests at `renderRoute.db.test.ts:337` (redraw replay), `:357` (refunded replay), `:369` and `:389` (two instances), `:407` (second render in flight → `ai_busy`) and `:613` (OpenAI key unset → 409) pass with **no assertion changed**. `git diff` on the test file shows only additions (R1, R2, the stub Drive gate, the gated pool helper). |
| 3 | `server/ai/renderRoute.db.test.ts` passes 20 runs in a row locally | `impl-log.md` records the loop `for i in $(seq 20); do pnpm vitest run server/ai/renderRoute.db.test.ts \|\| { echo "FAIL run $i"; break; }; done` (with `TEST_DATABASE_URL` set) and its result: 20 passes, no `FAIL` line. The reviewer reruns it if a DB is available. |
| 4 | All checks pass | `pnpm format:check`, `pnpm typecheck`, `pnpm test` (with `TEST_DATABASE_URL` so the DB tests run, not skipped), `pnpm build`. |
| 5 | The `paidCall.js` change is a pure extraction: tag-photo (`photo_fill`) and suggest behave the same | `pnpm vitest run server/ai/paidCall.test.ts server/ai/tagPhoto.test.ts server/ai/suggestOutfits.test.ts server/ai/outfitSuggest.test.ts server/ai/suggestCache.test.ts server/ai/suggestCache.db.test.ts server/ai/routes.test.ts` passes with no assertion changes in those files (except the new helper tests added to `paidCall.test.ts`). The reviewer reads the `runPaidCall` diff: the replay branch keeps the same order (respond → expire → getInput → hash compare → `done("ok")` → `sendJson`) and the same status codes. |
| 6 | `credits.find` is read-only and RLS-scoped (R8: new data-layer logic has tests) | New tests in `server/ai/credits.db.test.ts` (listed below). |

## Ming verification after merge
- Watch the next few CI runs of `ci` on `main` and on open PRs: no `ai_busy` failure in `renderRoute.db.test.ts`.
- Open question 3 from the consult: if a "2 s timeout" shows up again in CI, read that log. This analysis does not
  explain it (it may be the `tryonCount`/`until` polling limit, 200 × 10 ms, reached after an `ai_busy` answer).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/renderRoute.db.test.ts` | Add R1 and R2. `stubDrive` (`:56-84`) gets an optional `deleteGate` (and a `deleteDone` counter). Add a small `gatedPool(pool)` helper next to `start` (`:112-127`). Existing tests unchanged. | AC1, AC3 | yes (`server/**`) |
| `server/ai/credits.js` | Add `find(userId, opKey)` to the object returned by `createCreditLedger` (`:170-259`): `needUser`, `needKey`, then `withUser(pool, userId, c => findOp(c, userId, opKey), { readOnly: true })`, then `toOp(row, now())` or `null`. No lock, no `ensureGrants`. | The route needs a read-only op lookup; `findOp` (`:118-124`) is internal and only runs under the lock inside `reserve` | yes |
| `server/ai/credits.db.test.ts` | Tests for `find` (new `describe("find (BUG-018)")`). | R8 | yes |
| `server/ai/paidCall.js` | Extract the non-expire part of the replay branch (`:119-133`) into an exported `answerReplay(s, op)`. `runPaidCall` keeps the expire check (`:123-126`) and then calls the helper. Pure extraction, no behaviour change. | One copy of the replay rules for `runPaidCall` and the route (consult Risk "Two copies") | yes |
| `server/ai/paidCall.test.ts` | Unit tests for `answerReplay`. | R8 | yes |
| `server/ai/renderRoute.js` | Early replay branch after the free-answer branch (`:121-123`) and the `drive`/`folders` check (`:125`), before `tryAcquire` (`:127`). Move the `present` and `getInput` callbacks (`:160-206`) into local consts so the early branch and `runPaidCall` use the same ones. Update the header comment (`:5-7`) to mention the replay step. | The fix | yes |
| `work/tickets/BUG-018/impl-log.md` | Regression run before the fix, 20-run loop, checks. | AC1, AC3 | no |

No other file. `server/app.js`, `server/inflight.js` and `server/ai/renders.js` are **not** changed.

## Data model / migration
None. `credits.find` reads `credit_ops` with the existing columns (`OP_COLUMNS`, `credits.js:114-115`) under the
existing RLS (`withUser`).

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| POST | `/api/ai/render` | unchanged (`{itemIds, characterId, redraw?}`, `Idempotency-Key` required) | unchanged shapes | Same codes. Change: a key whose `outfit_render` op is `committed` or `refunded` is answered (200 stored `{renderId, cached:false, stale:false, notShown}`, 400 `bad_request` on a hash mismatch, or the stored refunded error) **before** the slot (503 `ai_busy`), the rate limiter (429) and the shared-key check (`appKeys.open`). See A1, A2. | signed-in user, own ops only (RLS) |

## Tests to write
| Test (file › name) | Covers |
|---|---|
| **1. (regression, first)** `renderRoute.db.test.ts` › "BUG-018 R1: redraw replay while the first request is still deleting the old file -> same renderId, not ai_busy" | AC1, AC2: slot race (`renderRoute.js:127-128`) |
| **2. (regression)** `renderRoute.db.test.ts` › "BUG-018 R2: refunded replay while the first request is still abandoning its claim -> same 502 provider_unavailable, not ai_busy" | AC1, AC2: slot race plus the claim race (`:142`) |
| `credits.db.test.ts` › "find: unknown key -> null; creates no grant row and no op row" | `find` read-only, no `ensureGrants` |
| `credits.db.test.ts` › "find: reserved, committed (requestHash, result) and refunded (errorCode) ops are returned like reserve's replay op; an expired reservation has expired: true" | `toOp` mapping |
| `credits.db.test.ts` › "find for user B never returns A's op (RLS); invalid user id or op key throws before the pool is touched" | RLS, `needUser`/`needKey` |
| `paidCall.test.ts` › "answerReplay: committed + matching hash -> done('ok') and present(op.result) sent; getInput called once with {replay:true}" | helper |
| `paidCall.test.ts` › "answerReplay: committed + other hash -> 400 bad_request; getInput not ok -> its status (reject when close)" | helper |
| `paidCall.test.ts` › "answerReplay: refunded with a known errorCode -> that code; unknown/null -> 502 provider_unavailable; reserved, not expired -> 503 ai_busy with Retry-After 5; unread() true -> reject instead of fail" | helper, same mapping as `replayAnswer` (`paidCall.js:56-70`) |

### R1 (redraw replay, cleanup held open)
1. `stubDrive`: add `deleteGate: null as Promise<void> | null` and `deleteDone: 0` to `st`. `deleteFile` pushes to
   `st.deleted` **first**, then `if (st.deleteGate) await st.deleteGate`, then deletes the file and increments
   `st.deleteDone`. With no gate armed, behaviour is unchanged for every existing test.
2. `start()`, `seed(OWNER_A, ["dress"])`, first normal tap (no gate). Then `fetches.length = 0` and record `bal`.
3. Arm the gate (`let open!: () => void; sd.st.deleteGate = new Promise(r => (open = r))`) and POST
   `redraw: true` with key K. Expect 200, `cached:false`, new `renderId` (call it `a`).
4. `await until(() => sd.st.deleted.length === 1)`. This proves the first request is inside `deleteRenderFiles`,
   so it still holds the slot.
5. POST `redraw: true` with K again. Expect **200** and `{renderId: a.renderId, cached: false}`. On unchanged code
   this is deterministically 503 `ai_busy` (`:128`).
6. `open()`, `await until(() => sd.st.deleteDone === 1)`. Assert: `fetches` length 1, `bal - balance` = 13,
   `await tryonCount(1)` = 1, `select state from tryon_renders` = `[{state:"ready"}]`.

### R2 (refunded replay, `abandonRender` held open)
1. `gatedPool(pool)` returns `{ pool: wrapper, entered: Promise<void>, open: () => void }`. `wrapper.connect()` calls
   `pool.connect()` and returns a proxy of the client. Its `query(text, values)` waits on the gate **once** (first
   match only) when `typeof text === "string" && text.startsWith("delete from tryon_renders where id = $1")` (the
   `abandonRender` SQL, `renders.js:143`), after resolving `entered`. Every other property (`release` included) is
   passed through and bound to the real client. `wrapper.query` is bound to `pool.query`. `wrapper.end` is a no-op
   (the shared `pool` is ended in `afterAll`). Cast it to `ReturnType<typeof createPool>` for `start({ appPool })`.
2. `start({ appPool: g.pool })`, `seed(OWNER_A, ["dress"])`, `respond = () => new Response("{}", { status: 500 })`,
   record `bal`.
3. POST with key K. Expect 502 `provider_unavailable`.
4. `await g.entered`. The first request is now in `finally`: the slot is held and the pending row still exists.
5. POST with K again. Expect **502 `provider_unavailable`**. On unchanged code this is 503 `ai_busy` (`:128`).
6. `g.open()`, then assert: `fetches` length 1, balance equals `bal`, `await tryonCount(0)` = 0 (no pending row),
   `select state from credit_ops` = `[{state:"refunded"}]`.

No sleeps beyond the existing `until`/`tryonCount` polling, and no production test hooks.

### How the implementer records the failure before the fix
1. Write R1 and R2 (and the `stubDrive`/`gatedPool` test helpers) **first**, before touching any production file.
2. Run `TEST_DATABASE_URL=… pnpm vitest run server/ai/renderRoute.db.test.ts -t "BUG-018"` on the unchanged code
   (base: current `main` = branch point of `bug/BUG-018`).
3. Paste into `impl-log.md` under `## Regression tests before the fix`: the base SHA (`git rev-parse HEAD`), the
   command, and the failing assertion lines for both tests (expected: status 503 / `ai_busy` where 200 / 502 is
   expected). Both must fail. If either one passes on unchanged code, stop and report (the test does not reproduce the
   bug).
4. Commit the tests in a first commit `BUG-018: add failing regression tests for same-key render replay`, then the fix
   in a second commit. The reviewer can check out the first commit to see the failure.

## Approach
1. **Tests first** (see above), record the failure.
2. **`credits.find`** in `credits.js`: a read-only `withUser` transaction (`{ readOnly: true }`, `db.js:80`) that runs
   `findOp` and maps through `toOp(row, now())`. Returns `CreditOp | null`. JSDoc it as a lock-free read that is only
   reliable for terminal states (`committed`, `refunded`). Add the `find` tests.
3. **`answerReplay(s, op)`** in `paidCall.js`. Take a `Pick<PaidCall, "res" | "unread" | "reject" | "fail" | "done" |
   "getInput" | "present">` and a `{ state, expired, errorCode, requestHash, result }` op. Body, moved verbatim from
   `:121-133`:
   - build `stop` the same way as `:109-110`;
   - `a = replayAnswer(op)`; `respond` → `stop(...)`;
   - `getInput({ replay: true })`, then the `close`/`reject`/`fail` handling, then the hash compare → `s.fail(400,
     "bad_request")`;
   - `s.done("ok")`, then `if (!res.destroyed) sendJson(res, 200, present(op.result))`, where `present = s.present ??
     identity`.

   `runPaidCall` keeps its expire check (`:123-126`) **before** calling the helper and returns
   `answerReplay(s, op)`. Because `respond` and `expire` are mutually exclusive in `replayAnswer`, swapping their check
   order changes nothing. If the helper is given an `expire` op, it treats it as a programmer error (`throw new
   Error("expired op")`). The route never passes one, and `runPaidCall` handles it first. Add the helper tests.
4. **`renderRoute.js`**:
   - Hoist `present` and `getInput` (today inline at `:160-206`) into consts declared after the `drive`/`folders`
     check (`:125`). This keeps TypeScript's narrowing of `drive`/`folders` inside the closures.
   - Pass them to `runPaidCall` unchanged.
   - Insert the early branch right before `tryAcquire` (`:127`):
     ```js
     // A key whose render op is settled (committed or refunded) answers from credit_ops: no slot, limiter, key or
     // claim, so a replay never waits on the first request's cleanup (BUG-018, D59(6)).
     if (ai.credits && typeof ai.credits.find === "function") {
       const op = await ai.credits.find(userId, key.opKey);
       if (op && op.kind === "outfit_render" && (op.state === "committed" || op.state === "refunded")) {
         return answerReplay({ res, unread: () => false, reject, fail, done, getInput, present }, op);
       }
     }
     ```
   - Everything else (null, `reserved` in flight, expired, other kind) falls through to today's path unchanged.
   - Keep `release()` in `finally`. Do not touch `deleteSupersededRenders` or the cleanup order.
   - DB errors from `find` are thrown into the existing `catch` (`:265-270`), the same as other DB calls.
5. Run the paid-call neighbours (AC5), the 20-run loop (AC3) and all checks (AC4). Record them in `impl-log.md`.

CLAUDE.md rules:
- **R7**: the plan only adds the replay branch. The Finding 6 fix is a follow-up (A5).
- **R8**: `find` and `answerReplay` get tests. The existing assertions stay.
- **R3**: no secret touched. The early branch never opens the shared key.
- **R1, R2, R4, R5, R6, R9**: not affected (no client, schema, photo path, derived value, UI copy or layout change).
- Logs: the early branch logs through the same `done` with fixed fields (`info.cache` stays `"none"` for such a
  replay; today a redraw replay logs `"miss"`). This is a cosmetic log difference and leaks no key or id.

## Specialist input used
`consult-software-architect.md`:
- Adopted: option (c) alone (Recommendations); the `credits.find` read (How to build 1); the shared helper (2); the
  early branch placement and fall-through rules (3, 4); leaving the slot alone (5); regression tests R1 and R2 as
  described (with the test-side detail that the gated client also passes `release` through and the gate is one-shot);
  keeping `:337` and `:357` as they are; the 20-run loop; the `typeof ai.credits.find === "function"` guard (Risk
  "Fake ledgers"); running the photo_fill/suggest tests (Risk "High path").
- Rejected: options (a), (b) and (d), for the reasons in the consult table: (a) is invasive, (b) is only half a fix
  (`abandonRender` is async, so the `:142` race stays), (d) is out of scope.
- One refinement: the helper excludes the `expire` action (it stays in `runPaidCall`). This way the route can never
  issue a refund from the early branch, and `runPaidCall` keeps its exact order.

## Assumptions
Recommended defaults for Ming. Each one can be confirmed or overridden at plan approval.

1. **A1: Replays skip the rate limiter (`renderRoute.js:129`).** A settled key is answered before
   `ai.limiter.check`, so replaying it spends no limiter token. The cost is a `resolveRender` plus one indexed
   read-only select, with no provider, Drive or ledger write. That is the same exposure as today's free cache hits,
   which also skip the limiter (`:121-123`). **Default: accept.**
2. **A2: Replays no longer depend on `appKeys.open`.** Today `runPaidCall` opens the shared OpenAI key before
   `reserve` (`paidCall.js:113-114`), so a replay with the key unset or broken answers 409/503. After the fix, a
   `committed` or `refunded` render replay answers from `credit_ops` even then. This is visible but arguably more
   correct: the stored answer needs no key. A fresh key still gets 409 `not_configured` (test `:613` unchanged). The
   text kinds (`photo_fill`, `suggest`) keep today's order, because `runPaidCall` is unchanged for them. **Default:
   accept.**
3. **A3: The early branch sits after the free-answer branch (`:121-123`)** and after the `drive`/`folders` check
   (`:125`). A normal-tap replay with a ready render still answers `cached:true` through the free path, as today, so
   nothing changes outside scope. Putting the branch first would make every committed replay return its stored body
   even when a newer ready render exists. That is a behaviour change the ticket does not ask for (consult open question
   2). **Default: after the free-answer branch.**
4. **A4: A kind-mismatched op falls through.** If `find` returns an op whose `kind` is not `outfit_render` (the
   client reused a tag/suggest key), the route does not answer early. It continues to the slot, the claim and
   `runPaidCall`, whose `reserve` returns `op_key_mismatch` → 400 `bad_request` (`paidCall.js:46`, `:116-117`), as
   today. One source for that answer (consult open question 4). Note: on this path a mismatched key still takes the
   slot and a limiter token, as today. **Default: fall through.**
5. **A5: The `deleteSupersededRenders` "newer render" issue is a follow-up, not in scope.** `renders.js:270-281`
   deletes every *ready* row of the same photo set and character except `keepId`. It does not check "older than
   keepId", so a late cleanup could delete a newer render (consult Finding 6). Today the slot held through cleanup
   prevents this on one instance, and this plan keeps it that way. Proposed follow-up (`T-xxx`): delete only rows with
   `ready_at` earlier than the kept row's. That would also cover the two-instance case and would make an earlier slot
   release safe later. **Default: record as a follow-up in `impl-log.md` and the PR; do not fix here (R7).**
6. **A6: Bug test level.** `loop.config.md` names unit tests (Vitest, jsdom) as the bug test level. This bug lives in
   the Node API with real Postgres, and the ticket's technical notes say "Test level: DB test (real Postgres), per the
   F-711.4 tests". R1/R2 are DB tests in `renderRoute.db.test.ts`. They are skipped without `TEST_DATABASE_URL`, so
   the regression record and the 20-run loop must run with it set. **Default: DB test level.**
7. **A7: Different-key follow-ups can still race.** A *new* key sent within milliseconds of a failure or redraw can
   still get `ai_busy` while the first request finishes cleanup. This is intended (the slot covers cleanup), and the
   client retries only on tap (F-711.6.2 A7). **Default: accept, no change.**
8. **A8: Hotspots.** No other ticket is `IN_PROGRESS`, `REVIEW` or `DONE` on the board (`work/backlog.md`: only
   BUG-018 is open, in `PLANNING`). `paidCall.js` is shared with tag-photo and suggest, so its change is limited to
   the extraction and covered by AC5. `credits.js` gains one method and no existing method changes. **Default: no
   rebase expected.**

## Blocking questions
None.

## Split proposal
None. Estimated diff: about 50 production lines (`credits.js` ~15, `paidCall.js` ~20 net, `renderRoute.js` ~15 plus
the moved callbacks) and about 150 test lines.
