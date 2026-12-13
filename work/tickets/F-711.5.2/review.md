## Attempt 1 — 2026-12-13
Verdict: PASS

Reviewed: `git diff 0eaf883 ed65f40` (commit ed65f40 on `ticket/F-711.5.2`). Plan approved with defaults A1–A12 (M-67); A12 is recorded as D59(2)(d) in `work/decisions.md:68`.

### Checks (run by reviewer)
Run at HEAD ed65f40 with `OPENAI_API_KEY` unset. No real OpenAI or Google calls were made: DB tests use `startFakeDrive`, and the CLI tests exit 2 before any client is built. `.env*` files were not read. For DB tests, `TEST_DATABASE_URL` pointed at a throwaway PG16 cluster `rv71152` (port 55446, `/var/lib/postgresql/16/rv71152`, TCP auth `scram-sha-256`, random password). The cluster was stopped and dropped afterwards (`pg_lsclusters` shows only `main`).
- `pnpm typecheck`: exit 0.
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm build`: exit 0, "built in 560ms".
- `pnpm test`: run 5 times on the branch. Runs 3 and 5 exited 0 with `Tests 2849 passed (2849)`, 197 files and no skips. Runs 1, 2 and 4 each had 1–2 failures, all in `server/ai/renderRoute.db.test.ts` ("two concurrent redraws…", "redraw replay…", "explicit redraw…"). Those failures were `ai_busy` or a 2 s `until()` timeout. This diff does not touch that file or anything it uses (`git diff --stat origin/main ed65f40 -- server/ai/` is empty). The flake already exists on `origin/main`: on an exported snapshot of `origin/main`, the same DB run 5 times failed in run 4 ("redraw replay…", `ai_busy`) and passed 2819/2819 in the other runs. So it is not caused by this change and is listed under Follow-ups.
- DB tests ran and were not skipped: `vitest run server/render-sweep.db.test.ts server/rls.db.test.ts server/migrator.db.test.ts server/render-sweep.cli.test.ts --reporter=verbose` exited 0 with `Tests 101 passed (101)`. That includes all 20 `render sweep against real Postgres and a fake Drive` tests and all 4 `maintenance (render sweep)` tests, each shown with a check mark.
- My results match impl-log.md, apart from the flake above. The implementer used port 55445; I used 55446.

### Specific confirmations requested
- **`server/photo-sweep.js` is byte-identical to origin/main:** `git diff --quiet origin/main ed65f40 -- server/photo-sweep.js` exits 0.
- **The migration is SELECT-only, has no `item_photos` reference and has a rollback comment:** in `db/migrations/20261213120000_render_sweep_read.sql`, lines 9-10 are one `create policy render_sweep_read on tryon_renders for select using (current_setting('tudo.maintenance', true) = 'render-sweep')`. `item_photos` appears only in the header comment (line 4), which explains why it is never referenced. Lines 7-8 hold the manual rollback comment. There is no other statement.
- **No file that has a row is ever deleted, whether matched by `drive_file_id` or by `renderId`:**
  - Classification (`server/render-sweep.js:159-176`) keeps any file whose id is a row's `drive_file_id` (`referenced`). It also keeps any file whose UUID `renderId` equals a row id (`pending`/`duplicate`), whatever the row's state.
  - Candidates must have a UUID `renderId` and `userId` matching the subfolder owner (`:170`).
  - Right before each delete, a fresh `withMaintenance("render-sweep")` query (`:200-209`) re-checks `drive_file_id = $1 or id = $2` with bound parameters.
  - Tests: "keeps a file referenced by a ready row (two users)", "keeps the file of a pending row…", "…drive_file_id differs keeps the file (duplicate)". "a row inserted after the listing is not deleted (re-check)" inserts a ready row (match by file id) and a pending row (match by row id only) after the rows read. Both files are kept and 0 DELETE requests are sent.
- **The grace limits are enforced:**
  - `intFlag(..., 30, 43200, 60)` (`:297-307`) means a value outside the range is a usage error (exit 2).
  - `render-sweep.cli.test.ts:40-60` rejects 29, 15, `abc` and 60000, plus `--max-delete 0`, an unknown flag and a positional. It accepts 30.
  - The young check is `t - createdTime < graceMs` (`:174`). A future `createdTime` counts as young, and a missing or unparseable one is `no_time` (`drive.js:570-579`). Covered by "keeps a young orphan" (59 kept at 60; 29 kept / 31 deleted at 30) and "keeps a file with no createdTime".
  - Limit: bounds are checked only in `main`, not inside the exported `runRenderSweep` (security note 1). This is the same shape as photo-sweep; see Follow-ups.
- **The refuse guard and `--max-delete` work:**
  - Refuse guard (`:181-187`): if there are candidates and none of `referenced + pending + duplicate` matches, `--apply` exits 1 and deletes nothing; dry-run prints the same warning. Tests: "apply refuses when tryon_renders is empty…" and "a run without maintenance context sees no rows and refuses" (0 DELETEs, exit 1).
  - `--max-delete` (`:188-192`) is checked before any delete. Test "more candidates than --max-delete" gets exit 1, the exact message and 0 DELETEs; dry-run with the same limit exits 0.
- **Logs carry only UUIDs:**
  - Each output line is one of `keep|would delete|delete <label>`, where `label` is a UUID `renderId` or `-` (`:158`). The other lines are `stale pending|stale render|missing file for render <row id>`, `<step>: FAIL <code>` (a DriveError code or SQLSTATE), and the counts summary.
  - User ids, Drive ids and page tokens are never interpolated.
  - Test "output never contains tokens, secrets, Google text, Drive file ids, user ids or page tokens" covers paginated listing, failed deletes and failed listing. `main` prints only the fixed `sweep failed` (test "main: an unexpected error…").

### Acceptance criteria
- [x] AC1: an orphan `tudo-render` file older than grace is deleted with `--apply`. Referenced, young and `tudo`-tagged files are kept, and so are pending, root-level and owner-mismatched files. Evidence: `render-sweep.db.test.ts` "apply deletes an orphan render file older than grace", "keeps a file referenced by a ready row (two users)", "keeps a young orphan", "keeps tudo-tagged photo files even when the listing ignores the tag", "keeps the file of a pending row…", "root-level and owner-mismatched render files are kept and counted", "a row inserted after the listing is not deleted (re-check)". All passed.
- [x] AC2: the refuse guard and `--max-delete` stop a mass delete. Evidence: "apply refuses when tryon_renders is empty and old render files exist", "a run without maintenance context sees no rows and refuses", "more candidates than --max-delete: nothing deleted, exit 1". All passed.
- [x] AC3: dry-run deletes nothing. Evidence: "dry-run (default) deletes nothing and prints would-delete" gets 0 DELETE requests and `mode dry-run`. Passed.
- [x] AC4: stale and missing rows are reported, never deleted. Evidence: "stale and missing ready rows are reported and the rows stay". It covers missing, a gone photo, a photo belonging to another user (pair check), and a young row that is not reported; the row ids are unchanged and the run exits 0. Passed.
- [x] AC5 (A1 wording): an INSERT under `tudo.maintenance = 'render-sweep'` fails with 42501, and UPDATE/DELETE affect 0 rows. Any write through `withMaintenance` fails with 25006. Other maintenance values read 0 rows. Evidence: `rls.db.test.ts` "maintenance (render sweep)", 4 tests, all passed. The `pg_policies` snapshot pins the exact qual (`rls.db.test.ts:556-563`).
- Ming verification after merge (not reviewer items; the PR should carry them):
  - Apply migration `20261213120000` through the `migrate` one-shot.
  - Run the production dry-run of `node server/render-sweep.js`; expect `candidates 0` and exit 0.
  - That dry-run is D59(2)(d), a precondition before the OpenAI shared key is set.
  - Schedule the sweep in the deployment repo (follow-up).

### Issues
None.

### Scope
Every changed code and doc file is in the plan's file list (plan "Files to create / modify"):
- migration and migrations README
- `db.js`, `drive.js`, `render-sweep.js`, `test/fake-drive.ts`
- the two new test files
- `drive.test.ts`, `db.test.ts`, `rls.db.test.ts`, `scoping.test.ts`, `migrator.db.test.ts`
- `server/README.md`

The `work/` changes are the state updates to REVIEW. No unplanned High path was touched; `db/migrations/**` and `server/**` were named in the plan and approved (M-67).

### Rules (CLAUDE.md)
No violations found.
- R1/R3/R6/R9: no client code, no `VITE_*` and no secrets.
- R2 (as applied to `db/migrations/`): new file only, RLS policy in the migration, and no applied migration edited.
- R4: only `tudo-render` files inside the configured root and subfolders are deleted. Folders and photos never are.
- R5: no stored derived values.
- R7: stays inside the plan.
- R8: all new logic is unit or DB tested, and checks are green, apart from the pre-existing flake on main noted above.

### Blockers from review agents
None. `security-review.md` attempt 1 has no blockers or should-fix items. Its notes are carried into Follow-ups.

### Nits (do not block)
- `render-sweep.cli.test.ts:41-49` does not test `--max-delete 10001` (same `intFlag` path; security note 3).

### Follow-ups (out of scope)
- `server/ai/renderRoute.db.test.ts` concurrency tests are flaky under full-suite load, on `origin/main` too: `ai_busy` or the 2 s `until()` timeout in "two concurrent redraws…", "redraw replay…" and "explicit redraw…". Worth its own `BUG-`/`T-` ticket.
- Bounds check (`graceMinutes >= 30`, `maxDelete >= 1`) inside `runRenderSweep` itself, possibly with the `sweepKit.js` extraction (A9; security note 1).
- Add `"ai-spend"` to the "any other tudo.maintenance value" RLS loop (security note 2).
- From the plan: schedule the sweep (deployment repo); `TABLE_RE` extension (A8); refuse-guard override (A2).
