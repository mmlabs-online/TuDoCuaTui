## Attempt 1

## Security review: BUG-020, attempt 1

**No security findings. No 🔴 blockers and no 🟡 should-fix items.**

**Limit of this review:** I had only Read/Grep/Glob, so I could not run `git diff` or the tests. I reviewed the current file contents, not the diff against `main`. Two points therefore still need a git check, best done by the reviewer:
- `git diff --exit-code main -- server/ai/renderRoute.js` should exit 0. The impl-log claims this; I did not confirm it.
- `git diff main -- server/ai/renderRoute.db.test.ts` should show no removed or changed `expect` line. The impl-log claims this too.

### What I checked
1. **Leftover change in `/home/user/TuDoCuaTui/server/ai/renderRoute.js`: no delay found.**
   - I read the whole file. It has no `setTimeout`, no sleep and no `BUG-020 TEMP` marker.
   - The last `finally` (276-290) only abandons the claim and frees the slot. Nothing sits before `if (completed)` (258).
   - The only timer is the existing Drive read deadline, `AbortSignal.timeout(GARMENT_READ_DEADLINE_MS)` (177).

2. **Secrets: none found.**
   - The `OPENAI_KEY` in the test file (line 22) is an obvious dummy, used with a fake fetch.
   - `plan.md` contains only a passwordless loopback URL for the throwaway Postgres.

3. **Security-relevant assertions: present and strict in the current file.**
   - **Tenant isolation (709-728):** B sending A's item ids gets 404, with 0 fetches, 0 Drive reads and no rows. A's render is not served to B.
   - **Log redaction (771-813):** still checks the cache key, Drive ids, photo ids, Idempotency-Key and OpenAI key, plus the field allowlist.
   - **Credits, refunds, spend and dedupe:** exact balance, state and fetch-count checks are in place.
   - There is no `.only`, `.todo` or retry. The only skip is `describe.skipIf(!dbAvailable)` (86).

4. **The test change itself: sound.**
   - `X-Request-Id` is set synchronously from a server-side `randomUUID()` (`server/app.js:152-155`), so the lookup in `post()` matches the right request.
   - The handler chain is awaited through `server/app.js:199` and `server/api.js:343` to the route's `finally`.
   - `post()` throws if no handler was recorded, so it cannot silently bring the race back.
   - The added `render_store_failed` assertion (779-783) strengthens the redaction test: an `ai_busy` answer can no longer pass it. Because `post()` waits for the cleanup, log lines written during cleanup are now covered as well.

💭 **Note, no action needed:** tests no longer send a request during the cleanup window, so a short `ai_busy` right after a render is not exercised here. Ming accepted that behaviour with the plan. From the code it costs nothing: the slot check (132-133) comes before the rate limit, claim and credit reserve.

### Follow-ups
None beyond those already in `impl-log.md`.
