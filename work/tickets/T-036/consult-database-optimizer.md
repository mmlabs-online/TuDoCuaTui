# Consult — database-optimizer — T-036

**Findings**
- There is no `status` command. `server/migrate.js:29-44` only calls `runMigrations`, and `grep status` in `server/migrat*` finds only a spawn result in `migrate.cli.test.ts:18`. The ticket's "both status and migrate" reduces to the one `runMigrations` path, unless another entry point exists. I found none.
- Duplicates are dropped silently in two places:
  - `planMigrations` (`server/migrator.js:47`) builds `localByVersion = new Map(...)`. The later file wins, and the earlier file's checksum is never compared.
  - The apply loop (`migrator.js:235`) uses `files.find(...)`, which returns the first file. The map and the loop can therefore disagree about which file is "the" migration.
- `readMigrationFiles` (`migrator.js:75-90`) is the only place that knows the filenames. `planMigrations` receives `MigrationRef` objects with `version`, `name` and `checksum`. The `name` field is enough to build `<version>_<name>.sql` for the error message.
- In `runMigrations`, `readMigrationFiles` runs at `migrator.js:180`. That is before `pg.Client` is created (185) and before connect (192), so a check added at the file-read stage runs before any DB I/O.
- Existing errors:
  - Configuration or file-layout problems use exit 2: `migrations directory not found` (81) and `invalid migration file name` (85).
  - Runtime and drift problems use exit 1, the default (56, 60, 68).
  - `migrate.js:12` prints `migrate failed: <message>`, with `[code]` appended only if a code is set.
- The current repo passes: `20261213170000_ai_config_suggest_price` and `20261213180000_ai_config_audit` are distinct (README:35-36). The README line to add goes near the file-name rules, at the top of the README.

**Recommendations**
1. Put the check in `readMigrationFiles`, in the loop at lines 83-88. Keep a `Map<version, filename>`. When `parseMigrationFilename` yields a version already seen, throw `new MigrationError(\`duplicate migration version ${version}: ${first} and ${f}\`, 2)`. Use exit 2 because it is a layout error, like an invalid file name, and it happens before any connection. Leave `code` unset, since it is documented as a database error code. The message carries file names only, never SQL.
2. Because files are sorted, the pair is deterministic, with the earlier name first. Do the check before reading file contents, so no I/O is wasted.
3. Add a guard in `planMigrations` as well: a `local` input with a duplicate version throws `MigrationError` (exit 1 or 2). This protects the pure function from direct callers. It is cheap: `if (localByVersion.size !== local.length)`. The unit test should target it with the `ref()` helper. This is optional, but it closes the Map-vs-`find` divergence.
4. Unit tests:
   - In `migrator.test.ts`, add a `readMigrationFiles` test using `mkdtemp` and `writeFile` of `X_a.sql` and `X_b.sql`. Expect a rejection with `MigrationError`, `exitCode` 2, and a message matching both file names.
   - Add a `planMigrations` duplicate test.
   - Keep the existing "real db/migrations files" test. Optionally add an assertion there that real versions are unique. That would also satisfy the "repo passes" criterion.
5. DB test in `migrator.db.test.ts`, following the pattern at lines 101-110: `mkdtemp`, push the directory to `tmpDirs`, write two same-version files. Run it with `run(dir)` and expect it to reject with `MigrationError` and exit code 2. Then assert there was no DB I/O. `schema_migrations` is created inside `runMigrations` after connect (214), so assert `to_regclass('schema_migrations')` is null on the fresh test DB. That is stronger than "no rows".
6. Optional CLI test in `migrate.cli.test.ts`: exit code 2 and the stderr text. This needs the migrations directory to be injectable, and `migrate.js:34` hardcodes it. Skip this unless it is cheap.
7. In the README, add one line: "Versions (the 14-digit prefix) must be unique; the migrator refuses to run if two files share one."

**Risks**
- Do not make the error exit 1. CI and Docker may treat 1 as retryable, and a duplicate is a permanent error.
- A Map-based check in `planMigrations` alone would miss the `files.find` divergence, and it cannot name the files unless the names are rebuilt from `name`.
- Comparing the whole filename rather than the parsed version would miss `X_a.sql` against `X_b.sql`. Compare the parsed `version`.

**Open questions**
- Is there really no `status` entry point (a script in `package.json` or a CI step)? I found none in `server/`.
- Should the exit code be 2 (my recommendation) or 1?
