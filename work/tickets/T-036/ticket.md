# T-036: Migrator rejects two migration files with the same version

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P2 |
| Size | S |
| Areas | db, security |
| Gate | plan-approval |
| Depends on | — |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-14 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/173 |

## Goal
Two tickets can pick the same migration timestamp. The F-1201.1 plan reserves `20261213170000` for F-1201.4, and F-712.2 already shipped `20261213170000_ai_config_suggest_price.sql`. Today the migrator keeps only one of two files with the same version and silently skips the other. It must stop with a clear error instead, so a duplicate is caught in CI before it reaches production.

## Scope reference
R2 (never edit an applied migration), `db/migrations/README.md`. This is a follow-up from the F-712.2 security review (S5).

## Scope
- `server/migrator.js`: when two local files parse to the same version, fail with a `MigrationError` naming both files. Check this before any database I/O, in both `status` and `migrate`.
- A test that fails before the fix.
- `db/migrations/README.md`: one line saying versions must be unique.

## Out of scope
- Renaming any applied migration.
- The F-1201.4 migration itself. That ticket must pick a free version; see the note below.

## Acceptance criteria
- [ ] Two local files `X_a.sql` and `X_b.sql` with the same version make the migrator exit non-zero, with a message that names both files and does not touch the database.
- [ ] With unique versions, behaviour is unchanged (existing migrator tests pass).
- [ ] The repo's current `db/migrations/` passes the check.
- [ ] Checks green, including the DB tests with `TEST_DATABASE_URL`.

## Technical notes
- Files: `server/migrator.js` (`localByVersion = new Map(...)` drops duplicates silently), `server/migrator.test.ts`, `server/migrator.db.test.ts`, `db/migrations/README.md`.
- **F-1201.4 (IN_PROGRESS in another session)** plans `db/migrations/20261213170000_ai_config_audit.sql`. That version is already taken on `main`. F-1201.4 must use a later free version. Without this ticket, its file would be silently skipped.

## Test plan
- Unit: duplicate versions → error before I/O; unique versions → unchanged plan.
- DB: `migrate` against a throwaway Postgres with a duplicate in a temp directory → non-zero exit, no rows written to the migrations table.

## Notes / answers from Ming
- Plan approved (2026-12-16, batch 2026-12-16-1): Ming 2026-12-16: "duyệt hết; câu 1 A; câu 2 mặc định; cho merge T-035"; plan defaults accepted.

## Handoff

### 2026-12-16 03:59 — claude (batch 2026-12-16-1)
- Implement attempt 1 done. Reviewer: PASS. Security audit: PASS, with notes N1 and N2 that do not block.
- Checks green: format, typecheck, 3541 tests including the database tests, build. The regression tests fail on the old code.
- Opened PR #173. Its tier is high, so the agent does not merge it.
- Stopped: Ming merges PR #173, then runs `/run-batch --resume`. Next ticket: T-037.
- Agent calls: implementer x1 (33k), reviewer x1 (40k), security x1 (38k).

### 2026-12-17 03:09 — claude (batch 2026-12-16-1)
- Ming merged PR #173 (squash 6b4c750). State: MERGED.
