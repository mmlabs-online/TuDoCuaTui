# Security review — F-706.9 (security-ai-generated-code-auditor)

## Attempt 1

## Security review: F-706.9, attempt 1 (GET /api/ai/credits)

**Verdict: PASS. No blockers.** I found one small should-fix, about the log contents (not a security leak), and a few notes.

I had no Bash access, so I could not run `git diff` or the checks. Everything below comes from reading the files.

### Findings

**🟡 should-fix: the database error code overwrites the mapped error code in the log**
- `/home/user/TuDoCuaTui/server/ai/creditsRoute.js:38`: `log({ event: "ai_credits", id, code: mapped.code, ...dbLogFields(err) })`
- `dbLogFields` (`/home/user/TuDoCuaTui/server/errors.js:39`) also returns a `code` key, holding the Postgres SQLSTATE. Because it is spread after `code: mapped.code`, a real database error logs e.g. `code: "40001"` instead of `"db_unavailable"`/`"internal"`.
- This leaks nothing (SQLSTATE, constraint and routine are fixed, safe values), but the log no longer shows how the error was mapped.
- The unit test at `/home/user/TuDoCuaTui/server/ai/creditsRoute.test.ts:158` misses this because its thrown error has no `.code`.
- Fix: `log({ event: "ai_credits", id, ...dbLogFields(err), code: mapped.code })`, or rename the field (e.g. `dbCode`). Add a test that throws `{ code: "57P01" }` and expects `code: "db_unavailable"` in the log.

**🟢 Only the session user's own data**
- The handler receives only `userId` from the auth context (`server/api.js:186`). Neither `query` nor `parts` is passed in, so a `?userId=` value or a path segment cannot reach it.
- `credits.balance(userId)` runs `needUser`, then `withUser` (`server/ai/credits.js:243-247`). `withUser` sets `app.user_id` (`server/db.js:80-92`), so RLS applies.
- Every SQL statement in `ensureGrants`/`computeBalance` filters on `$1` = the session user.
- Test `creditsRoute.test.ts:94` covers the ignored query value.

**🟢 The response leaks no app-wide numbers, sticker cost or key data**
- The response body (`creditsRoute.js:27-35`) is built from an explicit allow-list:
  - balance fields picked one by one
  - `welcome`
  - a `capReached` boolean
  - two named prices (`photo_fill`, `suggest`), with no sticker price
  - `provider`: the provider name or null
- No `spentMicroUsd`, `capMicroUsd` or `remainingMicroUsd`, and no hint or ciphertext.
- `capReached` reveals one bit about app-wide spend, which is the intended product behaviour.
- `wouldRefuse` and `cheapestEstimate` run on the server only. `capReached()` returns only a boolean (`server/ai/spend.js:183-194`).
- Test `:91` checks that extra fields returned by the ledger are dropped.

**🟢 `has()` never decrypts**
- `server/ai/appKeys.js:110-122` validates the provider against the allow-list, then runs `select 1 from ai_app_keys where provider = $1` in a read-only `withAppKeys` transaction.
- It never reads `key_ciphertext` and never calls `openAppKey`.
- A static test (`creditsRoute.test.ts:171`) checks that the route never calls `.open`, reserve, commit, refund or settle.

**🟢 Lazy grants on GET are safe and idempotent**
- `ensureGrants` (`credits.js:55-74`) runs under the per-user advisory lock and uses `on conflict ... do nothing` for both the monthly and the welcome grant.
- Amounts come from `credit_settings`, never from the request.
- The welcome grant is created pending (`approved_at` null) and does not count toward `lasting` until approved (`credits.js:95-96`).
- A cross-site GET (the `sec-fetch-site` guard covers writes only, `api.js:149-153`) can at most create the user's own pending grants, which is harmless and idempotent.

**🟢 Error mapping**
- All failures go through `mapDbError`, so the body only ever carries fixed codes; `requestId` is added only for `internal`.
- Missing AI context or dependencies return 503 with a fixed code.
- Raw error messages never reach the body or the log (test `:159`).

**🟢 Method and route matching**
- `match()` requires exactly 4 segments, `ai` and `credits` (`api.js:33-35`). Extra segments or a trailing slash give 404.
- Any method other than GET gets 405 with `Allow: GET`, checked before dispatch (`api.js:145-148`).
- `/api/ai/credits` does not fall under the owner-only `/api/admin` gate, which is correct for a per-user route.
- Tests `:162` cover 401 and 405.

### Notes (💭)
- `Promise.all` (`creditsRoute.js:22-26`) holds 3 pool connections per request (user, spend-meter and app-keys transactions). They are short, and the comment in the code says the client fetches only on mount and after a paid call. If this route is ever polled, run the calls one after another or cache `has()` and `capReached`.
- If one of the three rejects, the others still finish their own transactions. No partial-state risk, since `capReached` and `has` are read-only and the grants are idempotent.

### Follow-ups (out of scope)
- The same `...dbLogFields(err)` spread pattern elsewhere (`server/api.js:264`, `server/photos.js:198,346`, `server/backup.js:391`, `server/ai/routes.js:97`, etc.) has no `code` key before the spread, so nothing is overwritten there. Only the new route mixes the mapped code with the database code.

### Files reviewed
- `/home/user/TuDoCuaTui/server/ai/creditsRoute.js`
- `/home/user/TuDoCuaTui/server/api.js`
- `/home/user/TuDoCuaTui/server/ai/spend.js`
- `/home/user/TuDoCuaTui/server/ai/appKeys.js`
- `/home/user/TuDoCuaTui/server/ai/credits.js`
- `/home/user/TuDoCuaTui/server/db.js`
- `/home/user/TuDoCuaTui/server/errors.js`
- `/home/user/TuDoCuaTui/server/ai/creditsRoute.test.ts`
