Status: READY

# Plan — T-036: Migrator rejects two migration files with the same version

## Scope summary
Not a feature-list item. This is a follow-up from the F-712.2 security review (S5). Scope reference: R2 and `db/migrations/README.md`.

- Ticket, Goal: "Today the migrator keeps only one of two files with the same version and silently skips the other. It must stop with a clear error instead, so a duplicate is caught in CI before it reaches production."
- Ticket, Scope: "`server/migrator.js`: when two local files parse to the same version, fail with a `MigrationError` naming both files. Check this before any database I/O, in both `status` and `migrate`." Also "A test that fails before the fix", and "`db/migrations/README.md`: one line saying versions must be unique."
- CLAUDE.md R2: "never edit an applied migration".
- `db/migrations/README.md:5`: "File name: `YYYYMMDDHHMMSS_snake_case.sql`. Any other `.sql` name is a configuration error."
- `server/migrate.js:3`: "Exit codes: 0 ok or no-op, 1 runtime failure, 2 configuration error."

**Correction to the ticket: there is no `status` command.** I confirmed the consult's finding.
- `server/migrate.js:29-44` is the only CLI, and it calls only `runMigrations`.
- `package.json` has no migrate or status script.
- CI (`.github/workflows/ci.yml:40-46`), `scripts/check-image.sh:110,163-166` and the deploy compose file (`deploy/deployment-repo/apps/tudocuatui/compose.yml:83`) all run `node server/migrate.js`.
- `release.yml:184-195` passes `db/migrations` to `.github/scripts/release_log.py`. That script builds a release log and does not apply migrations. It is out of scope.

The ticket's "both `status` and `migrate`" therefore becomes: the one `runMigrations` path, via `readMigrationFiles`, plus a defensive guard in the pure `planMigrations`.

**Outdated ticket note:** F-1201.4 is now MERGED (`work/backlog.md:172`). It shipped `20261213180000_ai_config_audit` (README:36), so `db/migrations/` has no duplicate today. AC 3 still applies.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Two local files `X_a.sql` and `X_b.sql` with the same version make the migrator fail with exit code 2 (non-zero). The message names both files. The database is not touched. | Four tests: `migrator.test.ts › readMigrationFiles › rejects two files with the same version` (`MigrationError`, `exitCode` 2, message contains both file names, no SQL text). `migrator.test.ts › runMigrations › duplicate version fails before connecting` (an unreachable `connectionString` still gives the duplicate error with exit 2, not the connect error with exit 1). `migrator.db.test.ts › duplicate version rejects and leaves the database untouched` (`to_regclass('schema_migrations')` is null afterwards). Exit-code mapping: `migrate.js:11-13` sets `process.exitCode = err.exitCode` for every `MigrationError` (unchanged). |
| 2 | With unique versions, behaviour is unchanged. | All existing tests in `server/migrator.test.ts`, `server/migrator.db.test.ts` and `server/migrate.cli.test.ts` pass unchanged. The new `planMigrations` guard test also checks that unique input gives the same plan as before. |
| 3 | The repo's current `db/migrations/` passes the check. | Two tests: `migrator.test.ts › real db/migrations files › have unique versions`, and `readMigrationFiles(realDir)` resolves. The DB test "applies all migrations to a fresh database" (`migrator.db.test.ts:73`) still passes. |
| 4 | Checks are green, including the DB tests with `TEST_DATABASE_URL`. | Run `pnpm format:check`, `pnpm typecheck`, `pnpm test` and `pnpm build`. Run `pnpm test` with `TEST_DATABASE_URL` set, and confirm in impl-log that the `migrator.db` tests ran and were not skipped. |

