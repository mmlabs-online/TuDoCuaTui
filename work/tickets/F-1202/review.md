## Attempt 1 — 2026-12-13
Verdict: PASS

Scope: plan slice F-1202.1 (audit table, helper, writes, read API). AC5 (admin screen) was moved to F-1202.2 when Ming approved the split (ticket Notes, batch Q1). It is not assessed here.

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0
- `pnpm format:check`: exit 0, "Finished ... on 450 files"
- `pnpm test` (TEST_DATABASE_URL set): exit 0. "Test Files 207 passed (207)", "Tests 3037 passed (3037)", 0 skipped, so the DB suites ran. The BUG-018 flake did not occur in this run. These numbers match impl-log.
- `pnpm build`: exit 0, "built in 498ms"

### Acceptance criteria
- [x] AC1: No admin route succeeds without its audit row in the same transaction.
  - Evidence: `server/ai/adminAudit.db.test.ts` › "a failing audit insert rolls back the action". A trigger installed by the test makes every audit insert fail. It covers put, delete, updateSettings, approveWelcome, addManual and commit, and the state is unchanged after each.
  - Evidence: `server/ai/creditAdmin.db.test.ts` › "audit rollback through createApp with a real pool" (end to end, 503).
  - Evidence: `server/ai/adminAudit.test.ts` › "every non-GET /api/admin route in api.js is audited or explicitly exempt" (static coverage check).
  - Code: in each store, `recordAudit` runs on the action's own tx client (appKeys.js put/delete, creditAdmin.js updateSettings/approveWelcome/addManual, characterStore.js commit). In `inTx` (server/db.js:55-78), a throw rolls the transaction back. The handlers map a throw to 503: adminRoutes.js try/catch added, adminCreditRoutes.js and characterRoutes.js use their existing catch. In characterRoutes the `finally` still deletes the orphan Drive file.
- [x] AC2: The table has no update or delete path from the app.
  - Evidence: `adminAudit.db.test.ts` › "update, delete and truncate never change a row ...", "insert without a value ... fails (42501)" and "ADMIN_AUDIT_WRITERS equals the values in the admin_audit_insert policy".
  - Evidence: `server/rls.db.test.ts` policy snapshot lists only `admin_audit_insert` and `admin_audit_read`.
  - Evidence: `adminAudit.test.ts` › source rule.
  - Migration: `db/migrations/20261213140000_admin_audit.sql` has RLS enabled and forced, no UPDATE/DELETE policy, and guard triggers on row update/delete and on truncate.
- [x] AC3: A key change records only "replaced", never the key or its hint.
  - Evidence: `adminAudit.db.test.ts` › "key put records ai_key.replaced with {provider} only; no row text contains the key, its last 4 or the masked hint".
  - Defence in depth: `recordAudit` rejects keys matching `/key|hint|cipher|secret|token|prompt/i` (adminAudit.js:86,98).
- [x] AC4: Entries record which admin acted (actor user id).
  - Evidence: `adminAudit.db.test.ts` › "one row per action with the planned shapes; actor is the caller (OWNER_A, then OWNER_B)".
  - Evidence: the route tests in adminRoutes, adminCreditRoutes and characterRoutes assert that the token user id is passed as the actor.
- [x] AC5 (slice F-1202.1 part only): the read API.
  - Evidence: `GET /api/admin/audit` returns entries latest first with a keyset cursor. `adminAudit.db.test.ts` › "45 rows, limit 20 ...".
  - Evidence: `server/ai/adminAuditRoutes.test.ts` covers 200 for owner and admin, 403 for a member, 405, 400 and 503.
  - Evidence: `adminValidate.test.ts` tests `parseAuditQuery`.
  - The screen is F-1202.2.

Ming verification after merge (copied from the plan for the PR):
- Apply the migration through the normal deploy (`migrate` one-shot) and confirm `/readyz` is green.
- Perform one admin action, then call `GET /api/admin/audit` as owner. Expect one entry with your user id.

### Issues
None.

### Rules (CLAUDE.md)
No violations found.
- R2 (project form `db/migrations/`): this is a new migration. It enables and forces RLS with named policies in the same file, adds the table to `RLS_TABLES` in migrator.js, and updates the catalog tests. No applied migration was edited.
- R3: no client or `VITE_*` changes.
- R5: nothing derived is stored.
- R7 scope: every changed file is in the plan or justified in impl-log "Out-of-plan files". `creditsRoute`, `renderLookup` and `renderRoute` db tests only add the actor argument to `appKeys.put`. The changes to `work/backlog.md`, `work/batches/2026-12-13-1.md` and `work/tickets/F-1200/ticket.md` are batch bookkeeping, which rides in the PR by project practice.
- R8: unit tests exist for `recordAudit` validation, `parseAuditQuery`, `withAdminAudit` and the invalid-actor guards.
- E12 privacy boundary: stored values are provider names, amounts, versions, character ids and user ids only.

### Blockers from review agents
None at the time of writing. The orchestrator copies any 🔴 from `security-review.md`.

### Nits (do not block)
- `needActor` duplicates the actor check inside `recordAudit` (adminAudit.js:119-121 vs 140-144). `recordAudit` could call `needActor`.
- `creditAdmin.updateSettings`: the `old ? ... : null` fallback cannot be reached in practice. The update that follows throws when there is no settings row.
- `parseAuditQuery` rejects `limit` above 50 with 400 instead of capping it, as the plan said. This deviation is recorded in impl-log and is the safer choice.

### Follow-ups (out of scope)
- Store the actor's role (owner/admin) with each entry if Ming wants it (A10).
- F-1202.2: the admin audit screen.
