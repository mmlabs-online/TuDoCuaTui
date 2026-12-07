## Attempt 1 — 2026-12-07
Verdict: PASS

### Checks (run by reviewer)
- `pnpm typecheck` (tsc + tsc -p tsconfig.server.json): exit 0.
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm test` with `TEST_DATABASE_URL`/`DATABASE_URL` pointing at a throwaway Postgres 16.15 cluster (scratchpad, port 55433, stopped and deleted afterwards): exit 0, "Test Files 184 passed (184), Tests 2615 passed (2615)", 0 skipped. So `byokPurge.db.test.ts`, `store.db.test.ts`, `isolation.db.test.ts` and `migrator.db.test.ts` ran. This matches impl-log.
- `pnpm build`: exit 0.
- Grep for `getSecret|sealKey|openKey|openStoredKey` in non-test `server/` and `src/` files: no hits.

### Acceptance criteria
- [x] AC1: Ming's D52 confirmation is in ticket.md Notes ("Xác nhận, làm tiếp", 2026-12-07). It was committed in 961fd8d (12:52), before the implement commit 2142d06 (13:02).
- [x] AC2: no BYOK ciphertext remains. Evidence: `byokPurge.db.test.ts` › "purges key columns of every user, as the NOSUPERUSER owner with FORCE RLS". It runs with `ownerSub: OWNER_A`, seeds B's key outside A's policy, and checks that all three columns are null, the count is 0 and FORCE is restored. The tests that stop new ciphertext also pass: `routes.test.ts` › "PUT with apiKey -> 400 bad_request, store.save not called", `store.db.test.ts` › "save never writes key columns, even when handed a sealed value", and `cutover.test.ts` (no seal/open/getSecret; `key_ciphertext` appears only in `clearKey`).
- [x] AC3: shared key, credit and spend data are unchanged. Evidence: `byokPurge.db.test.ts` › "ai_app_keys, credit_settings, credit_grants, credit_ops and ai_spend_ops are identical before and after". It takes a non-empty `to_jsonb` snapshot of each table and compares them with `toEqual`. The migration itself contains only `ai_settings` statements, so no other table is touched.
- [x] AC4: all checks are green (see above).

Migration review (`db/migrations/20261207120000_ai_settings_purge_byok.sql`):
- FORCE RLS: the file runs `no force` before the update and `force` at the end. The runner's `assertRlsForced` (`server/migrator.js:137-156`) still passes.
- Guard: it runs before FORCE is restored. It first checks that `relforcerowsecurity` is false, then that no key value is left, and its messages are constant. The test "the guard fails the file when the no-force wrap is missing" shows that it rejects with `/byok purge/`, that both ciphertexts survive (rollback), and that the version is not recorded.
- Idempotent: the `where` clause limits the update to rows that still hold key values, and "re-running the purge body is a no-op" passes.
- All three columns are nulled together, so `ai_settings_key_pair_chk` holds. The file has no `begin`/`commit`, and the header documents the manual rollback (dump only).

Scope: every changed file is in the plan except `server/migrator.db.test.ts`. impl-log justifies that one under "Out-of-plan files", and I checked the reason against the code. `assertRlsForced` guards the credit tables for every version at or after their introduction, so the `beforeCredit()` fixture (which drops the ledger-era files) has to drop the purge file too. The schema_migrations count changes 14 -> 15. The change is test-only and minimal.

### Issues
None.

### Rules (CLAUDE.md)
No violations found. R2 (as adapted to `db/migrations/`): new file, RLS stays forced, no applied file edited. R3/R4: secrets are removed, and nothing logs key data. R7: scope is within the plan plus one justified test fixture. R8: there are tests for the parser, store, route and migration. No `src/**` change, so R1/R6/R9 do not apply.

### Blockers from review agents
None noted by the reviewer. `security-review.md` (attempt 1, added by the orchestrator): no 🔴 and no should-fix findings, 4 low-severity notes only — the PASS stands.

### Nits (do not block)
- `byokPurge.db.test.ts` › "re-running the purge body is a no-op" runs the body through the superuser admin pool, not as the NOSUPERUSER owner. This is harmless because the body has no data-dependent branch.
- `byokPurge.db.test.ts` guard test: the `schema_migrations` check only runs `if (recorded.rowCount)`. In this setup the table always exists, so the condition could be an assertion.
- `server/README.md:156`: the error-code list still names `invalid_key_format` and `key_required`, and mentions "20 tests/hour" for the removed test route. Admin keys still use `invalid_key_format`.

### Follow-ups (out of scope)
- From the plan: DROP COLUMN contract migration; retire `DELETE /api/ai-settings/key` and the client "Xoá key cũ" row; drop `key_required`; remove the leftover fake `getSecret` in the tagPhoto/suggestOutfits tests.
- `src/shared/ai/validate.ts:30-56` (`parseRequest`, `action: "save"`) still accepts `apiKey`. It is legacy shared validation used only by `server/ai/parity.test.ts`, and no client path uses it. Retire it with the BYOK cleanup.
- Ming: merge only after the F-706.4 + F-706.7 release is live (Q3). Check that the pipeline `backup` step succeeds before `migrate`. Add the ming-todo item for dumps older than 30 days (Q6).
