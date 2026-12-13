# Security review — F-1201.4

## Attempt 1

## Security review: F-1201.4, attempt 1 (read-only, ran nothing)

**Verdict: no 🔴 blockers and no 🟡 should-fix items. Security-wise it can PASS. Five 🟢 notes below.**

What I read: `ticket.md` and `plan.md`; the new migration; `server/db.js:40-180`; `server/ai/aiConfig.js`, `aiConfigRules.js`, `adminAudit.js`, `adminValidate.js` and `adminAiConfigRoutes.js`; `server/api.js:160-230`; `server/me.js` (`canAdmin`, `isOwner`, `OWNER_ONLY_ROUTES`); the merged migrations `20261213140000_admin_audit.sql` and `20261213160000_ai_config.sql`; the test names in `aiConfig.test.ts` and `adminAiConfigRoutes.test.ts`; and the body of `adminAiConfig.db.test.ts`. I did not open the bodies of `adminValidate.test.ts`, `aiConfigRules.test.ts` or `db.test.ts`, or any `.env*` file.

### What I confirmed is correct
- **Admin access, two layers.**
  - `server/api.js:168-177`: every `/api/admin/*` request from a non-admin gets 403 before any route matching.
  - `server/ai/adminAiConfigRoutes.js:33-36`: the handler checks `canAdmin` again.
  - `canAdmin` means the owner or `isAdmin === true` (strict). Members get 403 on both GET and PUT (route test line 84, DB test line 122).
- **Only the owner can raise the cap.**
  - `canRaiseCap = isOwner(userId, ownerSub)` (`adminAiConfigRoutes.js:41`) comes from the server. Nothing in the request body can set it.
  - `aiConfig.js:97-100` compares the new cap with the stored row under `select … for update`. A concurrent owner write cannot slip in between the check and the update.
  - If `ownerSub` is null, nobody can raise the cap (fails closed).
  - The DB test (lines 111-124) proves a non-owner raise leaves the row and the audit log unchanged, and a lower is allowed and audited. The concurrency test (lines 171-183) shows the two writes run one after the other.
- **Input validation** (`server/ai/adminValidate.js:85-108`).
  - `exactObject` requires exactly the expected keys (own keys only), at the top level and in `prices`.
  - Prices must be `Number.isInteger` and 0..100. The cap must be an integer 0..20,000,000. `tryOnEnabled` must be `typeof boolean`. Strings, floats and null are rejected.
  - Only the parsed values reach the SQL, and they go in as `$1..$6` parameters (`aiConfig.js:104-115`).
  - The DB also enforces `check (… between 0 and 100 / 0 and 20000000)` (`20261213160000_ai_config.sql:14-18`).
  - The body is capped at 4096 bytes (`adminAiConfigRoutes.js:12,49`).
- **RLS on `ai_config`.** RLS is enabled and forced. UPDATE is allowed only under `'ai-config-admin'`, and there is no insert or delete policy. `withAiConfigAdmin` (`server/db.js:170-180`) clears `app.user_id`, and `tudo.maintenance` is passed only as `$1`. The admin GET uses the read-only `withAiConfig` transaction.
- **`admin_audit` stays append-only.**
  - The new migration (`db/migrations/20261213170000_ai_config_audit.sql:6-7`) only adds `'ai-config-admin'` to the insert `with check`. It creates no select, update or delete policy and drops no guard.
  - The `admin_audit_guard` triggers still block update, delete and truncate.
  - `ADMIN_AUDIT_WRITERS` (`server/db.js:45-50`) matches the migration.
  - No applied migration was edited (new file, R2 spirit).
- **The audit row is written in the same transaction.**
  - `recordAudit` runs on the same client as the last statement (`aiConfig.js:118-123`). If it fails, `inTx` rolls back the UPDATE.
  - `invalidate()` runs only after a successful commit (`aiConfig.js:126`).
  - The DB test with the `fail_audit` trigger (lines 154-169) proves a failed audit insert gives 503 and the row is unchanged.
  - `needActor` rejects a bad actor id before any query.
