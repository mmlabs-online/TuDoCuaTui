
## Attempt 1

### Files touched
| File | Required because |
|---|---|
| `db/migrations/20261213170000_ai_config_audit.sql` (new) | `admin_audit_insert` must accept `ai-config-admin` (plan, migration) |
| `server/db.js` | `ai-config-admin` in `ADMIN_AUDIT_WRITERS`; new `withAiConfigAdmin` |
| `server/ai/aiConfigRules.js` | `aiConfigAuditValue`, `sameAiConfig`, `toAiConfigView` |
| `server/ai/aiConfig.js` | `readRow` factored out; `readFresh`, `update`; `invalidate` is now a local function shared by `update` |
| `server/ai/adminAudit.js` | `AI_CONFIG_UPDATED` action and `PUT /api/admin/ai-config` route entry |
| `server/ai/adminValidate.js` | `parseAiConfigBody` |
| `server/ai/adminAiConfigRoutes.js` (new) | GET/PUT handler |
| `server/api.js` | route match (one line) and dispatch |
| `server/README.md`, `db/migrations/README.md` | route and migration docs |
| `server/rls.db.test.ts` | policy snapshot gains `'ai-config-admin'` |
| `server/migrator.db.test.ts` | new migration in the beforeCredit list; applied-migration count 22 to 23 (line 255, not in the plan but required by the new migration file) |
| `server/db.test.ts`, `server/ai/aiConfigRules.test.ts`, `server/ai/aiConfig.test.ts`, `server/ai/adminValidate.test.ts` | unit tests |
| `server/ai/adminAiConfigRoutes.test.ts` (new), `server/ai/adminAiConfig.db.test.ts` (new) | route and real-Postgres tests |

### Tests added
All tests in the plan's table. The DB test reads the credits price via `credits.costs` of `GET /api/ai/credits`. `admin_audit` is append-only, so the DB test uses an id floor instead of truncating.

### Checks
- `pnpm typecheck`: exit 0
- `pnpm format:check`: "All matched files use the correct format."
- `pnpm test` (full, with TEST_DATABASE_URL): Test Files 214 passed (214); Tests 3144 passed (3144)
- `pnpm build`: exit 0
- No flakes (BUG-018, TryOnPanel "slow note") hit in the final run.

### Out-of-plan files
None beyond the migrator count line above (a file already in the plan).

### Follow-ups
- A hard-coded migration count in `migrator.db.test.ts:255` breaks on every new migration; consider deriving it from the directory.

### Scope self-check
No app.js, me.js or client changes. API contract unchanged. A no-op PUT writes no audit row (A1).

## Attempt 2 (REWORK) — 2026-12-13
Fixes review Attempt 1, Issue 1 (blocker): dead `invalidate` spy.

### Files touched
- `server/ai/aiConfig.test.ts` — required because the review found the spy unasserted. Removed it; added a `cachedReads(sqls)` helper that counts the plain config select (not the `for update` one). Cache invalidation is now checked through behaviour:
  - forbidden_raise: a following `get()` adds no select (cache kept).
  - successful lower: a following `get()` adds exactly one select, after the update's `commit`; a second `get()` is cached.
  - failing audit insert: rejects with rollback, no commit, and a following `get()` adds no select (cache kept).
  - equal values: no UPDATE or audit insert. The code still invalidates on a no-op `ok`; the plan does not require otherwise, so the test does not assert the cache there.
  Test names updated to match.

### Check results
- typecheck exit 0; format:check exit 0; build exit 0
- pnpm test (with TEST_DATABASE_URL): exit 0, "Test Files 214 passed (214)", "Tests 3144 passed (3144)"

### Out-of-plan files
None.

### Follow-ups
None.

### Scope self-check
Only the listed issue was fixed; no product code changed.

## Attempt 3 (merge main, migration renamed)

- Merged `origin/main` (`--no-ff`). Main added `20261213170000_ai_config_suggest_price.sql` (F-712.2), the same version as this branch's migration, which the migrator keys by version.
- Renamed (`git mv`) `db/migrations/20261213170000_ai_config_audit.sql` to `db/migrations/20261213180000_ai_config_audit.sql`. The content is unchanged and still only alters the `admin_audit_insert` policy, which the suggest-price data migration does not touch. `plan.md` is left as is (it names the old version).
- Conflicts resolved: `db/migrations/README.md` (both entries, audit one renamed), `server/migrator.db.test.ts` (both constants and copies, audit renamed; applied-migration count 23 to 24), `work/backlog.md` (main's rows, F-1201.4 kept at BACKLOG).
- Checks (with TEST_DATABASE_URL set, OPENAI_API_KEY unset): typecheck exit 0; format:check exit 0; `pnpm test` 216 files, 3195 tests passed; build exit 0.
