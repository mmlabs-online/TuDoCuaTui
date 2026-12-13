# Consult: software-architect (BUG-018)

BUG-018 consult (software architect, read-only)

## Findings

1. **Slot race (renderRoute.js:127-128).** The route takes the per-user render slot (`createInFlight({perUser:1,total:2})`, server/app.js:99; it is not injectable) before the claim and before `runPaidCall`'s replay check (paidCall.js:115-133). `release()` only runs at :284, after three things: `runPaidCall` has already sent the response (paidCall.js:132 replay, :203 success, or `s.fail` on refund), the cleanup at :253-264 has finished, and `abandonRender` at :275 has finished. A same-key replay that arrives during that window gets 503 at :128.

2. **Claim race (:142). This one only hits the refunded case.** On failure, `runPaidCall` refunds and then responds (paidCall.js:179-183). The pending `tryon_renders` row stays until `abandonRender` in `finally`. The replay hashes to the same base `cacheKey`, so `claimRender` sees the pending row (lease not expired) and returns `busy`, which gives 503 at :142. Test :357 can fail at :128 or at :142.

3. **Redraw replay (:337) fails only through the slot.** By the time the response goes out, the first redraw's row is already `ready`. The replay's `resolveRender` therefore sees `latest` as the new row and claims a new key, `redrawClaimKey(base, newId)`. It gets the claim, `runPaidCall` sees `replay`/`committed`, and it answers the stored `{renderId}`. `finally` then abandons that extra pending row. So the only race here is the slot held across `deleteSupersededRenders` + `deleteRenderFiles` (Drive). The replay also does needless work today: it takes a slot, a rate-limit token and a claim it never needs.

4. **Ledger state is final before any response.** `credits.commit` runs before `sendJson` (paidCall.js:187) and `credits.refund` runs before `s.fail` (:145). Both `committed` and `refunded` are terminal: `reserve` says "a refunded or expired key stays terminal", and commit needs a live reservation. So once the client has a response, a lock-free read of `credit_ops` gives the final answer for that key.

5. **There is no read-only op lookup.** `createCreditLedger` (credits.js:127-) exposes `reserve`/`commit`/`refund`/`balance`. `findOp` is internal and runs under the user lock inside `reserve`. Calling `reserve` early is not an option: for a new key it would create a reservation before the slot check, which breaks ":126 a busy answer never consumes quota".

6. **`deleteSupersededRenders` (renders.js:273) can delete a newer render.** It deletes every *ready* row of the same photo set and character except `keepId`; pending rows are safe. It does not check "older than keepId". On one instance, holding the slot through cleanup is what stops a second redraw from finishing and then being deleted by the first request's late cleanup.

## Recommendations

**Recommended: (c) alone. (a) and (b) are not recommended.**

| Option | Fixes :337 | Fixes :357 | Safety (D59(6), slot cap) | Simplicity |
|---|---|---|---|---|
| (a) release slot + abandon claim before the response | yes | yes | No double call. But the slot no longer covers cleanup (Finding 6) | Poor: needs an async "before respond" hook in the shared runner (3 kinds, about 10 exit paths) plus reordering the route's catch/finally |
| (b) release right after the response, before cleanup | yes (slot release is sync right after `await runPaidCall`, no I/O in between) | **no**: `abandonRender` is async, so the :142 claim race stays | Same cleanup weakness as (a) | Easy for the slot, but only half a fix |
| (c) answer a known committed/refunded key before slot and claim | yes | yes | Best: no provider call, no reserve, no spend, no slot. Terminal states cannot change, so a lock-free read is race-free | Small: one ledger method, one early branch |
| (d) (c)+(b) | yes | yes | Brings back the Finding 6 weakness for a gain outside this ticket | Out of scope (R7) |

**How to build (c):**

1. **New ledger read.** Add `credits.find(userId, opKey)` to credits.js: a read-only `withUser(..., {readOnly:true})` select returning `CreditOp | null` through `toOp`, with no lock. Add a DB test for it (R8).
2. **Shared replay helper.** Pull the committed/refunded handling of `runPaidCall`'s replay branch (paidCall.js:119-133) into one exported helper in paidCall.js. It takes `op` plus the same `s` callbacks: `replayAnswer`, then `getInput({replay:true})`, then the hash compare (400 on mismatch), then `present(op.result)`. Both `runPaidCall` and the route call it, so the replay rules exist in one place.
3. **Early branch in renderRoute.js.** Put it after the free-answer branch (:121-123) and right before `tryAcquire`:
   - if `ai.credits` exists and `find` returns an op with `kind === "outfit_render"` and `state` `committed` or `refunded`, answer through the helper and return;
   - otherwise (null, `reserved`/in flight, expired, or a different kind) fall through to today's path unchanged. That keeps the `expire`→refund logic, the `ai_busy` answer for an in-flight key, and `op_key_mismatch`→400 where they are now.
