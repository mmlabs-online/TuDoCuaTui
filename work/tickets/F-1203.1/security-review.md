# Security review — F-1203.1

## Attempt 1

## Security review: F-1203.1 (attempt 1)

**Verdict: no blockers.** There is one 🟡 (hardening the guard test) and four 🟢 notes. I read the files only. I had no shell, so I could not run `git diff` or the checks, and the `*.db.test.ts` files are still unrun from my side. The REVIEW stage must run them with Postgres before it can say the DB-level claims below hold at runtime.

### What I checked and found sound
- **Email (PII) handling.**
  - The email comes only from a verified token: `server/identity.js:129` rejects a token unless `email_verified` is true, and L141-142 read the email.
  - It is trimmed and checked before it is stored (`server/accounts.js:32-37`).
  - It never goes into a log. The `/me` error log is `{event:"account_touch", id, code}` (`server/api.js:300-304`). The admin route logs only a fixed event and a code (`server/adminAccountRoutes.js:52`). The access log records the route template, never the URL or query (`server/app.js:125-132`), so cursors (which contain user ids) are not logged.
  - Tests back this up: `server/app.test.ts:519-535` checks that neither the sub nor the email appears in any log line, and `server/adminAccountRoutes.test.ts:85` checks the same for the admin route's logs.
  - The `/me` response body is unchanged (`server/api.js:305`). The email appears in no audit row and no backup or restore code (no match in `server/backup*/restore*/export*`).
- **RLS on `accounts`** (`db/migrations/20261214120000_accounts.sql:49-60`).
  - RLS is enabled and forced.
  - The three `accounts_touch_*` policies require both `maintenance='account-touch'` and `user_id = app_user_id()`. So a plain `withUser` transaction (maintenance `''`) sees 0 rows, its own row included, and the touch context can see and write only the caller's row.
  - There is no DELETE policy. `account_admin_read` allows SELECT only.
  - Tests cover this: `server/accounts.db.test.ts:144-200` checks withUser A and B, touch as A against B (insert gives 42501, update affects 0 rows), the other maintenance values and `''` (0 rows), and that the admin context cannot write.
  - `withAccountTouch` validates the uuid before it connects (`server/db.js:269-282`).
- **The new `account_admin_read` policies on 5 tables** (migration L64-73). Each is SELECT only, and the only condition is the setting comparison. The value is set as a constant in a single place, `withAccountAdmin`, which runs a read-only transaction (`server/db.js:292-302`, `begin read only`). No other wrapper in `db.js` sets `tudo.maintenance` from caller input: `withMaintenance` checks the value against a list (L114), and every other wrapper uses a constant. The touch context (read-write) uses a different value, so it cannot match these policies.
- **Admin-only access.** Every `/api/admin/*` request gets 403 for anyone who is neither admin nor owner, before any route matching (`server/api.js:174-183`). The handler checks `canAdmin` again (`server/adminAccountRoutes.js:53-56`). Tests: `server/app.test.ts:538-548` and `server/adminAccountRoutes.test.ts`.
- **Privacy boundary.**
  - The aggregate SQL selects only `user_id`, `count`, `sum(bytes)` and `approved_at` (`server/accounts.js:110-127`). `computeBalance` selects only sums (`server/ai/credits.js:86-104`).
  - The response is built from an allow-list (`toAdminAccount`, L69-88). The context passes no `drive` or `folders`, and `photoCap` is a pure function (`server/photoQuota.js:47`).
  - The DB privacy test (`server/accounts.db.test.ts:315-356`) seeds item, photo and render ids, names and Drive ids, then checks they are absent and that no key matches the forbidden-key regex.
- **Input validation.**
  - `limit` must match `/^[1-9][0-9]?$/` and be at most 50. Unknown or duplicate params get 400 (`server/adminAccountRoutes.js:14-30`).
  - The cursor decode is strict: base64url charset, a canonical re-encode check, exactly 2 parts, a valid calendar date or empty, and a valid uuid (`server/accounts.js:47-57`).
  - The SQL is fully parameterised; the only interpolated pieces are the constants `KEY` and `where` (L187-192).
