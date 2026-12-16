# Security review — T-036 attempt 1

Agent: security-ai-generated-code-auditor (read-only).

**Verdict: PASS.** No 🔴 and no 🟡 findings.

## Checks
- **No database work before the check.** The duplicate check runs before the client is created and before it connects.
  - Code: `server/migrator.js:202-214`.
  - Tests: `server/migrator.test.ts:181-191` and `server/migrator.db.test.ts:112-128`.
- **Error messages hold only file names.** Every name has already matched `FILENAME_RE`. There is no SQL, path or connection string.
  - Code: `migrator.js:31-32`.
  - Test: `migrator.test.ts:152`.
- **R2:** the only change under `db/migrations/` is one README bullet. No `.sql` file was touched.
- **No new silent skip.** Both places that used to drop a duplicate now throw.
- **Test hygiene.** Temp directories are cleaned up. The database tests use a throwaway DB, behind `skipIf`.

## Notes (not blocking)
- **N1 (`migrator.js:102-109`).** Files that sort before the duplicate are still read into memory before the error is thrown. They are never logged or sent anywhere.
- **N2 (`migrator.js:59-60`).** The `planMigrations` guard checks `if (prev)`, so it misses a duplicate when the name is empty (`""`).
  - Only a direct caller can hit this, because the file path requires a name.
  - Fix: use `has()`.

## Follow-ups (out of scope)
- The migrator silently ignores non-`.sql` entries such as `x.SQL` and `x.sql.txt`. It could reject them instead.
- `.github/scripts/release_log.py` does not reject duplicate versions (A6).
