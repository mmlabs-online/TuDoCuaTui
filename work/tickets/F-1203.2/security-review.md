# Security review — F-1203.2

## Attempt 1

## Security review: F-1203.2, attempt 1 (AI-Generated Code Security Auditor)

Worktree: /home/user/TuDoCuaTui-b-F-1203.2. I had only Read, Grep and Glob, so I could not run `git diff origin/main...HEAD` or any checks. I reviewed the files the ticket names and their callees directly. I did not read any `.env*` file.

**Verdict: no 🔴 blockers. No 🟡 should-fix in this diff.** The four 🟢 items below are notes, not required changes.

### All six focus points hold

1. **Admin-only (403).** Two layers check this, and both run before any route matching or query.
   - The global `/api/admin/*` `canAdmin` guard in `/home/user/TuDoCuaTui-b-F-1203.2/server/api.js:177-186`.
   - A second `canAdmin` check inside the handler at `/home/user/TuDoCuaTui-b-F-1203.2/server/adminAccountRoutes.js:103-106`, which runs before the method, store and id checks.
   - Wiring at `api.js:89-91` and `api.js:227-239` passes no `drive` or `folders`. `photoCap` is `photoQuota.storedCap`, which is pure (`server/photoQuota.js:47`), so the route makes no Drive call.
2. **userId validation.** `adminAccountRoutes.js:114-118` uses `toUserId(targetId)` and requires `target === targetId`. `toUserId` (`server/user.js:14-17`) rejects the nil uuid and anything that is not a uuid. The exact-match check also rejects upper-case and padded ids. `pathname` is not percent-decoded (`server/app.js:138`), so an encoded id fails the same check. Any query parameter gets a 400 (`adminAccountRoutes.js:119-122`). All of this happens before `accounts.getAccount`. The test at `server/adminAccountRoutes.test.ts:188` covers bad, nil, upper-case and query-param inputs and asserts the store is never called.
3. **Account-admin context stays in one module.** `withAccountAdmin` is called only at `/home/user/TuDoCuaTui-b-F-1203.2/server/accounts.js:208` (new `getAccount`) and `accounts.js:238` (existing list). It opens a read-only transaction (`server/db.js:292-302`). Apart from `db.js`, the literal `account-admin` appears only in a comment in `accounts.js:130`. The module-boundary test (`server/accounts.test.ts:131-145`) still holds.
4. **Privacy boundary.**
   - The grants query (`accounts.js:220-221`) selects only `bucket, amount, period, approved_at, created_at`. It does not select `id`, `user_id` or `grant_key`, and it does not touch `credit_ops`. It is filtered by the validated id and capped at `GRANT_HISTORY_LIMIT` (100), a constant, so nothing user-controlled is interpolated into the SQL.
   - `toAdminGrant` (`accounts.js:107-115`) maps from an allow-list.
   - The account part reuses `toAdminAccount` and `statsFor` from F-1203.1, which return counts and sums only.
   - There is no item, photo, render or Drive data anywhere in the response. Email comes only through the admin-gated route. Responses are `Cache-Control: no-store` (`server/http.js:41`).
5. **No PII in logs.** `note()` (`adminAccountRoutes.js:102`) logs only `{event, id (request uuid), action, code}`. The `catch` blocks do not log the error object. The access log records the route template, not the path, so the target userId never reaches a log (`server/app.js:124-133`, `api.js:192`).
6. **Client parser.** `getAccount` in `/home/user/TuDoCuaTui-b-F-1203.2/src/data/aiAdmin.ts:484-488` validates the uuid and rejects nil before calling `fetch` (`accountPath`, `aiAdmin.ts:328-332`).
   - `toAdminAccount` (`aiAdmin.ts:189-226`) and `toAdminGrant` (`aiAdmin.ts:228-245`) build new objects from allow-listed fields, so unknown keys are dropped.
   - Bad types or enum values throw `internal`.
   - `listAccounts` checks the cursor against `CURSOR_RE` and URL-encodes it.
   - The new `Account*.tsx` components have no `dangerouslySetInnerHTML`, `href`, `<img>`, `console.*` or web storage use.

### Findings

1. 🟢 **The client does not check that the returned account is the one it asked for.** `aiAdmin.ts:487` does not compare `j.account.userId` with the requested `userId`. If a proxy, cache or server bug returned another account, the detail screen would show it under the wrong row. The risk is low because both sides are admin-only.
   - Fix: after parsing, add `if (account.userId !== userId) throw bad();`.
2. 🟢 **Grant date and period strings are not format-checked.** `aiAdmin.ts:233-235` accepts any string for `period`, `approvedAt` and `createdAt`. This is not an injection risk, because React escapes text. It only means a malformed value would be displayed as-is.
   - Fix: check `period` against `/^\d{4}-(0[1-9]|1[0-2])$/`, and require the two date fields to parse with `Date.parse`. Otherwise throw `bad()`.
3. 🟢 **The plan and the code describe extra keys differently.** In plan.md AC 2, one test name says a body with extra photo/item/drive keys is rejected as `internal`. The test plan and the code say unknown keys are dropped. Dropping is safe. The reviewer should confirm that the test name in `src/data/aiAdmin.test.ts` matches what the code does.
4. 🟢 **Carry-over from F-1203.1, not a defect of this diff.** F-1203.1 security finding 1 is still open: the boundary test only checks which files mention the wrapper name, not the `account-admin` / `account-touch` setting literals. This ticket adds a second caller of that wide RLS context, so the extra check is now worth more.
   - Fix: extend the test at `server/accounts.test.ts:131-145` to assert those two literals appear in no non-test `server/**/*.js` file except `db.js`. The comment at `accounts.js:130` would then need rewording or an exclusion.

### Follow-ups (out of scope)
- The literal-scan hardening in finding 4, as its own ticket or a solo change.
- `PendingSection` and `AccountDetail` now repeat about 20 lines of the approve flow, as the plan already notes. This is not a security issue.

### Not verified
- I ran nothing, so typecheck, unit tests and `*.db.test.ts` (privacy and read-only behaviour against Postgres) still need a run with results recorded in review.md.
- I did not diff against `origin/main`, so I cannot confirm the change set is limited to the plan's file list.
