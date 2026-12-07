
## Attempt 1

Gate (AC1): Ming's D52 confirmation ("Xác nhận, làm tiếp", 2026-12-07) is in ticket.md Notes before this work started.

### Files touched
- `db/migrations/20261207120000_ai_settings_purge_byok.sql` (new): nulls the 3 key columns, no-force wrap, guard before FORCE is restored. Required: AC2.
- `db/migrations/README.md`: one bullet for the new migration. Required: plan.
- `server/ai/validate.js`: `parseSettingsBody` accepts exactly `{provider, model}`. Required: AC2.
- `server/ai/routes.js`: key branch of PUT removed, imports trimmed, header comment rewritten. Required: AC2.
- `server/ai/store.js`: `save` upserts provider/model only; `getSecret` removed; typedef updated. Required: AC2.
- `server/ai/crypto.js`: BYOK `sealKey`/`openKey`/`openStoredKey`/`aad`/`VERSION` removed (dead code, Q5). Required: plan.
- `server/README.md`: `/api/ai-settings` paragraph updated.
- Tests: `server/ai/crypto.test.ts`, `cutover.test.ts`, `routes.test.ts`, `validate.test.ts`, `store.db.test.ts`, `server/isolation.db.test.ts` (as in plan), new `server/ai/byokPurge.db.test.ts` (4 tests: purge as NOSUPERUSER owner with FORCE, shared tables identical, idempotent re-run, guard fails without no-force wrap).

### Out-of-plan files
- `server/migrator.db.test.ts`: the hard-coded migration count 14 -> 15, and `beforeCredit()` now removes the new file (it copies realDir minus the ledger-era files; the purge file would otherwise run before `credit_settings` exists and the RLS guard fails). The "later file leaves credit_ops unforced" case copies it back. Required because the new migration changes what that test fixture sees.

### Checks
- Local Postgres 16 cluster (throwaway, under the scratchpad, port 55432), `TEST_DATABASE_URL` and `DATABASE_URL` set. `pnpm test` with DB: Test Files 184 passed (184), Tests 2615 passed (2615), 0 skipped. The DB tests ran, including byokPurge.db.test.ts, store.db.test.ts and isolation.db.test.ts. Cluster stopped afterwards.
- `pnpm test` without DB URL: Test Files 166 passed | 18 skipped; Tests 2302 passed | 313 skipped.
- `pnpm format` run; `pnpm format:check` clean; `pnpm typecheck` clean (tsc + tsc -p tsconfig.server.json); `pnpm build` ok.
- Grep for `getSecret|sealKey|openKey|openStoredKey` outside tests returns nothing.

### Follow-ups
As plan: DROP COLUMN contract migration; retire `DELETE /api/ai-settings/key` and client row; drop `key_required` codes; leftover fake `getSecret` in tagPhoto/suggestOutfits tests. Ming: merge only after the F-706.4 + F-706.7 release is live; add the ming-todo item for dumps older than 30 days (Q6).

### Scope self-check
Only plan files plus the one out-of-plan test file above. No `src/**` change.
