## Attempt 1 — 2026-12-13 (slice F-1202.1: table, writes, read API)

### Files touched
| File | Required because |
|---|---|
| `db/migrations/20261213140000_admin_audit.sql` (new) | Table, RLS enable+force, insert/read policies, append-only guard triggers (AC1, AC2) |
| `db/migrations/README.md` | Bullet for the new migration |
| `server/db.js` | `ADMIN_AUDIT_WRITERS`, `withAdminAudit` |
| `server/migrator.js` | `ADMIN_AUDIT_VERSION`, `admin_audit` in `RLS_TABLES` |
| `server/ai/adminAudit.js` (new) | actions, route coverage lists, `recordAudit`, `needActor`, `createAdminAuditLog().list` |
| `server/ai/adminAuditRoutes.js` (new) | `GET /api/admin/audit` |
| `server/ai/adminValidate.js` | `parseAuditQuery` |
| `server/ai/appKeys.js`, `creditAdmin.js`, `characterStore.js` | actor parameter and `recordAudit` in the action's own transaction |
| `server/ai/adminRoutes.js`, `adminCreditRoutes.js`, `characterRoutes.js` | pass token user id as actor; PUT/DELETE key get try/catch -> 503 (A9) |
| `server/api.js`, `server/app.js` | route match, ctx, dispatch, `adminAudit` plumbing |
| `server/README.md` | route row and audit note |
| Tests: `adminAudit.test.ts`, `adminAudit.db.test.ts`, `adminAuditRoutes.test.ts` (new); `adminValidate.test.ts`, `db.test.ts`, `appKeys(.db).test.ts`, `creditAdmin(.db).test.ts`, `characterStore.db.test.ts`, `adminRoutes.test.ts`, `adminCreditRoutes.test.ts`, `characterRoutes.test.ts`, `rls.db.test.ts`, `schema.db.test.ts`, `migrator.db.test.ts` | per plan |

### Tests added / changed
- adminAudit.test.ts: recordAudit validation before any query; single insert without `returning`; static route coverage; source rule (only adminAudit.js and db.js query the table)
- adminAudit.db.test.ts: append-only, insert/select by value, writers == policy, check constraints, one row per action with shapes and actors, no-op outcomes write none, key content (no key, last 4 or hint), rollback of all six actions via a failing trigger, list paging
- creditAdmin.db.test.ts: PUT settings with failing audit insert -> 503, settings unchanged (end to end)
- creditAdmin.test.ts: invalid actor throws before connect()
- adminAuditRoutes.test.ts, adminValidate.test.ts (parseAuditQuery), db.test.ts (withAdminAudit)
- adminRoutes / adminCreditRoutes / characterRoutes tests: store receives the token user id as actor
- Catalog tests (rls, schema, migrator): `admin_audit` and its two policies; migrator count 20 -> 21; `beforeCredit` removes/copies the new file

### Checks (actual output summary)
- typecheck: exit 0
- format:check: "All matched files use the correct format."
- test (TEST_DATABASE_URL set): Test Files 207 passed; Tests 3037 passed. An earlier full run had one failure in `renderRoute.db.test.ts` (concurrent redraw / replay, the known BUG-018 flake); the final run was green.
- build: exit 0 (built)

### Out-of-plan files
- `server/ai/creditsRoute.db.test.ts`, `server/ai/renderLookup.db.test.ts`, `server/ai/renderRoute.db.test.ts`: only the `appKeys.put(..., OWNER_A)` actor argument (signature change, typecheck failed otherwise).

### Deviations from the plan
- Real F-1200 code matched the plan's assumptions (`canAdmin`, `isOwner`, `isOwnerOnlyRoute`, `isAdmin` in ctx); the audit route gets the early `/api/admin/*` gate from `api.js` plus its own `canAdmin` check.
- Append-only test: the plan said update/delete fail with 23514 under every writer value. Under forced RLS with no UPDATE/DELETE policy the app role sees no rows, so the statement changes 0 rows and the row-level guard never fires; 23514 is raised for the DB owner/admin role and for TRUNCATE in every context. The test asserts exactly that (rows unchanged in all cases).
- Migration policy `with check` is stored by Postgres as `= ANY (ARRAY[...])`; the rls snapshot and the writers-vs-policy test use that form.
- `updateSettings` and `commit` became `async` so an invalid actor rejects instead of throwing synchronously.
- `parseAuditQuery` rejects `limit` over 50 (400) rather than capping it.

### Follow-ups (noticed, not done)
- Actor role (owner/admin) is not stored (A10).
- F-1202.2 admin screen (separate ticket).

### Scope self-check
- Could the diff be smaller? No; signature-change test edits are mechanical.
- Diff size: see `git diff --shortstat` of the commit.
