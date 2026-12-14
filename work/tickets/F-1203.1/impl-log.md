# Implementation log — F-1203.1

## Attempt 1 — 2026-12-14

### Files touched
| File | Required because |
|---|---|
| `db/migrations/20261214120000_accounts.sql` | `accounts` table, backfill, RLS + policies, `account_admin_read` on 5 tables, 3 indexes |
| `server/db.js` | `withAccountTouch` (RW), `withAccountAdmin` (RO); not added to `ADMIN_AUDIT_WRITERS` / `MAINTENANCE_TASKS` |
| `server/accounts.js` | new: only module with accounts / cross-user aggregate SQL; touch, listForAdmin, statsFor, toAdminAccount, ADMIN_ACCOUNT_FIELDS, cursor, locks |
| `server/adminAccountRoutes.js` | new route handler + query parser (no drive/folders in ctx) |
| `server/ai/credits.js` | `export` on `computeBalance` only |
| `server/api.js`, `server/app.js` | route match + dispatch, `accounts` ctx, `/api/auth/me` fail-open touch, `accountStore` dep |
| `server/me.js` | comment only |
| `db/migrations/README.md`, `docs/data-model.md` | one bullet / one sentence |
| tests: `server/accounts.test.ts`, `accounts.db.test.ts`, `adminAccountRoutes.test.ts`, `app.test.ts`, `app.db.test.ts`, `db.test.ts`, `rls.db.test.ts`, `schema.db.test.ts`, `migrator.db.test.ts` | as planned |

### Tests added / changed
- accounts.test.ts: normalizeEmail, cursor round-trip/reject, toAdminAccount allow-list keys, welcome state, module boundary guard.
- adminAccountRoutes.test.ts: 403/405/503, parseAccountsQuery.
- app.test.ts: /me touch once + fail-open + log hygiene (replaces the old no-pool-call test body), admin accounts 403/200, zero Drive calls.
- db.test.ts: wrapper tests. app.db.test.ts: /me stores row, same-day repeat unchanged.
- accounts.db.test.ts (14): touch cases, RLS visibility/writes, empty list, paging, aggregates, credits parity (no grants created), privacy (ids, names, key regex).
- rls.db.test.ts, schema.db.test.ts, migrator.db.test.ts (count 25, unlink, cp, backfill test).

### Checks (actual output summary)
- typecheck: exit 0.
- format:check: "All matched files use the correct format."
- test (TEST_DATABASE_URL set, DB tests ran, none skipped): final run 221 files passed + renderRoute.db.test.ts failed once (known flake BUG-018); rerun of that file: 29 passed. Earlier full run: 222 files, 3286 tests passed. DB-heavy files rerun: 120 passed.
- build: exit 0.

### Out-of-plan files
- `server/ai/credits.test.ts`: the guard "only app.js and paidCall.js import credits.js" now includes `accounts.js` (plan reuses `computeBalance`). To keep the creditMath guard untouched, `accounts.js` computes the credit month as `vnToday(now).slice(0, 7)` instead of importing `vnMonth`.

### Follow-ups (noticed, not done)
- Q1: `aiNoticeAccepted` is always null (no server record); follow-up ticket for server-side acceptance.
- Add `docs`/ming-todo note: email is stored personal data, not in backup (orchestrator step).
- CLAUDE.md R2-R4 still name Supabase paths (plan A10).

### Scope self-check
- Could the diff be smaller? No.
- Diff size: see `git diff --stat` (about 350 lines production code + SQL, rest tests).