4. **Keep the free-answer branch first.** That way a normal-tap replay still answers `cached:true` as it does today, with no behaviour change outside scope.
5. **Leave the slot alone.** Keep `release()` in `finally`, still covering cleanup.

**How this meets the acceptance criteria:**
- **AC1 (regression test, see below):** both new tests fail on main and pass after the fix.
- **AC2 (expected behaviour; existing assertions kept):** :337 now gets `{renderId: a.renderId, cached:false}` with no slot and no extra pending row, so "no pending row left" holds directly. :357 gets 502 `provider_unavailable` straight from the stored `error_code`. The concurrency tests (:369, :389) never go through the new branch, because their second request uses a fresh key.
- **D59(6):** a replay can never reach the provider or the ledger write path.

**Deterministic regression tests** (renderRoute.db.test.ts; no sleeps, no production hooks):

- **R1: redraw replay with the cleanup held open.**
  - In `stubDrive`, add an optional gate: `deleteFile` pushes to `st.deleted` *first*, then `await st.deleteGate`.
  - Do a first tap. Then arm the gate and POST a redraw with key K. Expect 200: the response comes back while cleanup is blocked deleting the old file.
  - `await until(() => sd.st.deleted.length === 1)`. This proves the first request is still inside cleanup and so still holds the slot.
  - POST the redraw again with K. Expect 200, the same `renderId`, `cached:false`. On main this is deterministically 503 `ai_busy`.
  - Release the gate and assert: 1 fetch, debited 13 once, `tryonCount(1)`, one `ready` row.
- **R2: refunded replay with `abandonRender` held open.**
  - `start({appPool})` with a wrapper pool. `inTx` uses `pool.connect()` (db.js:52), so wrap `connect()` to return a client whose `query` waits on a gate when the text starts with `delete from tryon_renders where id = $1` (the `abandonRender` SQL, renders.js:143) and signals `entered`. Pass `end`/`query` through.
  - Make the provider return 500 and POST with key K. Expect 502.
  - `await entered`. At this point the slot is held and the pending row still exists.
  - POST with K again. Expect 502 `provider_unavailable`. On main this is 503 from :128.
  - Release the gate and assert: 1 fetch, balance unchanged, no pending row.
- Keep :337 and :357 as they are; they become stable.
- For AC3, run the file 20 times in a row.

## Risks

- **Replays skip the rate limiter (:129).** A known key can be replayed without spending a limiter token. The exposure is the same as free cache hits today (a `resolveRender` plus one indexed read, no provider or Drive I/O). Accepting it seems fine, but note it in the plan.
- **Replays no longer depend on `appKeys.open`.** A committed or refunded replay now answers even when the shared OpenAI key is unset or broken. That is arguably more correct, but it is a visible behaviour change.
- **Two copies of the replay logic.** If the route branch re-implements it instead of using the shared helper, the rules can drift (hash check, refunded code mapping). Use the helper.
- **Fake ledgers.** characterRoutes.test.ts has a fake `credits.reserve`. The new branch only runs on the render route, but any future fake ledger on that route needs `find`; guard it with `typeof ai.credits.find === "function"` or update the fakes.
- **Different-key follow-ups can still race.** A new key sent right after a failure or redraw can still get a few ms of `ai_busy`. This is intended (slot covers cleanup) and the client retries only on tap (F-711.6.2 A7).
- **High path.** `server/**` needs plan approval from Ming. The change also touches paidCall.js, which tag-photo and suggest share. Keep that change limited to the helper extraction (no behaviour change) and run the photo_fill/suggest tests.

## Open questions

1. **Should Finding 6 become a follow-up?** The fix would be to make `deleteSupersededRenders` delete only rows with `ready_at` earlier than the kept row. That would make a later (b)-style early slot release safe and would also cover the two-instance case. It is out of scope here (R7).
2. **Should the early branch go before the free-answer branch?** Then every committed replay would return its stored body, even when a ready render now exists. My recommendation is no, for scope reasons; Ming or the planner should confirm.
3. **The "2 s timeout" in the report is not explained by this analysis.** It may be the test timeout reached while polling (`tryonCount`/`until`, 200 × 10 ms) after an `ai_busy` answer. Worth checking the CI log once the fix lands.
4. **Should `find` return a kind-mismatched op to the route?** One option is to answer 400 early; the other is to fall through to `runPaidCall`. I recommend falling through, which keeps one source for that answer.

Files: /home/user/TuDoCuaTui/server/ai/renderRoute.js, /home/user/TuDoCuaTui/server/ai/paidCall.js, /home/user/TuDoCuaTui/server/ai/credits.js, /home/user/TuDoCuaTui/server/ai/renders.js, /home/user/TuDoCuaTui/server/inflight.js, /home/user/TuDoCuaTui/server/app.js, /home/user/TuDoCuaTui/server/db.js, /home/user/TuDoCuaTui/server/ai/renderRoute.db.test.ts, /home/user/TuDoCuaTui/work/decisions.md (D59 line 68).
