## Attempt 1 — 2026-12-12
Verdict: PASS

Reviewed commit `3954bd2` (earlier branch commits are work/ docs only) against plan.md (approved by Ming, M-63, defaults A1–A14).

### Checks (run by reviewer)
DB tests ran against a throwaway local Postgres 16 (scram-sha-256 password auth, data dir under `/var/lib/postgresql`, port 55433), stopped and deleted afterwards. The provider was the test's counting fake `fetch` only; the real OpenAI API was never called.
- `pnpm format:check` — exit 0, "All matched files use the correct format."
- `pnpm typecheck` — exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`).
- `pnpm test` (with `TEST_DATABASE_URL`) — exit 0, `Test Files 193 passed (193)`, `Tests 2779 passed (2779)`. Verbose output shows `renderRoute.db.test.ts` 24/24 and `renders.db.test.ts` 18/18 ran (none skipped). Matches impl-log.
- `pnpm build` — exit 0, `built in 400ms`.

### Acceptance criteria
- [x] Same idempotency key → replay of the stored render id, no second provider call or charge — evidence: `renderRoute.db.test.ts` › "redraw replay: same Idempotency-Key twice -> same renderId, 1 OpenAI fetch, debited once, no pending row", › "normal tap replay after success -> same renderId (served as a hit), 1 fetch, debited once", › "replay of a refunded key -> same error code, 0 extra fetches"; `paidCall.test.ts` › "replay: getInput({replay:true}) and present(op.result) is sent … no second call".
- [x] Two concurrent requests for the same user and cache key → exactly one provider call — evidence: `renderRoute.db.test.ts` › "two app instances on one DB … exactly 1 fetch; the other answers 503 ai_busy with Retry-After 5 and is not charged". The two instances use separate pools and separate `renderSlots`, so the DB claim is what refuses. Also › "two concurrent redraws of the same render -> 1 fetch".
- [x] Cache hit costs 0 and makes no provider call — evidence: › "second normal tap -> 200 {cached:true, stale:false}, same renderId, 0 fetches, balance unchanged …", › "after the character version bump -> hit with stale:true, 0 fetches (OQ-22)".
- [x] Provider failure refunds the credits and the spend estimate stays — evidence: › "OpenAI 500 -> … refunded, spend settled as charged" (`ai_spend_ops.state = 'charged'`, test line 437), › "Drive createFile throws after the provider call -> … refunded, spend charged, no row, log render_store_failed" (line 450), › "completeRender returns null (lease lost) -> new Drive file deleted, refunded, spend charged" (line 552).
- [x] No garment photo → no call, no charge; items without photos reported as not shown — evidence: › "all items without a primary photo -> 200 {renderId:null, notShown:[all]}, 0 fetches, no credit_ops …", › "top+bottom with photos, shoes without, accessory with photo -> 2 garments sent, notShown = [shoes, accessory]"; `renderPlan.test.ts` › planGarments cases.
- [x] Garment cap and outgoing size cap enforced; sent only from this route on an explicit tap — evidence: `renderPlan.test.ts` › "no valid outfit gives more than 4 garments (all category combinations)"; `openai.test.ts` › "buildRenderForm with 4 x 2 MiB garments + 400 KiB reference: serialised size stays within the cap"; `renderRoute.db.test.ts` › "5 item ids that do not form a valid outfit -> 400, 0 fetches …"; `cutover.test.ts` › "openAiRenderCall is referenced only by openai.js and renderRoute.js …", › "/api/ai/render is matched POST-only …", › "renderRoute.js calls no reserve, commit, refund or settle itself and starts no background work".

Ordering guarantees (asked for explicitly), verified in code and tests:
- Drive or DB failure after the provider call → credits refunded, spend estimate kept: `renderRoute.js:239-263` returns `{ok:false, code:"provider_unavailable"}` from `call`; `paidCall.js:178-179` → `abandon(code)` → `settleOutcome` → spend `charged`, credits refunded. Tests above.
- `getInput` failures → `not_sent`: `renderRoute.js:201-223` reads under one deadline plus byte caps, runs `checkRenderInputs`, and returns `{ok:false}` on any failure; `paidCall.js:160-163` → `abandon("not_sent")` → spend `released`. Tests "garment over 2 MiB" and "not a JPEG" assert `released` and 0 fetches.
- Claim always released: `renderRoute.js:289-302` `finally` calls `abandonRender`, which deletes only `state='pending'` rows (`renders.js:123-131`), so after a completed render it does nothing. Covered by "insufficient credits … pending claim abandoned", "OpenAI key unset … no pending row left", "redraw replay … no pending row".
- `credit_ops.result` is only `{renderId}`: `renderRoute.js:253`; the `present` hook shapes only the HTTP body. Test line 258-260 asserts `{ state: "committed", result: { renderId } }`.

paidCall.js (F-706 hotspot): the change is additive. `present` defaults to the identity (`paidCall.js:105`) and is applied only at the two `sendJson(…, 200, …)` sites (132, 203); `getInput` gets `{replay:true}` (127) / `{replay:false}` (160). `tagPhoto.js` and `suggestOutfits.js` are not modified, and their `getInput` callbacks take no arguments. The existing `paidCall.test.ts` cases are unchanged (only the `setup` helper type widened), and they pass along with the new "default present is the identity" test. `outfitSuggest.js` changes only by exporting `arrange`.

### Issues
None.

### Judgement of the impl-log deviations
- `planGarments(rows)` imports `arrange` instead of taking it as a parameter: acceptable. Same behaviour, and it is unit-tested directly.
- `checkRenderInputs` returns `{refExt} | null`: acceptable. `buildRenderForm` behaviour is unchanged (shared accept/reject table test).
- `usage` is null unless all three counts are valid: acceptable and conservative.
- "Two processes" is implemented as two `createApp` instances with separate pools in one process: acceptable. Each instance has its own in-memory slots and limiter, so the test exercises the DB claim as the plan intends.
- The route answers before `abandonRender` / superseded cleanup run: acceptable (see nit). It is in `finally`, so it always runs.
- `folders` cast to `any` (`renderRoute.js:243`): acceptable. `createFolderResolver().resolve(userId)` defaults to `create = true` (`driveFolders.js:48-63`) and so does not return null on this path. The only mismatch is the `storeRenderFile` typedef (`renderFiles.js:49`, `Promise<string>`). This is a typing gap, not a runtime risk, and it is already listed as a follow-up.

### Rules (CLAUDE.md)
No violations found. R1: server-only, no client change. R2/D32: no migration; every new query is under `withUser`, is parameterised and is scoped by `user_id = $1`; the slug used in the regex is limited to `nu|nam` by `isCharacterId`. R3: the key goes only through `runPaidCall` → `call`; logs have fixed fields (log test). R4: Drive ids come only from RLS-scoped rows; renders are written through `storeRenderFile` into the caller's folder. R5: `stale` is computed, not stored. R7: every changed file is in the plan's file list, with no out-of-plan files. R8: new pure logic has unit tests and the store helpers have DB tests.

### Blockers from review agents
None.

### Nits (do not block)
- `RENDER_STORE_BUDGET_MS` (`renderPlan.js:14`) is used only in the timing-order test. Nothing enforces it around `storeRenderFile` + `completeRender`. A Drive write that hangs past the lease is still safe, because the `completeRender` id fence returns null → file deleted, refund. Consider a deadline later.
- Because the response is sent before `abandonRender` in `finally`, an immediate client retry after a 402 or 502 can briefly get 503 `ai_busy` (pending row or slot still held). This is harmless, and the UI should treat `ai_busy` as "try again".
- `ai.limiter.check(userId, "render")` is consumed before the claim, so a request refused by the DB claim with `ai_busy` still uses one of the 20 daily renders.
- A narrower cast (`/** @type {{ resolve(u: string): Promise<string>, forget(u: string): void }} */`) would be clearer than `any` at `renderRoute.js:243`.

### Follow-ups (out of scope)
- Widen the `storeRenderFile` `folders.resolve` typedef to `Promise<string | null>` or type the resolver per call, then drop the cast (impl-log).
- F-711.5: a committed `credit_ops` replay can present a `renderId` that F-711.5 has since deleted (photo or item delete). The serve route should answer 404 cleanly. Also the A13 items: photo deleted mid-render sweep, `nosniff` + exact Content-Type.
- F-711.6: the pre-tap cost lookup (A13). A replay of a paid normal tap is answered as `cached:true` (by design, A1), so the UI must not infer the charge from a replay's `cached` flag.
