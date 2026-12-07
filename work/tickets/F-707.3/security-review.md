# Security review — F-707.3 (security-ai-generated-code-auditor)

## Attempt 1

## Security review: F-707.3 (same-day suggest cache), attempt 1. Verdict: PASS, no blockers

I found no blocker and nothing that must be fixed before PASS. Below are two minor should-fix items and some notes. I could only read the code, so I did not run the checks. Whether they are green is the orchestrator's job (R8).

### What I checked and found sound
- **RLS and cross-user isolation.** The migration `/home/user/TuDoCuaTui/db/migrations/20261201120000_suggest_cache.sql:23-27` enables and forces RLS, and its `owner_only` policy uses `user_id = (select app_user_id())` for both `using` and `with check`. That is the same pattern as `20261114200000_row_level_security.sql:20-46`. `server/migrator.js:116,129` adds the table to `RLS_TABLES`, so `assertRlsForced` (line 137) now guards it. Both store queries go through `withUser` (`server/ai/suggestCache.js:62,76`). `withUser` validates the user id (`server/db.js:80-83`) and sets `app.user_id` per transaction. The queries also filter on `user_id = $1`, which is a second layer of protection. The tests prove B cannot select, insert, update or delete A's rows: `server/rls.db.test.ts:264-294` and `server/ai/suggestCache.db.test.ts:92-99`, both run as the NOSUPERUSER owner role with FORCE applied. The retention delete is scoped to the caller (`suggestCache.js:84`, test at db.test:76-90).
- **Cache key steering.** The client cannot choose `day`, which comes from `vnToday(now())` on the server (`suggestOutfits.js:73`). The fingerprint is a hash of rows re-loaded through `loadSuggestCandidates(pool, userId, …)`, which only returns the user's own active items in the allowed categories. It is not built from client ids. `occasion` and `season` are checked against allowlists (`outfitSuggest.js:85,92`), and the weather flags must be booleans. The CHECK regexes on the table back this up. The only thing a client can change is which of its own rows it hits.
- **Stale or foreign ids.** `isUsableCached` (`suggestCache.js:40-52`) serves a stored body only if every `itemId` is among the rows just loaded for this user. The fingerprint already changes when the active set, category or metadata changes, so there are two layers here. Test: `suggestOutfits.test.ts:715`.
- **A cache hit never skips auth.** `server/api.js:2` dispatches only after the auth check. On a hit, the Idempotency-Key is still parsed, the body is still validated, and the per-user slot is still acquired.
- **Free paid calls.** A hit returns only a result this user already paid for, under the same key. The prompt depends only on the key parts plus `avoidIds` and wear stats: `avoidIds` is empty on the lookup path, and leaving wear stats out (R5) is an accepted product choice. Shuffle (`avoidIds.length > 0`, `suggestOutfits.js:87`) always reserves and pays. The rows are written only after `credits.commit` returns `committed` (`paidCall.js:175`). A refunded or expired op never fills the cache, and `validateSuggestions` never yields an empty `ok` (`outfitSuggest.js:294`).
- **Idempotency replay vs cache.** The two paths are separate. A replay hash mismatch still returns 400 on a miss (test at :272 and :310).
- **DoS from no-abort.** The provider call is capped by `AbortSignal.timeout(30_000)` (`server/ai/gemini.js:124,187`). The slot stays held until `finally` (`suggestOutfits.js:156`), at most 1 per user and 2 in total (`server/app.js:92`). That is the same ceiling as a client that stays connected, and each attempt still costs a credit. A client that is gone before dispatch is still refunded as `not_sent` (`paidCall.js:150-153`).
- **Logs.** Only fixed fields are logged: `suggest_cache_read_failed {event,id}` (`suggestOutfits.js:93`), `suggest_cache_write_failed {event,id,code}` (`paidCall.js:179-183`), and `cache: "hit"`. The logs contain no fingerprint, result, reason or names. Test at :769.
- **A failed cache write never breaks a committed call.** It is wrapped in try/catch after the commit (`paidCall.js:175-185`), the client still gets 200, and replaying the same key still returns the stored result (test at :769). A failed read falls through to the paid path (test at :785).

