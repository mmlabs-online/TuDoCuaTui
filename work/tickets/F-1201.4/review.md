## Attempt 1 — 2026-12-13
Verdict: REWORK

### Checks (run by reviewer)
- `pnpm typecheck` — exit 0
- `pnpm format:check` — exit 0
- `pnpm test` (with TEST_DATABASE_URL) — exit 0; "Test Files 214 passed (214)", "Tests 3144 passed (3144)". Re-ran `server/ai/adminAiConfig.db.test.ts` and `server/ai/adminAudit.db.test.ts` verbose: 16/16 passed, none skipped. No known flakes hit.
- `pnpm build` — exit 0

### Acceptance criteria
- [x] Non-admins get 403; non-owner admin raising the cap gets 403, lowering allowed — evidence: `adminAiConfigRoutes.test.ts` "403 forbidden for a non-admin…", "cap raise or lower…"; `adminAiConfig.db.test.ts` "non-owner admin raise is 403 with row and audit unchanged; lower is 200…; member is 403". Raise check is against the row read `for update` inside `withAiConfigAdmin` (`server/ai/aiConfig.js` update, `readRow(c, " for update")`, strict `>`).
- [x] Invalid bodies get 400 `invalid_input` with field and reason — evidence: `adminValidate.test.ts` parseAiConfigBody cases (3 tests); route test "400 invalid_input with field and reason per case; update never called".
- [ ] A successful PUT invalidates the config cache and writes one audit row only when a value changed — audit part met (DB tests "owner PUT change…" exactly one row with old/new; "no-op PUT: 200, no audit row, updated_at unchanged"; "audit insert failing … 503, row unchanged"; concurrent test). Positive invalidation is shown by the DB test (credits price changes at once). The plan's unit cases for "no invalidate on forbidden_raise", "cache not invalidated when the audit insert fails" and "invalidate after commit" have no working assertion, see Issue 1.
- [x] Prices 0–100 and cap 0..$20 ceiling enforced — evidence: `adminValidate.test.ts` boundary cases; DB test "owner sets prices 0 and 100 and cap 0 and 20000000 … 101 and 20000001 are 400 with the row unchanged".

Also verified:
- Audit row in the same transaction: `recordAudit(c, …)` on the wrapper's client as the last statement; fail_audit DB test shows rollback.
- Cache invalidated after commit: `invalidate()` runs after `await withAiConfigAdmin(...)` resolves and only when `status === "ok"` (code is correct; only the test is missing).
- Migration `db/migrations/20261213170000_ai_config_audit.sql` is a new file holding only `alter policy admin_audit_insert`, with a manual rollback comment. No applied migration was edited. `ADMIN_AUDIT_WRITERS`, the rls snapshot and the README change with it; `adminAudit.db.test.ts` drift test passes.
- Append-only audit: no update/delete policy added; the guard triggers are untouched; the append-only DB tests pass.
- Batch answer A1 (no-op: no audit row, updated_at kept) is implemented and tested.

### Issues
#### Issue 1 — 🔴 blocker — tests (plan cases missing, dead assertion)
- **Where**: `server/ai/aiConfig.test.ts:179-200` (test "update: non-owner raise is forbidden_raise … no invalidate; … then invalidates after commit") and the next test ("… a failing audit insert rejects …").
- **Expected**: The plan's Tests table promises unit coverage of: (a) forbidden_raise leaves the cache alone, (b) a successful update invalidates the cache after commit, (c) a failing audit insert rejects and does not invalidate the cache.
- **Actual**: `const inv = vi.spyOn(cfg, "invalidate")` (line 182) is never asserted. It also cannot see anything, because `update()` calls the closure-local `invalidate`, not `cfg.invalidate`. Cases (a), (b) ordering and (c) are not checked. The test names claim coverage they do not have.
- **Fix instruction**: Remove the dead spy and check invalidation through behaviour. In each case call `await cfg.get()` first to fill the cache and note the number of `select price_photo_fill` statements in `sqls`. Then:
  - After `forbidden_raise`, call `cfg.get()` again and assert no new select (cache kept).
  - After the failing-audit `update` rejects, call `cfg.get()` and assert no new select (cache kept).
  - After a successful `update`, call `cfg.get()` and assert one new select, and that it appears in `sqls` after the update transaction's `commit`.
  The fake pool may need to serve the read-only `withAiConfig` select too. Keep the test names accurate.

