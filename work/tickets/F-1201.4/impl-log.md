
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
