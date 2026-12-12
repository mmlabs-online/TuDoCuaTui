## Attempt 1 — 2026-12-12

### Files touched
| File | Required because |
|---|---|
| `db/migrations/20261212120000_tryon_renders.sql` (new) | Table, checks, indexes, RLS enable+force, `owner_only` (AC1-3, AC5 backstop). High path. |
| `server/migrator.js` | `TRYON_RENDERS_VERSION` and `tryon_renders` in `RLS_TABLES` (guard covers the new table). High path. |
| `server/ai/renderFiles.js` (new) | Drive helpers under tag `tudo-render`, size cap, magic-byte check (AC4, AC5). |
| `server/ai/renders.js` (new) | Data access: find/claim/complete/abandon/list/delete (AC2, AC3, AC5). |
| `server/ai/renderFiles.test.ts`, `renders.test.ts`, `renders.db.test.ts` (new) | R8 and the plan's test list. |
| `server/rls.db.test.ts` | `tryon_renders` in READABLE, truncate, seed, isolation case, catalog list, pg_policies, maintenance loops (3 loops: photo-sweep and the two other maintenance tasks). |
| `server/schema.db.test.ts` | RLS-forced and `user_id uuid NOT NULL` lists. |
| `server/migrator.db.test.ts` | `TRYON` unlinked in `beforeCredit`, copied back in the credit_ops test, forced lists, new guard test, and the migration count 15 -> 16 (line 255). |
| `server/photoQuota.db.test.ts` | Truncate + "render rows do not count toward the stored cap". |
| `db/migrations/README.md`, `docs/data-model.md` | Doc names the table (plan). |

### Tests added / changed
- `server/ai/renderFiles.test.ts` (12 tests), `server/ai/renders.test.ts` (2), `server/ai/renders.db.test.ts` (14), plus the cases listed above in rls, migrator and photoQuota db tests; all names as in the plan.

### Checks (actual output summary)
- typecheck: `pnpm typecheck` exit 0.
- format:check: "All matched files use the correct format."
- test: `pnpm test` with a local Postgres 16 (`TEST_DATABASE_URL`, scram auth): Test Files 187 passed (187), Tests 2664 passed (2664). The 7 touched/new test files re-run alone: 133 passed, none skipped, so the `*.db.test.ts` files ran.
- build: `pnpm build` exit 0 ("built in 728ms").

### Out-of-plan files
- None in the diff. One in-file edit not listed in the plan: `server/migrator.db.test.ts:255` (migration count 15 -> 16), forced by the new migration.

### Follow-ups (noticed, not done)
- As in the plan: F-711.4 adds `render` to `credit_ops.kind`; F-711.5 render orphan sweep; CLAUDE.md R2-R4 still describe Supabase.
- Env note: the DB tests need password (not trust) auth, because `migrate.cli.test.ts` expects a wrong password to fail.

### Scope self-check
- Could the diff be smaller? No; every file is on the plan list.
- Diff size: about 330 production lines (SQL + 2 modules), about 500 test lines, a few doc lines. Nothing committed.