### Findings

🟡 **The cache write runs before the response is sent** (`/home/user/TuDoCuaTui/server/ai/paidCall.js:175-187`)
- **Risk:** `await s.onCommitted(...)` runs before `sendJson`. When the DB is slow or the pool is exhausted, a paid and committed answer is delayed by up to `connectionTimeoutMillis` 3000 + `statement_timeout` 5000 (`server/db.js:15,17`). The user's suggest slot stays held for that time too. This is not exploitable, but it ties a paid answer to the speed of a best-effort side write.
- **Fix:** send first, then write. Move the `onCommitted` block after `s.done("ok"); if (!res.destroyed) sendJson(...)` and keep the try/catch. The slot is still released in the route's `finally` after the write, so ordering and concurrency do not change.

🟡 **The generic runner logs a suggest-specific event name** (`/home/user/TuDoCuaTui/server/ai/paidCall.js:180`)
- **Risk:** `runPaidCall` is shared with tag-photo, but the failure is always logged as `suggest_cache_write_failed`. If tag-photo ever passes `onCommitted`, its failures will be mislabelled, and alerting or forensics will point at the wrong feature. This is a should-fix for log integrity, not a vulnerability.
- **Fix:** log `{ event: "paid_call_post_commit_failed", kind, id, code }`, or let the caller pass the event name. Update the assertion at `paidCall.test.ts:320`.

🟢 **`isUsableCached` accepts `{ outfits: [] }` and does not check `reason`** (`/home/user/TuDoCuaTui/server/ai/suggestCache.js:43-51`)
- Today the server is the only writer and never stores an empty result, so this is defense in depth only.
- **Fix (optional):** require `outfits.length >= 1` and `typeof o.reason === "string"`.

🟢 **A cache hit bypasses the kill switches by design** (`suggestOutfits.js:87-99`; test `suggestOutfits.test.ts:637`)
- A hit is still served after the shared key is removed, at zero balance, and when the spend cap is reached. That is reasonable, since it is the user's own already-paid data and costs nothing.
- Admins should know that removing the shared key does not stop same-day suggestions. Record this in `server/README.md` or decisions if it is not already there.

🟢 **Idempotency-Key reuse is not checked on a hit**
- On a cache hit the op key is never reserved. A reused key with a different body can therefore get 200 from the cache instead of 400. This does not lead to free calls or foreign data, but it changes the 400 behaviour only on a miss.
- **Fix (optional):** document it in the route header comment.

🟢 **Retention**
- Old rows are only removed when the same user writes again (`suggestCache.js:84`). An inactive user's AI reasons and item ids stay in the table indefinitely.
- There is no account-deletion path today, so nothing is missing yet. When one exists, it must include `suggest_cache` because the table has no FK to cascade from. A periodic sweep is a possible follow-up.

### Follow-ups (out of scope)
- When account deletion or data export lands, include `suggest_cache` explicitly (no FK cascade).
- Optionally add a periodic sweep of rows older than yesterday for inactive users.

Files reviewed:
- `/home/user/TuDoCuaTui/db/migrations/20261201120000_suggest_cache.sql`
- `/home/user/TuDoCuaTui/server/ai/suggestCache.js`
- `/home/user/TuDoCuaTui/server/ai/suggestOutfits.js`
- `/home/user/TuDoCuaTui/server/ai/paidCall.js`
- `/home/user/TuDoCuaTui/server/migrator.js`
- `/home/user/TuDoCuaTui/server/app.js`
- `/home/user/TuDoCuaTui/server/db.js`
- `/home/user/TuDoCuaTui/server/ai/outfitSuggest.js`
- `/home/user/TuDoCuaTui/server/ai/gemini.js`
- `/home/user/TuDoCuaTui/server/rls.db.test.ts`
- `/home/user/TuDoCuaTui/server/ai/suggestCache.db.test.ts`
- `/home/user/TuDoCuaTui/server/ai/suggestOutfits.test.ts` (test list only)