## Ming verification after merge
None. CI runs the DB tests, and the CLI smoke test at `ci.yml:40-46` runs on the real directory.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/migrator.js` | (a) `readMigrationFiles` (lines 82-88): keep a `Map<version, filename>`. On a repeated parsed version, throw `MigrationError("duplicate migration version <v>: <first> and <second>", 2)` before `readFile` runs. (b) `planMigrations` (line 47): after building `localByVersion`, if `localByVersion.size !== local.length`, find the repeated version and throw `MigrationError("duplicate migration version <v>: <v>_<nameA>.sql and <v>_<nameB>.sql", 2)`. | AC 1. This closes both silent drops: the `Map` at :47 and `files.find` at :235. | **Yes** (`server/**`) |
| `server/migrator.test.ts` | Add tests: `readMigrationFiles` duplicate and unique (with `mkdtemp`), the `planMigrations` duplicate guard, `runMigrations` failing before connect, and unique versions in the real directory. Import `readMigrationFiles` and `runMigrations`. | AC 1-3; R8 | **Yes** |
| `server/migrator.db.test.ts` | Add one test after line 110, following the `end;` test pattern. | AC 1 (no DB I/O, real Postgres) | **Yes** |
| `db/migrations/README.md` | Add one bullet after line 5: "Versions (the 14-digit prefix) must be unique; the migrator refuses to run (exit 2) if two files share one." | Ticket scope | **Yes** (`db/migrations/**`) |

`server/migrate.js` is not changed: its `fail()` already maps `exitCode` and prints only the message.

## Data model / migration
None. No new migration, and no applied migration is edited (R2).

## API contract
None.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/migrator.test.ts › readMigrationFiles › rejects two files with the same version` (**regression; fails before the fix** because today the function resolves with both files) | Write `20260101000000_a.sql` and `20260101000000_b.sql` into a `mkdtemp` directory. Expect a rejection that is `instanceof MigrationError`, with `exitCode: 2` and a message containing `20260101000000_a.sql` and `20260101000000_b.sql` (earlier name first). The message must not contain the file contents (use a recognisable SQL marker). Remove the temp directory in `finally` or `afterEach`. |
| `server/migrator.test.ts › readMigrationFiles › same name prefix but different versions is fine` | `20260101000000_a.sql` and `20260101000100_a.sql` resolve with two entries. Guards against comparing names instead of versions. |
| `server/migrator.test.ts › planMigrations › duplicate local version -> MigrationError exit 2` | `planMigrations([ref("1"), {version: "1", name: "m", checksum: "y"}], [])` throws a `MigrationError` with `exitCode` 2 and a message naming `1_n.sql` and `1_m.sql`. |
| `server/migrator.test.ts › runMigrations › duplicate version fails before connecting` | Use a temp directory with a duplicate and `connectionString: "postgres://u:p@127.0.0.1:1/x"`. The run rejects with the duplicate message and exit 2, not with "cannot connect" and exit 1. This shows the check runs before any DB I/O, with no Postgres needed. |
| `server/migrator.test.ts › real db/migrations files › have unique versions` | AC 3: `new Set(files.map(v)).size === files.length`, and `readMigrationFiles(dir)` resolves. |
| `server/migrator.db.test.ts › duplicate version rejects and leaves the database untouched` | Use a `mkdtemp` directory (pushed to `tmpDirs`) with `20260101000000_a.sql` and `20260101000000_b.sql` (`create table t_dup_a/b`). `run(dir)` rejects with a `MigrationError` with `exitCode` 2. Then `to_regclass('schema_migrations')`, `to_regclass('t_dup_a')` and `to_regclass('t_dup_b')` are all null. |

## Approach
1. Write the regression test first and confirm it fails against the current `readMigrationFiles`. Record this in impl-log.
2. In `readMigrationFiles`, inside the sorted loop (:83), after `parseMigrationFilename` and the invalid-name check, look up `parsed.version` in a `seen` map.
   - If the version is present, throw with exit 2 and both file names. Because the input is sorted, the earlier name comes first and the error is deterministic.
   - Otherwise record it, then `readFile`.
   - The message carries file names only: no SQL and no path to the directory. This keeps the "never logs config" rule in the `migrator.js:2` header.
3. In `planMigrations`, add the size guard after line 47. Rebuild the names as `${version}_${name}.sql`, and leave `code` unset (it is reserved for DB error codes, `migrator.js:16`).
4. Leave the `files.find` and `if (!file) continue` code at :235-236 alone. With unique versions both are now consistent, and changing them is outside this plan (R7).
5. Add the remaining tests and the README bullet. Run the checks, including a `TEST_DATABASE_URL` run.

Rules: R2 (no migration touched), R7 (the diff stays in the four files), R8 (pure logic covered by unit tests). The change is small, about 60-90 lines including tests.

## Specialist input used
From `consult-database-optimizer.md`:
- Adopted:
  - Rec 1-2: check in `readMigrationFiles`, before `readFile`, exit 2, `code` unset, file names only.
  - Rec 3: the `planMigrations` guard. It is cheap and protects direct callers.
  - Rec 4: the unit tests, including the unique-versions assertion on the real directory.
  - Rec 5: the DB test with `to_regclass('schema_migrations')` null. This is stronger than "no rows".
  - Rec 7: the README line.
  - Risks: compare the parsed version, not the name; do not use exit 1.
- Finding "no `status` command": confirmed (see Scope summary). The ACs refer to the single `runMigrations` path.
- Rejected:
  - Rec 6 (CLI test): `migrate.js:34` hardcodes the directory, and making it injectable would mean changing the CLI's contract. Exit-code propagation is already covered generically (`migrate.cli.test.ts:37-44` shows a `MigrationError` with exit 2 becoming process exit 2). The new "fails before connecting" unit test covers the ordering.

## Assumptions
Defaults for Ming to confirm at the plan-approval gate:
- **A1: exit code 2** (configuration or file-layout error, like an invalid file name at `migrator.js:85`). It is not 1 (runtime). A duplicate is permanent, and nothing should retry it. If Ming wants 1, only the constant and the tests change.
- **A2: no `status` entry point exists.** The check sits in `readMigrationFiles`, the one file read used by `runMigrations`. That is the only path for the CLI, CI, `check-image.sh` and the deploy `migrate` service. If a future `status` command is added, it must call `readMigrationFiles` and will inherit the check.
- **A3: the `planMigrations` guard is included.** It is defensive and not strictly needed by the ACs, at about 6 lines plus 1 test. It also uses exit 2.
- **A4: no CLI-level test** (see the rejected Rec 6). Process exit 2 follows from the existing `fail()` mapping.
- **A5: error message format:** `duplicate migration version <v>: <file1> and <file2>`. If three or more files share a version, only the first pair is reported. That is enough to fix, and the next run reports any remaining pair.
- **A6: `release_log.py` is not changed.** It reads `db/migrations` for the release log and does not apply anything. If it should also reject duplicates, that is a follow-up.
- **Hotspot:** T-040, in the same batch, edits `server/migrator.db.test.ts` (the `beforeCredit` helper around :640-664 and the applied-migration count) and adds a bullet to `db/migrations/README.md`. Expect a trivial rebase. This plan adds a test near :110 and a bullet near :5, which are separate hunks. T-040's new file `20261214140000_tryon_renders_five_photos.sql` has a unique version.

## Blocking questions
None.

## Split proposal
None.
