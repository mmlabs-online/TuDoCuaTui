# Security review: F-711.5.1

Agent: security-ai-generated-code-auditor (output saved verbatim by the orchestrator).

## Attempt 1

## Security review: F-711.5.1, attempt 1 (worktree /home/user/TuDoCuaTui-f71151)

**Verdict: PASS on security. No blockers and nothing to fix before merge; there are 3 notes.** I read the code and did not run the checks, so whether they are green is the orchestrator's call.

### Findings

No 🔴 blockers and no 🟡 should-fix items. Here is each point you asked about:

1. **The lookup requires sign-in and only sees the caller's own data.**
   - `server/api.js:225-228` sends `GET /api/ai/render` to `handleRenderLookup` with the `userId` the auth step already resolved. The method check at `server/api.js:164` uses `allow: "GET, POST"` (line 46).
   - Both database reads go through `withUser(..., { readOnly: true })` and also filter on `user_id = $1`:
     - `server/ai/renders.js:166-198` (items: `i.status = 'active'`, outfit categories only, primary photo also scoped to the user)
     - `server/ai/renders.js:206-221` (renders: `state = 'ready'` only)
   - Foreign, archived, missing and out-of-category ids all give the same `404 not_found`. That check runs first in `server/ai/renderLookup.js:24`, before the 409 and 400 checks, so a mix of the caller's own and foreign ids cannot tell anyone whether an item exists.
   - The response (`renderLookup.js:102-107`) contains only `renderId` (the caller's own render, RLS-scoped), `stale`, `cost` and `notShown`. `notShown` holds only item ids the caller sent. Photo ids and `drive_file_id` stay inside `resolveRender` and are never serialized or logged.
   - The log line (`renderLookup.js:74-83`) has counts only: no user id, item id or photo id.
   - Tests cover this: `renderLookup.db.test.ts:335`, `:347`, `:357`, `:386`.

2. **Query parsing is strict.**
   - `server/ai/renderPlan.js:51-64` requires exactly the keys `{items, character}`, each appearing once. It then hands off to `parseRenderBody` (`renderPlan.js:25-41`), which enforces 1–5 ids (counted before deduplication), anchored UUIDs (`server/validate.js:42`), the character allow-list, then lowercases and deduplicates.
   - `redraw`, `userId`, repeated keys, a trailing comma and percent-encoded junk are all rejected (`renderPlan.test.ts:223-241`).
   - An encoded `%2C` decodes to a comma before the UUID check, so it cannot smuggle anything in.

3. **The cost shown matches what POST charges.**
   - `renderCost` (`renderPlan.js:72-73`) is the only rule. POST's free-answer branch uses it (`server/ai/renderRoute.js:121-123`) and so does the lookup (`renderLookup.js:105`).
   - Both read the same `CREDIT_PRICES` constant: `creditMath.js:6`, re-exported by `credits.js:18`.
   - Both run the same `resolveRender`. The POST refactor (`renderRoute.js:106-143`) behaves as before: same status-to-error mapping, claim keys, `deleteSupersededRenders` inputs and `hit` stale logic.
   - The DB tests check `lookup.cost === balanceBefore - balanceAfter` (`renderLookup.db.test.ts:247`, `:266`, `:287`).

4. **The `kind` option on `spend.capReached` cannot bypass the cap in `reserve`.**
   - `capReached` (`server/ai/spend.js:183-201`) is read-only (`readOnly: true`, no insert) and only feeds the display flag in `creditsRoute.js`. Nothing passes its result to `reserve`.
   - `reserve` (`spend.js:83-133`) re-checks on its own, under the advisory lock, using the same `wouldRefuse` rule.
   - An unknown `kind` throws (`spend.js:185-187`), and a kind with no price returns `true` (fails closed).
   - The image flag uses `SHARED_IMAGE`, which is the same target `reserve` charges for `outfit_render` (`shared.js:21`).

5. **The credits response leaks nothing beyond the provider name.**
   - `server/ai/creditsRoute.js:23-49` adds only `costs.outfit_render` and `render: { provider: "openai" | null, capReached }`, taken from `appKeys.has` and `capReached`.
   - It never opens a key, reserves, or returns spend numbers.
   - The static guard at `creditsRoute.test.ts:203-206` still forbids `appKeys.open`, `reserve` and `settle`.
   - The error path returns only `code` plus `requestId` for internal errors (`creditsRoute.js:51-55`).

6. **No real OpenAI calls in tests and no secrets in code.**
   - `renderLookup.db.test.ts:102-116` injects a fake `fetch` into `createApp` and uses a stub Drive.
   - The key strings are obvious test values in DB fixtures only (`renderLookup.db.test.ts:21`, `creditsRoute.db.test.ts:110,118`).
   - `server/test/fake-ai.ts:138-158` is a pure fake.
   - None of the changed production files contain a credential.

### Notes (🟢)
- 🟢 `server/ai/renderLookup.js:71-116`: the lookup has no rate limit (plan A5, approved). Each call is at most 5 ids and two short read-only transactions. Because all failures return the same 404 and ids are UUIDs, guessing ids is not practical. It stays as a follow-up in case it is ever abused.
- 🟢 `server/ai/spend.js:183`: unlike `reserve` (`spend.js:84-91`), `capReached` does not reject unknown option keys or non-string `provider`/`model`. Only internal callers use it and it only reports a flag, so there is no security impact. It could be made consistent later.
- 🟢 `server/api.js:167-171`: GET skips the same-origin write check. That is fine here because the lookup changes no state, and the response cannot be read cross-origin.

### Follow-ups (out of scope)
- These are already in the plan: an optional rate limit on the lookup (A5), and F-711.6 relaxing the `cutover.test.ts` guard that stops `src/` from naming `api/ai/render`.
