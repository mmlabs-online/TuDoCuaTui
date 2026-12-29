## Attempt 1

# Security review: F-501, attempt 1

**No 🔴 blockers and no 🟡 should-fix findings. Security verdict: PASS.** There are three 💭 notes, none of which needs a change in this ticket.

This was a static read of the current files. I had no shell, so I did not run the tests, query Postgres or view the git diff. "Pre-existing" below is inferred from the plan, the impl-log and the code.

## Findings

### 💭 1. Back-dating removes the time limit on wear rows, and the endpoint has no rate limit or row cap (CWE-770)
- **Where:** `/home/user/TuDoCuaTui/server/validate.js:194-203`, `/home/user/TuDoCuaTui/server/api.js:431-433`
- **Before:** the ±1 day window meant this endpoint could add only about one new row per item per calendar day.
- **Now:** a signed-in user can script one row for every day from 1000-01-01 to today. That is about 375,000 rows per item. The number of items is not capped on this path either.
- **What limits exist:**
  - `unique (item_id, worn_on)`, so repeating a day adds nothing
  - sign-in and item ownership
  - one row per request, and a 256 KiB body limit
  - a 5-connection pool and a 5 s statement timeout
- **Effects at large volume:**
  - `items_with_stats` counts the logs per item, so that user's list gets slower.
  - `GET /api/backup` loads all logs into memory, with no cap (`/home/user/TuDoCuaTui/server/backup.js:75-80`).
  - Above 50,000 logs, restore rejects the user's own backup with `tooMany` (`BACKUP_CAPS`, `validate.js:217`).
- **Why only a note:** this is not a new capability. `POST /api/restore` already accepts 50,000 logs per call, 10 calls per hour per user, with dates back to year 1000. Ming also approved "no limit on how far back" (plan assumption 4).
- **Fix:** none here; see follow-up 1.

### 💭 2. Very old dates are accepted and stored
- **Where:** `/home/user/TuDoCuaTui/server/validate.js:57,197`
- **Behaviour:** `1000-01-01` passes, and years `0000`-`0999` give 400 `dateInvalid`. Postgres `date` goes back to 4713 BC, so every accepted value is in range and should cause no overflow or 500.
- **Risk:** data quality only. A typo such as `1026-12-28` is stored, and "−1" removes the latest wear, so it cannot target that row. Ming accepted both points (assumptions 1 and 4).
- **Fix if Ming wants one:** add a floor such as `1900-01-01` for `worn_on`, in both the server and `wearDayError`. Leave `isCalendarDate` alone, because purchase dates and restore share it.

### 💭 3. No cross-user test uses the new request shape
- **Where:** `/home/user/TuDoCuaTui/server/isolation.db.test.ts:184-192`
- **Risk:** low. The existing test covers user B sending +1 and −1 to user A's item with `today`. `worn_on` reaches the same `wearItem` SQL, so ownership is covered indirectly. The new 404 test uses an unknown id, not another user's item.
- **Fix (optional):** in that test, also send `{ delta: 1, worn_on: "2026-02-20" }` as B, then expect 404 and A's logs unchanged.

## Checked and found sound

**Input validation (`parseWearInput`)**

| Input | Result |
|---|---|
| Body is an array, `null` or a primitive | 400 `notObject` |
| `delta` is anything except the numbers 1 or -1 (`"1"`, `true`) | 400 on `delta` |
| `worn_on` is `null`, a number, an array or an object | 400 `dateInvalid` |
| `2026-02-30`, `""`, a timestamp, a five-digit year, trailing newline, non-ASCII digits | 400 `dateInvalid` |
| `worn_on` later than Vietnam today | 400 `dateFuture`, no extra day |
| `worn_on` with `delta: -1` | 400 on `delta` |
| `worn_on` and `today` together, including `today: null` | 400 on `today` |

- The future check compares strings. That is safe because the format is already fixed at `YYYY-MM-DD`.
- The older `today` shape still allows Vietnam today +1. That is existing behaviour, approved as assumption 3.

**Ownership and RLS**
- The user id comes from authentication, never from the body, and the item id must be a UUID.
- The insert selects from `items` where `i.user_id = $1`, so another user's item inserts nothing. The stats query then finds no row and returns 404, the same as for an unknown id.
- `wear_logs` has RLS enabled and forced, with an identity-based `USING` and `WITH CHECK`.
- The foreign key `(user_id, item_id)` also blocks cross-user rows, and the view is `security_invoker`.
- All values are bound parameters, so I found no SQL injection path.
- The cross-site header check and the account-deletion write block both run before this route.

**Error and log leakage**
- 400 responses contain only a fixed field name and reason, never the submitted value.
- Database errors map to generic codes. Logs keep only `code`, `constraint` and `routine`, and the access log uses the route template, not the item id or date.

**Client (`/home/user/TuDoCuaTui/src/data/repo.http.ts:72-79,122-128`)**
- `wearOn` sends exactly `{ delta: 1, worn_on }`, and `wear` still sends `{ delta, today }`.
- An old server would reject the new shape rather than record the wrong day.
- No secrets in the files reviewed. This path has no LLM call, so prompt injection does not apply.

## Follow-ups (out of scope, R7)
1. Consider a per-user write limit for item and wear writes, plus a total wear-log cap aligned with `BACKUP_CAPS.wearLogs`. It should cover restore too, because capping only the wear endpoint leaves the larger path open.
2. `GET /api/backup` has no in-flight or rate limit, unlike restore. It can also export a file that restore refuses.
