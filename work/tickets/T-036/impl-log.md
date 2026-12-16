# Impl log — T-036

## Attempt 1
Files touched:
- `server/migrator.js`: duplicate-version check in `readMigrationFiles` (before `readFile`) and a guard in `planMigrations`; shared `duplicateVersion` helper (MigrationError, exit 2). Required because AC 1.
- `server/migrator.test.ts`: 5 new tests (readMigrationFiles duplicate and same-prefix, planMigrations guard, runMigrations fails before connecting, real dir unique). Required because AC 1-3, R8.
- `server/migrator.db.test.ts`: "duplicate version rejects and leaves the database untouched". Required because AC 1.
- `db/migrations/README.md`: one bullet on unique versions. Required by ticket scope.

Regression test first: before the fix, `readMigrationFiles rejects two files...`, `planMigrations: duplicate...` and `runMigrations fails before connecting` failed (3 failed | 13 passed); after the fix all pass.

Checks (with TEST_DATABASE_URL on a throwaway Postgres 16, since stopped and removed):
- format:check: exit 0 ("All matched files use the correct format.")
- typecheck: exit 0
- test: Test Files 235 passed; Tests 3541 passed (no flakes hit)
- migrator.db.test.ts alone: Tests 44 passed (ran, not skipped)
- build: exit 0

Out-of-plan files: none.
Follow-ups: none. (`release_log.py` does not reject duplicates, per A6.)
Scope self-check: diff limited to the four planned files; nothing committed.
