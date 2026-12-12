# Security review: F-711.4

## Attempt 1

Agent: security-ai-generated-code-auditor (static read only; no shell, so the checks were not re-run). **Verdict: PASS. No 🔴 and no 🟡 findings.** The working tree equals commit 3954bd2.

### Checks
- **Strict body:**
  - `parseRenderBody` (`server/ai/renderPlan.js:24-40`) accepts only `itemIds` (1–5 UUIDs, lowercased and deduped), `characterId` (allow-listed) and an optional boolean `redraw`. Any other key gives 400.
  - The body limit is 1 KiB. The Idempotency-Key is checked before the body is read (`renderRoute.js:43, 95-97`).
- **Cross-user isolation:**
  - `loadRenderSources` (`renders.js:165-199`) is a read-only `withUser` query scoped to `user_id`, `status = 'active'` and the outfit categories; the photo join is also scoped.
  - If fewer rows come back than ids were sent, the route answers 404 before any slot, limiter, claim, reserve or Drive read (`renderRoute.js:114`).
  - Drive ids come only from this query.
  - Tests: `renderRoute.db.test.ts:555, 568`.
  - This closes the F-711.1 🟡 items.
- **All DB access goes through `withUser`** with parameterised SQL and `user_id = $1` (`renders.js:64-131, 206-240`). The slug in the regex is validated first.
- **Drive reads are capped and have a deadline:**
  - one `AbortSignal.any([timeout(30s), stop])` covers the streamed bodies (`renderRoute.js:188-200`, `drive.js:164-188, 482-497`);
  - `readBytesCapped` cancels past the cap (`readCapped.js:40-56`);
  - `checkRenderInputs` runs before the provider call, so bad input gives `not_sent` with no fetch (`renderRoute.js:210-213`, `paidCall.js:160-164`).
- **Credits and spend:**
  - `credit_ops` is scoped by `(user_id, op_key)`. A replay compares `renderRequestHash` and returns only the user's own stored `{renderId}` (`paidCall.js:127-133`). Reusing a key for a different outfit gives 400.
  - If the provider, Drive or DB step fails after the call, the code is `provider_unavailable`: credits are refunded and the spend estimate stays (`renderRoute.js:226-267`).
  - `credit_ops.result` holds only `{renderId}` (`renderRoute.js:253`).
- **The claim is always released:** a `finally` block runs `abandonRender` on every exit (`renderRoute.js:289-303`). It only deletes a pending row matched by id and user (`renders.js:123-131`). `completeRender` matches on id and `state = 'pending'`.
- **Logs:**
  - fixed fields plus validated `usage` integers (`renderRoute.js:66-77`, `openai.js:150-164`);
  - error events log `err.code` only;
  - no cache key, photo id, Drive id, Idempotency-Key, API key or provider message is logged (test `renderRoute.db.test.ts:617`).
- **Limits:**
  - `renderSlots`: 1 per user, 2 in total, owner exempt (`app.js:99`);
  - rate limit: 20 per day per user, 200 per day globally (`rateLimit.js:18, 28`);
  - same-origin check and POST only (`api.js:44-46, 166-170`).
  - This closes the F-711.2 follow-ups.
- **Superseded deletion** touches only the caller's own ready rows with the same photo set and slug, excluding the new render, and only after success. Drive ids come from the `returning` clause (`renders.js:229-240`).

### Findings
- 🟢 **`RENDER_STORE_BUDGET_MS` is not enforced** (`renderPlan.js:14`). Store and complete have no deadline of their own, and `completeRender` does not check `claim_expires_at`. If reserve-to-commit ever took longer than 10 min, the user would get a free render (`credit_commit_expired`). Fix: an `AbortSignal.timeout` on the store step, or `and claim_expires_at > now()` in `completeRender`.
- 🟢 **Rate-limit quota is used on results that draw nothing** (claim `ready`/`busy`, a replayed redraw key). A user at the daily limit gets 429 or 503 instead of their stored result. Not a security issue; worth knowing for F-711.6.
- 🟢 **Free render if the DB fails after `completeRender`** (`paidCall.js:185-212`). The plan accepted this, and it is logged as `db_error`.
- 🟢 **Possible orphan file if `createFile` times out after Drive stored it** (`renderFiles.js:61-68`). The file is tagged `tudo-render`, so the F-711.5 sweep can pick it up.

### Follow-ups
- F-711.5: `nosniff` and the exact Content-Type on the serve route; a deadline on `readRenderFile`; a maintenance policy; a sweep for renders whose photo was deleted mid-render and for orphan `tudo-render` files.
- F-711.6: a pre-tap cost lookup (A13). Do not rely on `cached:false` for a replayed paid tap.
- Widen the `folders.resolve` typedef to drop the `any` cast at `renderRoute.js:243`.