- **Backfill that lifts FORCE RLS** (migration L23-47). It turns FORCE off and back on for the same five tables. The migrator runs each file in one transaction (`server/migrator.js:239-256`), and `ALTER TABLE` takes an exclusive lock, so other sessions never see the gap. The runner also fails a file that leaves a table unforced. `tudo.owner_sub` is validated before it is set (`server/migrator.js:179`, `243`). Nothing outside the five tables and `accounts` is touched.

### Findings
1. 🟡 **The guard test checks the wrapper name, not the policy value.** `server/accounts.test.ts:95-109` only checks which files mention `withAccount(Touch|Admin)`. A future module could get the same access by running `set_config('tudo.maintenance','account-admin',true)` on a client itself, and the test would still pass.
   - **Risk:** That context can read whole rows of `items` (names, notes, prices), `item_photos` (`drive_file_id`), `tryon_renders` (Drive ids) and `credit_ops` (`result jsonb`, which holds stored AI outputs, added in `20261124120000_credit_ops_replay.sql:18`). All of these are on the D61 "may not see" list. The plan names this guard as the isolation layer, because D24 means there is only one DB role.
   - **Fix:** In the same test, also assert that the literals `account-admin` and `account-touch` appear in no non-test `server/**/*.js` file except `db.js`. Optionally extend the scan to `.mjs`/`.cjs`/`.ts` files that are not tests.
2. 🟢 **Wide by design.** `account_admin_read` on `credit_ops` (migration L72-73) exposes the `result` column to that context, but the only reason it exists is the balance sums. This is acceptable given the read-only transaction, the aggregate-only SQL and the privacy test. Record it in the README bullet for the migration so later tickets do not select from it. A column-restricted view would be a D24 follow-up, not part of this diff.
3. 🟢 **400 response echoes the param name.** `server/adminAccountRoutes.js:17` puts the caller's unknown param name into `{field}` with no length limit. The response is admin-only JSON with `no-store`, so the impact is negligible. Optionally truncate it, or return a fixed `field: "query"`.
4. 🟢 **`statsFor` is exported for later tickets.** It is meant to be called inside an account-admin transaction (`server/accounts.js:102-106`, plan contract). F-1203.2 and F-1204 must call it through new functions in `accounts.js`, not by opening that transaction elsewhere. The guard in finding 1 enforces this; put it in F-1203.2's plan.
5. 🟢 **`/me` waits for the touch** (`server/api.js:300-304`). It waits on the 5-connection pool, but it never waits on the advisory lock (it uses the non-blocking try-lock) and it fails open. There is no security issue; under pool exhaustion the cost is latency only.

### Follow-ups (out of scope)
- Q2 in the plan: tell users that their email is now stored (D61). Ming decides.
- CLAUDE.md R2-R4 still name Supabase paths; the real ones are `db/migrations/` and `server/` (plan A10).

### Files reviewed
- /home/user/TuDoCuaTui-b-F-1203.1/db/migrations/20261214120000_accounts.sql
- /home/user/TuDoCuaTui-b-F-1203.1/server/db.js
- /home/user/TuDoCuaTui-b-F-1203.1/server/accounts.js
- /home/user/TuDoCuaTui-b-F-1203.1/server/adminAccountRoutes.js
- /home/user/TuDoCuaTui-b-F-1203.1/server/api.js
- /home/user/TuDoCuaTui-b-F-1203.1/server/app.js
- /home/user/TuDoCuaTui-b-F-1203.1/server/ai/credits.js
- /home/user/TuDoCuaTui-b-F-1203.1/server/accounts.test.ts
- /home/user/TuDoCuaTui-b-F-1203.1/server/accounts.db.test.ts
- /home/user/TuDoCuaTui-b-F-1203.1/server/migrator.js

`server/me.js` changes only a comment, so I did not open it.