### Rules (CLAUDE.md)
No violations found. R7: all changed product and test files are in the plan. The `migrator.db.test.ts:255` count 22→23 is in a planned file and justified in impl-log. R8: unit tests exist for the parser, the helpers and `update` (gap in Issue 1). R3/E12 privacy: logs carry fixed fields only; audit values are flat numbers and booleans.

### Blockers from review agents
None.

### Nits (do not block)
- The branch is based on `9750ee2 chore: batch — 2026-12-13-1 DONE` (branch `claude/batch-close-…`), which is not on `origin/main`. So `git diff origin/main...HEAD` also shows `work/backlog.md`, `work/batches/2026-12-13-1.md`, `work/runs/vm.jsonl` and `work/tickets/F-1201.1/ticket.md`. The orchestrator should land that close-out on main first, or rebase, so the PR shows only F-1201.4.
- `server/ai/aiConfig.js` update: the `sameAiConfig(old, { ...next, updatedAt: old.updatedAt })` call passes the request shape as an `AiConfig`. It works, but a short comment would help.

### Follow-ups (out of scope)
- Derive the applied-migration count in `server/migrator.db.test.ts:255` from the directory, so a new migration does not break it (impl-log follow-up).

## Attempt 2 — 2026-12-13
Verdict: PASS

### Checks (run by reviewer)
- `pnpm typecheck` — exit 0
- `pnpm format:check` — exit 0
- `pnpm build` — exit 0
- `pnpm test` (with TEST_DATABASE_URL, OPENAI_API_KEY unset) — exit 1 on the full run: "Test Files 1 failed | 213 passed (214)", "Tests 1 failed | 3143 passed (3144)". The one failure is `server/ai/renderRoute.db.test.ts > two concurrent redraws of the same render -> 1 fetch` (known flake BUG-018, file not touched by this ticket). Re-ran `renderRoute.db.test.ts`, `aiConfig.test.ts` and `adminAiConfig.db.test.ts`: exit 0, "Test Files 3 passed (3)", "Tests 46 passed (46)", none skipped.

### Attempt 1 Issue 1 (blocker): fixed
- The dead `vi.spyOn(cfg, "invalidate")` is gone. `server/ai/aiConfig.test.ts` now checks invalidation through behaviour with `cachedReads(sqls)`, which counts the plain config select and leaves out the `for update` one:
  - forbidden_raise: `get()` first (1 read), then `get()` again after the update: still 1, so the cache is kept.
  - successful non-owner lower: the update tail ends in `commit`. The next `get()` adds exactly one select, and it appears after the update returned (after `commit`). A second `get()` stays cached.
  - failing audit insert: rejects, `rollback` is present, no `commit`, and the next `get()` adds no select, so the cache is kept.
- These assertions would fail if `invalidate()` were missing on `ok`, or if it ran on forbidden_raise or on a failed transaction, because `update()` calls the closure `invalidate` and the read counts would change. Test names now say what the tests check.
- impl-log Attempt 2 matches my run, apart from the flake.

### Acceptance criteria
- [x] All four criteria from Attempt 1 are met. The cache-invalidation part of criterion 3 now has unit evidence (above), alongside the DB test.

### Scope
- Changes since Attempt 1 (`f30f761..HEAD`): `server/ai/aiConfig.test.ts`, `impl-log.md` and `ticket.md` only. No product code changed, so nothing regressed.

### Rules (CLAUDE.md)
No violations found.

### Blockers from review agents
None.

### Nits (do not block)
- The branch still includes the shared batch-close commit `9750ee2`, which is known orchestrator bookkeeping.
- Attempt 1 nit on the `sameAiConfig` comment is still open (optional).

### Ming verification after merge
- The migration `20261213170000_ai_config_audit.sql` runs on the home server at the next deploy.
- After that, as owner: `GET /api/admin/ai-config` works in the admin screen (once F-1201.2 lands), and one test PUT shows up in the audit list.

### Follow-ups (out of scope)
- Derive the applied-migration count in `server/migrator.db.test.ts` from the directory (carried from Attempt 1).
