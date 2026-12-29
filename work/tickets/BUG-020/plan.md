Status: READY

# Plan — BUG-020: Render route DB tests fail intermittently on CI

## Scope summary
- `ticket.md`, Scope: "Make the affected tests deterministic. Check every test in the file for the same pattern, not only the 8 above."
- `ticket.md`, Out of scope: "Skipping, retrying or loosening a test." and "Changing the credit, spend or dedupe behaviour of the route."
- `docs/feature-list.md` F-711.4 (route behaviour, unchanged here): "does a cache lookup, a credit reserve, an in-flight dedupe, one provider call, storage and a commit; refund on failure".
- `CLAUDE.md` (D42): "every bug fix ships with a regression test that fails before the fix."

**Root cause: confirmed by reading the code.** `runPaidCall` sends the answer (`server/ai/paidCall.js:154`, `:228`, `:256`; other refusals through `stop`/`fail`). Only then does `handleRender` delete superseded renders (`server/ai/renderRoute.js:258-269`), abandon the claim (`:278-288`) and free the slot (`:289`). A test that continues as soon as `fetch` resolves races with those steps.

**Decision on the ticket's open question:** fix the tests only. No product code changes (see Assumptions, item 1).

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | "with the 50 ms delay, the file fails before the fix and passes after it (recorded in impl-log; the delay is not committed)" | impl-log has the output of evidence runs A, B and C below. The reviewer repeats run C (delay on, 33 passed). `git diff main -- server/ai/renderRoute.js` is empty. |
| 2 | "Without the delay, the file passes 20 consecutive runs against a real Postgres" | Evidence run D: the loop ends with `20/20`; each run must print `33 passed`, so a skipped file cannot count. |
| 3 | "No assertion is removed or weakened" | `git diff main -- server/ai/renderRoute.db.test.ts` removes no `expect` line, adds no `skip`/`retry`/timeout, and adds one `expect` in the "logs:" test. |
| 4 | "All checks pass, with the DB tests running against a real Postgres" | With `TEST_DATABASE_URL` set: `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`. The test summary shows `renderRoute.db.test.ts` ran 33 tests and the DB files were not skipped. |

