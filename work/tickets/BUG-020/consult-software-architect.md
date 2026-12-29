## Findings

**Verdict: the bug to fix is in the tests. The product effect is real but small and harmless. Fix it test-side, with no change to `server/ai/renderRoute.js`.** This comes from reading the code only; I ran nothing.

**1. The order in the route**
- `runPaidCall` sends the answer itself: success at `server/ai/paidCall.js:255-256`, failures through `s.fail` (e.g. 200, 228), replay at 154.
- Only then does `handleRender` do its cleanup:
  - delete superseded rows and their Drive files (`server/ai/renderRoute.js:258-269`)
  - `abandonRender` (278-288)
  - `release()` (289)
- The slot is an in-memory counter, 1 per user (`server/app.js:112`, `server/inflight.js:14-28`). The claim is the pending `tryon_renders` row (`server/ai/renders.js:68-102`).

**2. Product impact: low**
- **Harmless when hit.** The slot check comes before the limiter, claim and credits (`renderRoute.js:131-138`), so an early tap costs no credits or quota.
- **The client recovers.** `ai_busy` is an "unknown" outcome, so the key is kept (`src/features/outfits/renderOpKeys.ts:116`). A retry with that key can still draw, because nothing was reserved. The copy says to try again in a few seconds (`src/features/outfits/copy.ts:59`).
- **After a failure**, the window is about one DB transaction. A non-redraw retry can start on a single tap (`src/features/outfits/tryOn.ts:304-324`), so this is the easiest path to hit.
- **After a redraw**, the window also includes the Drive delete. That is up to 3 attempts with a 10 s timeout each (`server/drive.js:148-149, 518-524`), so slow Drive can stretch it to seconds or more. Another redraw always needs a confirmation tap (`tryOn.ts:294-302`), but a different outfit may not.

**3. Existing signals are not enough**

| Signal | Claim row | Slot | Problem |
|---|---|---|---|
| `tryonCount()` (test file:180) | yes | no | `release()` runs after the row is gone; after a successful first draw the count is already 1 |
| `ai_render` log | no | no | written before the response (`renderRoute.js:82-84`) |
| `finish` log (`server/app.js:157`) | no | no | fires when the response is flushed |
| **Promise returned by the `createApp` handler** | **yes** | **yes** | none; also covers the superseded rows and Drive deletes |

The promise works because the chain is awaited throughout: `app.js:199`, `server/api.js:343`, then `handleRender`'s `finally`. `http.createServer(createApp(...))` currently discards it (test file:114).

**4. Tests with the pattern in `server/ai/renderRoute.db.test.ts`: 9, not 8**

| Line | Test | Races on |
|---|---|---|
| 384 | explicit redraw | slot; then superseded row and Drive file (406-408) |
| 411 | redraw replay | slot, twice |
| 431 | replay of a refunded key | slot and claim row |
| 463 | two concurrent redraws | slot (468 to 471), seen as the `until()` timeout |
| 481 | second render in flight | slot (484 to 489), seen as the `until()` timeout |
| 500 | OpenAI 500 | claim row (512) |
| 515 | Drive createFile throws | claim row (525) |
| 533 | garment over 2 MiB | claim row (545) |
| **760** | **logs: fixed fields only** | **slot, silently** |

- **Line 760 is the new one.** Its third post (767) can get `ai_busy`. The test still passes, but the `createFails` path is never exercised.
- **Already safe through `tryonCount`:** 661, 682, 719, 740.
- **Not affected:** the rest. They make one draw with no pending-row check, get a cache hit that needs no slot, or are refused before the claim.

## Recommendations

**1. Make `post()` resolve only when its own request has fully ended** (criteria 1-3). Two helper edits in the test file cover all 9 tests:

```ts
const ended = new Map<string, Promise<unknown>>();
// in start():
const app = createApp({ /* unchanged */ });
const server = http.createServer((req, res) => {
  const p = app(req, res);
  ended.set(String(res.getHeader("X-Request-Id")), p); // set synchronously, app.js:155
});
// post(): make it async
const res = await fetch(/* unchanged */);
await ended.get(res.headers.get("x-request-id")!);
return res;
```

- **Wait per request, not for "all idle".** Tests 443, 463 and 481 hold one request open while awaiting another, so a global wait would deadlock.
- Throw if the id is missing from the map. Otherwise a broken helper silently brings the race back.
- Clear the map in `beforeEach`.

**2. Keep every assertion and `tryonCount` as they are** (criterion 3). Correct the comment at line 179, since `post()` will now wait.

**3. Add one assertion to test 760:** `logs` contains `render_store_failed`. This proves the third post reached the intended path. It only strengthens the test.

**4. Do not reorder the route in this ticket.** Options compared:

| Option | Gain | Cost |
|---|---|---|
| **Test-side wait (recommended)** | Deterministic, no High-path runtime change | Small product window stays |
| Clean up before responding | Closes the window | Needs a change to the runner shared with tag-photo and suggest; a paid, committed answer would wait on Drive |
| Free the slot before cleanup | Shorter window | Account deletion uses the slot count as its "busy" check (`app.js:122-132`, `server/accountDeletion.js:278`), so it could start during cleanup; does not fix the row-count races |

**5. Evidence for impl-log:** the delay run before (fails) and after (33 pass), then 20 clean runs without the delay. Confirm the file was not skipped, i.e. `TEST_DATABASE_URL` was set.

## Risks

- **The tests will no longer exercise "tap immediately after the response".** That is acceptable if the short `ai_busy` is accepted behaviour; record that decision in the plan.
- **A cleanup that hangs** will now show as a test timeout in `post()`. That is a useful failure, but less obvious to read.
- **Raw `fetch` calls** in the file (328, 338, 665) bypass the helper. They are lookups and a photo delete, so they are safe today. New render POSTs must use `post()`.

**Other files (follow-ups, not this diff)**
- `server/ai/renderLookup.db.test.ts` has the same `start`/`post` helpers but no failing case: no test there draws again after a draw. Share the helper if one is added.
- `server/isolation.db.test.ts` calls tag-photo and suggest-outfits. Those routes do no async cleanup after a normal response, only `release()` (`server/ai/tagPhoto.js:91-92`, `server/ai/suggestOutfits.js:177-178`), so the exposure is negligible. I did not review that file's tests one by one.

## Open questions

1. **For Ming, not blocking:** is a short, free `ai_busy` right after a render acceptable? I recommend yes. If not, open a separate ticket, starting with the Drive delete that holds the slot after a redraw.
2. **For the orchestrator:** the ticket lists 8 tests. Add line 760 to the plan as the ninth; the scope line "check every test in the file" already covers it.
