# Review — T-036

## Attempt 1 — 2026-12-16
Verdict: PASS

Reviewed: branch `claude/amazing-einstein-mnnup0`, implementation commit a7e1105, `git diff origin/main...HEAD`.

### Checks (run by reviewer)
- `pnpm format:check`: exit 0. "All matched files use the correct format."
- `pnpm typecheck`: exit 0. This covers both `tsc --noEmit` and `tsc -p tsconfig.server.json`.
- `pnpm test` with `TEST_DATABASE_URL` set to a throwaway Postgres 16 (password auth, under `/var/tmp`, stopped and removed afterwards): exit 0. "Test Files 235 passed (235); Tests 3541 passed (3541)". None of the known flakes appeared.
- `vitest run server/migrator.db.test.ts --reporter=verbose` with the same database: "Tests 44 passed (44)", none skipped. The output includes `✓ ... duplicate version rejects and leaves the database untouched`.
- `pnpm build`: exit 0.
- Regression check: I replaced `server/migrator.js` temporarily with `origin/main`'s version and ran `server/migrator.test.ts` and `server/migrator.db.test.ts`. Result: "Tests 4 failed | 56 passed (60)". The 4 failures were `readMigrationFiles rejects two files with the same version`, `planMigrations: duplicate local version -> MigrationError exit 2`, `runMigrations fails before connecting` and the DB test `duplicate version rejects and leaves the database untouched`. I then restored the fixed file, and the working tree is clean. This matches impl-log, which reports 3 unit failures; it ran without the DB.

### Acceptance criteria
- [x] Two files with the same version make the migrator fail non-zero (exit 2). The message names both files, and the database is not touched. Evidence:
  - `server/migrator.js:101-107`: the check runs in the sorted loop before `readFile`.
  - `server/migrator.js:31-32`: `MigrationError(..., 2)`.
  - `server/migrator.js:180` (unchanged): `readMigrationFiles` runs before `pg.Client` is created and connected.
  - Tests: `server/migrator.test.ts:144` checks both names in order, exit 2, and that no SQL appears in the message. `server/migrator.test.ts:181` shows that an unreachable connection string still gets the duplicate error with exit 2. `server/migrator.db.test.ts:112` shows that `schema_migrations`, `t_dup_a` and `t_dup_b` are all null afterwards.
  - Exit-code propagation is unchanged in `server/migrate.js`.
- [x] Unique versions behave as before. Evidence: all existing tests in `migrator.test.ts`, `migrator.db.test.ts` and `migrate.cli.test.ts` pass. `server/migrator.test.ts:155` covers the same name prefix with different versions. `server/migrator.test.ts:162` checks that unique input still gives the same plan.
- [x] The current `db/migrations/` passes. Evidence: `server/migrator.test.ts:193` (unique versions, and `readMigrationFiles` resolves). The DB test "applies all migrations to a fresh database" also passes.
- [x] Checks are green, including the DB tests with `TEST_DATABASE_URL`. Evidence: see Checks.
- README line: `db/migrations/README.md:6`.

### Issues
None.

### Scope
- The implementation commit a7e1105 changes exactly the four planned files: `server/migrator.js`, `server/migrator.test.ts`, `server/migrator.db.test.ts` and `db/migrations/README.md`, plus T-036's own work files.
- The other files in the branch diff (`work/batches/2026-12-16-1.md`, `work/tickets/T-039/ticket.md`, `work/tickets/T-036/ticket.md` state and claim) are orchestrator bookkeeping from commit 3023bcb and a7e1105. They are not code, and they follow the batch note that this session keeps its state on this branch.
- No unnamed High path was changed. No migration was added or edited.

### Rules (CLAUDE.md)
No violations found.
- R2: no migration was touched.
- R7: the diff stays inside the plan.
- R8: the new pure logic in `planMigrations` and `readMigrationFiles` has unit tests.
- The error message carries only file names, with no SQL and no directory path. This is consistent with the `migrator.js` header rule about not logging config.

### Blockers from review agents
None.

### Nits (do not block)
- `server/migrator.js:60` and `:106` use a truthiness check (`if (prev)`). In `planMigrations`, a direct caller could pass a ref with an empty `name`. A repeated version would then not be caught by the loop, even though the size check at :56 detected it. Files from disk cannot hit this, because `FILENAME_RE` requires a non-empty name. `prev !== undefined` or `first.has(...)` would be stricter.
- `server/migrator.test.ts:193` reads the real directory with `readdirSync` the same way the existing "real db/migrations files" block does. It is slightly redundant with that block, but harmless.

### Follow-ups (out of scope)
- `.github/scripts/release_log.py` does not reject duplicate versions (plan A6). Add a check there if the release log should also fail on a duplicate.