## Ming verification after merge
None required. The CI history of `main` will show over time whether the random failures stopped.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/renderRoute.db.test.ts` | `start()` (112-127) records each request's handler promise; `post()` (160-173) waits for its own; `beforeEach` (217) clears the record; comment at 179 corrected; one added assertion in the "logs:" test (760) | Removes the race for all 9 tests in one place | Yes (`server/**`), test code only |

`server/ai/renderRoute.js` is edited **temporarily** for the evidence runs and restored. It must not appear in the diff.

## Data model / migration
None.

## API contract
None (no endpoint change).

## Tests to write
No new test. The regression tests are the existing ones, which fail before the fix when the temporary delay widens the window.

| Test (`server/ai/renderRoute.db.test.ts`) | Races on |
|---|---|
| 384 "explicit redraw…" | slot; then superseded row and Drive file (406-408) |
| 411 "redraw replay…" | slot, twice |
| 431 "replay of a refunded key…" | slot and claim row |
| 463 "two concurrent redraws…" | slot between 468 and 471 |
| 481 "a second render while one is in flight…" | slot between 484 and 489 |
| 500 "OpenAI 500…" | claim row (512) |
| 515 "Drive createFile throws…" | claim row (525) |
| 533 "garment over 2 MiB…" | claim row (545) |
| 760 "logs: ai_render carries only fixed fields…" | slot at 767, **silently**: an `ai_busy` answer still passes. Add `expect(logs).toContainEqual({ event: "render_store_failed", id: expect.any(String), code: "drive_unavailable" })` right after the third `post` |

All 33 tests were checked. The other 24 are safe: 661, 682, 719 and 740 poll with `tryonCount`; the rest make one draw without checking for leftovers, get a cache hit (no slot needed), are refused before the claim, or (443) use a second app instance with its own slots.

## Approach
1. **Start Postgres.** Shell variables may not survive between tool calls, so paths are literal. If `/tmp/bug020-pg` already exists or the port is taken, stop and pick another path and port; do not delete something this ticket did not create.
   ```sh
   cd /tmp && test ! -e /tmp/bug020-pg \
     && runuser -u postgres -- /usr/lib/postgresql/16/bin/initdb -D /tmp/bug020-pg -U postgres -A trust \
     && runuser -u postgres -- /usr/lib/postgresql/16/bin/pg_ctl -D /tmp/bug020-pg -l /tmp/bug020-pg/server.log \
          -o "-p 55432 -k /tmp/bug020-pg -c listen_addresses=127.0.0.1" -w start
   ```
   Prefix every test command with `TEST_DATABASE_URL=postgres://postgres@127.0.0.1:55432/postgres`.
2. **Add the temporary delay** (never committed). `  } finally {` with this indentation occurs once, at line 276.
   ```sh
   cd /home/user/TuDoCuaTui
   sed -i 's|^  } finally {$|&\n    await new Promise((r) => setTimeout(r, 50)); // BUG-020 TEMP|' server/ai/renderRoute.js
   git diff server/ai/renderRoute.js   # exactly one added line
   ```
3. **Evidence A (before the fix, test file untouched).** Expect about 8 failures, as in the ticket.
   ```sh
   NO_COLOR=1 TEST_DATABASE_URL=postgres://postgres@127.0.0.1:55432/postgres npx vitest run server/ai/renderRoute.db.test.ts
   ```
4. **Evidence B.** Add only the new assertion in test 760 and run the same command. Expect that test to fail as well. The seeding between its requests may outlast 50 ms; if it passes, set the temporary delay to 250 ms for this run, note it in impl-log, then return to 50 ms.
5. **Fix the helpers.**
   ```ts
   /** Handler promise of each request, by X-Request-Id: it settles after the route's cleanup, not at the response. */
   const ended = new Map<string, Promise<unknown>>();

   // start(): same createApp options as today
   const app = createApp({ /* unchanged */ });
   const server = http.createServer((req, res) => {
     const p = app(req, res);
     ended.set(String(res.getHeader("X-Request-Id")), p); // the app sets the header synchronously
   });

   // post(): now async, same fetch options as today
   const res = await fetch(/* unchanged */);
   const handled = ended.get(res.headers.get("x-request-id") ?? "");
   if (!handled) throw new Error("post(): no handler recorded for this response");
   await handled;
   return res;
   ```
   - Wait for this request only, never for "all requests idle": tests 443, 463 and 481 hold one request open while they await another, so a global wait would deadlock.
   - Keep the throw. Without it, a broken helper would silently bring the race back.
   - Call `ended.clear()` in `beforeEach`.
   - Replace the comment at 179: `post()` already waits for the cleanup, and `tryonCount` stays as an extra poll. Keep `tryonCount` and its callers.
6. **Evidence C (after the fix, 50 ms delay still on).** Same command: 33 passed.
   Then move the delay to just before `if (completed) {` (line 258), which widens the superseded-render window that the `finally` delay does not, and run again: 33 passed.
7. **Remove the delay.**
   ```sh
   git restore server/ai/renderRoute.js && git diff --exit-code server/ai/renderRoute.js && ! grep -n "BUG-020 TEMP" server/ai/renderRoute.js
   ```
8. **Evidence D (20 clean runs).**
   ```sh
   ok=0; for i in $(seq 20); do
     NO_COLOR=1 TEST_DATABASE_URL=postgres://postgres@127.0.0.1:55432/postgres \
       npx vitest run server/ai/renderRoute.db.test.ts 2>&1 | grep -Eq 'Tests +33 passed \(33\)' && ok=$((ok+1)) || break
   done; echo "$ok/20"
   ```
9. **Run all checks** with the DB tests on: `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `TEST_DATABASE_URL=… pnpm test`, `pnpm build`.
10. **Stop and remove the cluster** created in step 1, also when an earlier step failed. The reviewer creates and removes their own the same way.
    ```sh
    cd /tmp && runuser -u postgres -- /usr/lib/postgresql/16/bin/pg_ctl -D /tmp/bug020-pg -m fast -w stop && rm -rf /tmp/bug020-pg
    ```

Rules: R7 (one file), R8 (green checks with DB tests running). The other architecture rules are not touched.

## Specialist input used
From `consult-software-architect.md`, checked against the code:
- **Adopted:** test-side fix through the handler promise. The chain is awaited throughout: `server/app.js:199`, `server/api.js:343`, then the `finally` in `handleRender`. `X-Request-Id` is set synchronously (`server/app.js:155`).
- **Adopted:** 9 affected tests rather than 8, and the added assertion in test 760.
- **Adopted:** per-request wait, throw on a missing id, clear in `beforeEach`, keep `tryonCount`.
- **Adopted:** no reordering of the route. Cleaning up first would make a paid answer wait on Drive. Freeing the slot first would let account deletion, which uses the slot count as its busy check (`server/app.js:124-132`), start during cleanup.
- **Added by this plan:** the second delay position in evidence C.

## Assumptions
1. **For Ming to confirm with the plan approval:** a short `ai_busy` right after a render stays accepted product behaviour. It costs nothing: the slot check comes before the rate limit, the claim and the credits (`server/ai/renderRoute.js:131-138`). It usually lasts a moment, but after a redraw it lasts as long as deleting the old Drive file takes. If Ming does not accept it, that is a separate ticket; this fix stays valid.
2. After the fix, no test in this file sends a request during the cleanup window. This follows from item 1.
3. If the cleanup ever hangs, `post()` will show it as a test timeout.
4. Local evidence uses Postgres 16 and CI uses 17. The race is in Node code, so the version should not matter; the PR's CI run covers 17.
5. The only changed file matches the High path `server/**`, so Ming's plan approval and the `server/` security review trigger apply although no product code changes.
6. Hotspots: the board shows no other ticket in `IN_PROGRESS`, `REVIEW` or `DONE`.

Follow-up, not in this diff: `server/ai/renderLookup.db.test.ts` has the same `start`/`post` helpers. The consult found no failing case there; share the helper if a test that draws twice is added. In `server/isolation.db.test.ts`, the consult rates the tag-photo and suggest-outfits calls as negligible risk but did not review each test.

## Blocking questions
None.

## Split proposal
None (one file, roughly 25 changed lines).