- **No secrets leak.**
  - Audit values are five flat numbers and booleans (`aiConfigRules.js:77-85`). None of the key names match `SECRET_KEY_RE` (`tryOnEnabled` does not contain "token").
  - Logs carry only event, id, action and code (`adminAiConfigRoutes.js:32`): no amounts and no user ids.
  - The catch-all answers 503 `db_unavailable` with no error text and logs no error message (`adminAiConfigRoutes.js:66-69`).
  - The GET response has no secret fields.
- **Write protections.** `forbidden_origin` blocks cross-site and same-site writes, and 405 returns `Allow: GET, PUT` (`api.js:185-192`).

### Findings
- 🟢 Note, `server/ai/aiConfig.js:98`. By design (OQ-36), an admin who is not the owner can set every price to 0, turn try-on off, or lower the cap to 0, which turns AI off for everyone at once. This is within the decision. The extra confirmation for a price of 0 is UI-only (F-1201.2), so the API accepts 0 without it. The dollar spend is still bounded by the cap, which only the owner can raise. Fix: none needed. Ming may want to know the API alone does not enforce the confirmation.
- 🟢 Note, `server/ai/aiConfig.js:97-100`. The `forbidden_raise` path commits a transaction that only held the row lock. That is harmless and holds the lock only briefly. Fix: none needed.
- 🟢 Note, `server/ai/adminAiConfigRoutes.js:33-36`. The handler's own `canAdmin` check can never be reached through `api.js`, because the blanket gate answers first. It is worth keeping as defence in depth. Fix: none needed.
- 🟢 Note, `server/ai/aiConfigRules.js:110`. An unparseable `updated_at` makes `toISOString()` throw a RangeError. The route's catch turns that into 503 (plan A6). Safe. Fix: none needed.
- 🟢 Note, `server/ai/aiConfig.js:101`. Comparing the request with the locked row (`sameAiConfig`) means a no-op PUT writes no audit row, as plan A1 intends. The DB test at line 104 covers it. Fix: none needed.

### Follow-ups (out of scope)
- None needed for security. The whole security picture rests on the `isAdmin` flag coming from verified token claims (D60). That is merged code, not this diff, and I did not re-verify it.

## Attempt 2


## Security review: F-1201.4, attempt 2 (rework cc686fa)

**Verdict: no 🔴 or 🟡 findings.** The rework adds no security issue. The test now checks the authorization and audit rules more strictly than in attempt 1, not less.

### Findings
- 🟢 **No test code reaches the product.** The change touches only `/home/user/TuDoCuaTui-b-F-1201.4/server/ai/aiConfig.test.ts`. `/home/user/TuDoCuaTui-b-F-1201.4/.dockerignore:13` (`**/*.test.ts`) keeps the file out of the image, and the Dockerfile comment at line 34 says the same. The `fakeAdminPool`, `fakeConfigPool`, `cachedReads` and `dml` helpers exist only in the test file and are not exported. The impl-log says no product code changed.
- 🟢 **The authorization checks are not weaker.**
  - Lines 183-197: a non-owner who tries to raise the cap still gets `forbidden_raise`. The test asserts no UPDATE and no audit insert (`dml(sqls)` is `[]`), a `for update` lock, and a commit. It now also checks that the cache is kept: a following `get()` adds no select. This replaces the dead spy and checks behaviour instead.
  - Lines 199-214: when a non-owner lowers the cap, the test asserts this order: update, then the audit insert as the second-to-last statement, then commit. After that, exactly one fresh read happens, and the next read comes from the cache.
- 🟢 **The audit trail is still enforced** (lines 230-241). If the audit insert fails, the update rejects and rolls back, nothing is committed, and the cache is kept. So a config change cannot commit without its audit row.
- 🟢 **Input checking happens before any query** (lines 243-247). An invalid `actorUserId` throws, and no SQL runs.
- 🟢 **No secrets.** The file has no keys or credentials. The only UUID is a made-up test actor (line 124). The static source rules at lines 262-275 are unchanged: `ai_config` SQL stays only in `aiConfig.js` and `db.js`, and nothing mentions `MONTHLY_CAP_MICRO_USD`.
- 💭 **Note (not a defect):** when an update sends the same values as stored, the test does not check the cache (impl-log, Attempt 2). That case writes nothing, so there is no security impact.

### Follow-ups
None.

I did not read any `.env*` files. I read only the test file, the `## Attempt 2` section of the impl-log, and the Docker ignore rules.
