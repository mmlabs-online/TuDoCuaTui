Status: READY

> Gate `plan-approval` (High: `db/migrations/**`, `server/**`). READY means the plan is complete; implementation still
> waits for Ming's approval of this plan and of assumptions A1–A12 below.

# Plan — F-711.5.2: Render orphan sweep

## Scope summary
- `docs/feature-list.md:354` (F-711.1): "Drive storage under its own tag (for example `app=tudo-render`), outside
  `item_photos` quotas." `docs/feature-list.md:340`: "the rule that `server/photo-sweep.js` must not delete AI-generated files."
- `docs/feature-list.md:353` (F-711 preconditions): "F-711 tickets may be built and merged before then, but the OpenAI
  shared key stays unset, so no render route can call the provider."
- `work/decisions.md` D59(4): "Renders live in the user's own Drive folder under the tag `app=tudo-render`, outside
  `item_photos` quotas, untouched by the photo sweep, … and deleted when an item or photo in their key is removed."
- Split approved by Ming 2026-12-12 (M-64), `work/tickets/F-711.5/plan.md:284-309` (slice 3), quoted in full in
  `ticket.md` → Scope. Relevant points from that plan:
  - A3 (`F-711.5/plan.md:205-208`): "Stale rows are report-only in the render sweep … Deletion, if Ming ever wants it,
    goes through `withUser(row.user_id, …)` plus the A1/R2 helper, never a maintenance DELETE policy."
  - A4 (`:209-214`): "`photo-sweep.js` stays untouched, so the AC4 exclusion test means something … Proposed: F-711.5.2
    lands before Ming sets the OpenAI shared key (Ming decides whether to add that to the D59(2) checklist)."
  - Slice 3 (`:299-300`): "reads `item_photos` through the `"photo-sweep"` task, the `photo-relocate.js` precedent".
- Out of scope (ticket): deleting stale rows; per-user render cap / LRU.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | An orphan `tudo-render` file older than grace is deleted with `--apply`; referenced, young and `tudo`-tagged files are kept (DB test). Per A3/A4, files of a pending row, root-level files and owner-mismatched files are also kept. | `server/render-sweep.db.test.ts` › "apply deletes an orphan render file older than grace", "keeps a file referenced by a ready row", "keeps a young orphan", "keeps tudo-tagged photo files even when the listing ignores the tag", "keeps the file of a pending row and reports an expired lease as stale pending", "root-level and owner-mismatched render files are kept and counted", "a row inserted after the listing is not deleted (re-check)" |
| 2 | The refuse guard and `--max-delete` stop a mass delete (test). | `render-sweep.db.test.ts` › "apply refuses when tryon_renders is empty and old render files exist", "a run without maintenance context sees no rows and refuses", "more candidates than --max-delete: nothing deleted, exit 1" |
| 3 | Dry-run deletes nothing (test). | `render-sweep.db.test.ts` › "dry-run (default) deletes nothing and prints would-delete" (0 DELETE requests on the fake Drive) |
| 4 | Stale and missing rows are reported, never deleted (test). | `render-sweep.db.test.ts` › "stale and missing ready rows are reported and the rows stay" (row count and ids unchanged; young rows not reported) |
| 5 | The policy allows SELECT only. **Reworded per A1:** under `tudo.maintenance = 'render-sweep'` an INSERT fails with 42501 and UPDATE/DELETE affect 0 rows; through `withMaintenance` any write also fails with 25006 (read-only transaction) (RLS test). | `server/rls.db.test.ts` › "maintenance (render sweep)" describe (3 tests) + the `pg_policies` snapshot row for `render_sweep_read` |
| — | Checks | `pnpm format:check`, `pnpm typecheck`, `pnpm test` (with Postgres available so `*.db.test.ts` run, not skip), `pnpm build` all green |

## Ming verification after merge
- Apply the migration through the normal `migrate` one-shot on deploy (Ming's step) and confirm the release log shows
  `20261213120000` applied.
- In production run the dry-run once: `docker compose -p tudocuatui -f apps/tudocuatui/compose.yml --env-file apps/tudocuatui/release.env exec tudocuatui node server/render-sweep.js`.
  Before the OpenAI key is set it should print a summary with `listed 0 … candidates 0 … mode dry-run` and exit 0.
- Per A12: decide whether "F-711.5.2 merged and its dry-run clean" becomes an item of the D59(2) / M-57 checklist before
  the OpenAI shared key is set.
- Scheduling the sweep (cron in the deployment repo) is a follow-up, same as the photo sweep.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `db/migrations/20261213120000_render_sweep_read.sql` | New. Header comment (F-711.5.2, purpose, no write policy, never reference `item_photos`), manual rollback comment, one `create policy render_sweep_read on tryon_renders for select using (current_setting('tudo.maintenance', true) = 'render-sweep');` | Scope bullet 1, AC5 | Yes |
| `server/db.js` | Line 40: `MAINTENANCE_TASKS = ["photo-sweep", "render-sweep"]`; lines 95-96 doc comment names both tasks and policies | Scope bullet 2 | Yes |
| `server/drive.js` | After `taggedFilesQuery` (85-88): `export function renderFilesQuery(folderId)` with `checkRoot` and exact `appProperties has { key='app' and value='tudo-render' }`; doc comment. `taggedFilesQuery` unchanged | Scope bullet 2 | Yes |
| `server/render-sweep.js` | New script: `runRenderSweep(...)` + `main(...)` + CLI entry, copying the shape of `photo-sweep.js` (incl. its own `codeOf`, `listAll`, `intFlag`) | Scope bullet 3 | Yes |
| `server/photo-sweep.js` | **No change: must stay byte-identical** (F-711.5 A4) | — | Yes (untouched) |
| `server/test/fake-drive.ts` | Line 82: file-query tail accepts `value='(tudo\|tudo-render\|smoke)'` so `renderFilesQuery` is answered; nothing else | The fake answers 400 to an unknown query; render-sweep tests need it | Yes (`server/**`) |
| `server/render-sweep.db.test.ts` | New DB tests (AC1–AC4) | AC1–AC4 | Yes |
| `server/render-sweep.cli.test.ts` | New CLI tests (usage, env, exit codes) | CLI contract, grace minimum 30 | Yes |
| `server/drive.test.ts` | In "listFiles and taggedFilesQuery" (556-580): one test for `renderFilesQuery` exact string, bad id throws `DriveError`, differs from `taggedFilesQuery` | New pure function needs a unit test (R8) | Yes |
| `server/db.test.ts` | Line 179: title "accepts photo-sweep and render-sweep, …"; add the `render-sweep` positive case (same two calls, params `["render-sweep"]`) | Title would be wrong; new accepted value needs a test (consult F4) | Yes |
| `server/rls.db.test.ts` | (a) `pg_policies` snapshot (394-557): add the `render_sweep_read` row right after `row("tryon_renders")` and before `row("wear_logs")` (the query orders by `tablename, policyname`, and `owner_only` < `render_sweep_read`); update the test title. (b) New describe "maintenance (render sweep)" after line 614. (c) Add a `withMaintenance(pool, "render-sweep", …)` 0-row check next to the `photo-sweep` ones at 754-757 (`ai_app_keys`) and 873-875 (`credit_grants`) | The snapshot test fails without (a); AC5 needs (b); (c) keeps the "other maintenance sees nothing" lists complete (consult DB-7) | Yes |
| `server/scoping.test.ts` | ALLOW (42-58): 3 documentary entries for `render-sweep.js` (rows read, re-check, item_photos lookup); line 103 title + list add `render-sweep.js`; line 125 → `["db.js", "photo-relocate.js", "photo-sweep.js", "render-sweep.js"]` | Line 125 fails without it; ticket scope bullet 4 | Yes |
| `server/migrator.db.test.ts` | Line 255: 19 → 20. Line 626: add `const RENDER_SWEEP = "20261213120000_render_sweep_read.sql";`. `beforeCredit` (633-650): add `await unlink(path.join(dir, RENDER_SWEEP)).catch(() => {});` (the file needs `tryon_renders`, which `beforeCredit` removes). Line 754: add the matching `cp` of `RENDER_SWEEP` | Count test and the "credit_ops unforced" test fail otherwise (found at PLAN, not in the ticket) | Yes |
| `server/README.md` | Line 109: one sentence on `render-sweep` / `render_sweep_read`; new section "Render sweep (F-711.5.2)" after "Photo sweep" (after line 151): purpose, flags and ranges, keep rules, guard, reports, output format, exit codes, runbook (dry-run, then `--apply`), scheduling follow-up | Ticket scope bullet 4 | Yes |
| `db/migrations/README.md` | New bullet after line 31: `20261213120000_render_sweep_read` (F-711.5.2) adds the SELECT-only maintenance policy on `tryon_renders` for `tudo.maintenance = 'render-sweep'`; no write policy; expand-only | Lists migrations with special behaviour (consult DB-7) | Yes |

## Data model / migration
- No table, column, constraint or index change. `tryon_renders` already has `enable` + `force` RLS and `owner_only`
  (`db/migrations/20261212120000_tryon_renders.sql:41-45`); the unique partial index `tryon_renders_drive_file_id` (line 38)
  serves the re-check; the primary key serves `id = $2`.
- New file `db/migrations/20261213120000_render_sweep_read.sql` (latest on the branch, cut from main, is
  `20261212150000_character_ref_kind.sql`; checked 2026-12-13; no other open ticket adds a migration). Content:
  ```sql
  -- F-711.5.2: the render orphan sweep (server/render-sweep.js) reads every user's tryon_renders rows through
  -- withMaintenance(pool, "render-sweep", ...): read-only transaction, app.user_id = '' (owner_only matches nothing).
  -- SELECT only: no insert/update/delete policy for this context. The qual is only the setting comparison: never a
  -- subquery on item_photos (photo_sweep_read would make it true for every row) and no row predicate.
  -- Expand-only: an older image never sets the value.
  --
  -- Manual rollback (never run automatically):
  --   drop policy render_sweep_read on tryon_renders;
  create policy render_sweep_read on tryon_renders for select
    using (current_setting('tudo.maintenance', true) = 'render-sweep');
  ```
- Rollback: dropping the policy is safe; the sweep then reads 0 rows and the refuse guard stops any `--apply`.
- Migration guard: no `no force` needed (no row is read or written); the runner's forced-RLS guard stays green.

## API contract
None. No endpoint change; the sweep is a one-shot CLI (`node server/render-sweep.js`).

CLI contract (mirrors `photo-sweep.js`):
- `render-sweep.js [--apply] [--grace-minutes 30..43200] [--max-delete 1..10000]`; defaults: dry-run, grace 60,
  max-delete 50. Bad usage → stderr `usage: …`, exit 2. Drive off → `drive not configured`, exit 2; config error →
  `config error: …`, exit 2; no `DATABASE_URL` → exit 2; unexpected error → `sweep failed`, exit 1.
- Exit codes: 0 ok; 1 a step failed (folder check, list, DB read, a delete, refused, too many candidates); 2 usage/config.
  Reports (`missing`, `stale`, `stale pending`, `mismatch`, `misplaced`) never change the exit code.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/render-sweep.db.test.ts` › "guard: the sweep pool's current_user is not a superuser and does not bypass RLS" | Tests are meaningful under RLS |
| … › "apply deletes an orphan render file older than grace" (file in OWNER_A's subfolder, tags `{app:"tudo-render", renderId, userId: OWNER_A}`, anchor ready row present) | AC1 |
| … › "keeps a file referenced by a ready row (two users)" | AC1 |
| … › "keeps a young orphan" (createdTime < grace) and "keeps a file with no createdTime" (`no_time`) | AC1 |
| … › "keeps tudo-tagged photo files even when the listing ignores the tag" (`fake.modes.add("list-ignore-tag")`; counted `untagged`, 0 deletes) | AC1, D59(4) separation |
| … › "keeps the file of a pending row and reports an expired lease as stale pending" (pending row whose `id` = file's `renderId`, file old; `claim_expires_at` older than grace → `stale pending <id>`; a fresh lease is not reported) | AC1, A3 |
| … › "a ready row whose id matches but whose drive_file_id differs keeps the file (duplicate)" | A3 |
| … › "root-level and owner-mismatched render files are kept and counted" (root file → `misplaced`; file `userId` ≠ folder `userId` → `mismatch`; folder with no `userId` tag → `mismatch`; non-UUID `renderId` → kept, label `-`) | A4, scope bullet 3 |
| … › "a row inserted after the listing is not deleted (re-check)" (client hook inserts a ready row with the file's id after the rows read; also a variant inserting a pending row with `id = renderId`) | AC1, re-check |
| … › "dry-run (default) deletes nothing and prints would-delete" | AC3 |
| … › "apply refuses when tryon_renders is empty and old render files exist" (exit 1, 0 deletes, prints the refuse line; dry-run prints the same line, exit 0) | AC2, A2 |
| … › "a run without maintenance context sees no rows and refuses" (the `blind` pool of `photo-sweep.db.test.ts:244-266`) | AC2 |
| … › "more candidates than --max-delete: nothing deleted, exit 1" | AC2 |
| … › "stale and missing ready rows are reported and the rows stay" (ready row with a photo id whose `item_photos` row is gone → `stale render <id>`; ready row whose file is not listed → `missing file for render <id>`; a young ready row is not reported; a photo of another user with the same id does not count (pair check); `select count(*)`/ids from `tryon_renders` unchanged; exit 0) | AC4, A5 |
| … › "a failed delete is reported with its code, the run continues, exit 1" | Failure path |
| … › "checkFolder, list or DB failure → exit 1, nothing deleted" (one test each or one table test) | Failure path |
| … › "output never contains tokens, secrets, Google text, Drive file ids, user ids or page tokens" | Logging rule |
| … › "main runs with env + injected factories and returns the exit code"; "main: an unexpected error prints a fixed message and returns 1" | CLI wiring |
| `server/render-sweep.cli.test.ts` › "without Google env exits 2", "partial Google env exits 2 without values", "Google env but no DATABASE_URL exits 2" | CLI |
| … › "--grace-minutes below 30 (29, 15), non-integer, too large, --max-delete 0, unknown flag, positional → exit 2 with usage"; "--grace-minutes 30 is accepted (reaches the DATABASE_URL check)" | Grace minimum 30 |
| `server/drive.test.ts` › "renderFilesQuery: exact app=tudo-render query; rejects a bad folder id; differs from taggedFilesQuery" | New pure function |
| `server/db.test.ts` › "withMaintenance accepts photo-sweep and render-sweep, sets tudo.maintenance and begins read only" (updated) | `MAINTENANCE_TASKS` |
| `server/rls.db.test.ts` › `pg_policies` snapshot: new row `{tablename:"tryon_renders", policyname:"render_sweep_read", cmd:"SELECT", permissive:"PERMISSIVE", qual:"(current_setting('tudo.maintenance'::text, true) = 'render-sweep'::text)", with_check:null}` | AC5, exact qual pin |
| `server/rls.db.test.ts` › "maintenance (render sweep)" › "withMaintenance('render-sweep') sees both users' tryon_renders and the credit_settings row; 0 rows in item_photos and every other user/app table" (`tryon_renders` 2; `credit_settings` 1; 0 for `item_photos`, `items`, `locations`, `wear_logs`, `ai_settings`, `suggest_cache`, `ai_spend_ops`, `ai_app_keys`, `...CREDIT_USER_TABLES`; `character_refs` is world-readable by design, see A6, and is not asserted 0) | AC5, A6 |
| … › "the policy is SELECT-only: insert -> 42501, update and delete touch no row" (raw `set_config('tudo.maintenance','render-sweep', true)` in a read-write transaction, like 579-601; plus admin re-read shows rows unchanged) and "through withMaintenance a write fails with 25006" | AC5, A1 |
| … › "any other tudo.maintenance value ('other', 'photo-sweep') reads 0 tryon_renders rows" | AC5 |
| `server/rls.db.test.ts` 754-757 and 873-875 | `render-sweep` sees 0 `ai_app_keys` / `credit_grants` rows |
| `server/scoping.test.ts` (updated lists) | Static guard covers the new script |
| `server/migrator.db.test.ts` (count 20, `beforeCredit` and `cp`) | Migration chain |
| Existing `server/photo-sweep.db.test.ts:467` (unchanged) | Photo sweep still never touches `tudo-render` files |

## Approach
1. Re-check `ls db/migrations` on the branch; if a migration later than `20261212150000` exists, pick a later timestamp
   (and use it everywhere this plan says `20261213120000`).
2. Migration (content above). `db.js` line 40 + doc comment. `drive.js` `renderFilesQuery`.
3. `server/render-sweep.js`, header comment like `photo-sweep.js:1-9` (global on purpose, policy name, what it prints).
   `runRenderSweep({ drive, pool, folderId, apply=false, graceMinutes=60, maxDelete=50, now=Date.now, log })`:
   1. `drive.checkFolder()`; fail → `checkFolder: FAIL <code>`, return 1.
   2. Listing with the shared page budget (`MAX_PAGES` 1000) and seen-token guard: `listAll(subfoldersQuery(root))`, then
      for each parent in `[root, ...subfolders]`, `listAll(renderFilesQuery(parent))`, de-duplicated by id. Record for each
      file its folder owner: `null` for the root, else the subfolder's `appProperties.userId` if `isUuid`, else `"?"`.
      Fail → `list: FAIL <code>`, return 1.
   3. Rows: `withMaintenance(pool, "render-sweep", c => c.query("select id, user_id, state, drive_file_id, photo_ids, claim_expires_at, ready_at from tryon_renders"))`.
   4. Photos (A5): photo ids of ready rows with `ready_at` older than grace, deduped; if non-empty, a **second, sequential**
      `withMaintenance(pool, "photo-sweep", c => c.query("select id, user_id from item_photos where id = any($1::uuid[])", [ids]))`.
      Set of `${user_id}:${id}` pairs. Fail of 3 or 4 → `db: FAIL <code>`, return 1 (nothing deleted).
   5. Classify each listed file in this order (first match wins): `app !== "tudo-render"` → `untagged`;
      `drive_file_id` of a row → `referenced`; valid UUID `renderId` equal to a row id → `pending` (row pending) or
      `duplicate` (row ready, other file); folder owner `null` → `misplaced`; `renderId` or `userId` tag not a UUID, or
      folder owner ≠ `userId` tag → `mismatch`; `createdTime === null` → `no_time`; younger than grace → `young`;
      else candidate. `label(f)` = `renderId` if UUID else `-`. `misplaced`/`mismatch` print `keep <label>: misplaced|mismatch`.
   6. Refuse guard (A2): if candidates > 0 and `referenced + pending + duplicate === 0` → log
      `refusing: no listed render file is referenced (check DATABASE_URL)`; with `--apply` fail, delete nothing.
      Then (apply only) `candidates > maxDelete` → `too many candidates: N > M (rerun with --max-delete N)`, fail.
   7. Otherwise for each candidate: dry-run → `would delete <label>`; apply → re-check
      `withMaintenance(pool, "render-sweep", c => c.query("select 1 from tryon_renders where drive_file_id = $1 or id = $2", [f.id, renderId]))`
      (candidates always have a UUID `renderId`); hit → `keep <label>: referenced`; else `drive.deleteFile`,
      `delete <label>: ok|FAIL <code>`.
   8. Reports (never write): ready rows whose `drive_file_id` is not among listed ids and `ready_at` older than grace →
      `missing file for render <row id>`; ready rows older than grace with any photo id not in the pair set →
      `stale render <row id>`; pending rows with `claim_expires_at` older than grace → `stale pending <row id>`.
   9. Summary line: `listed N (P pages), folders F, referenced, pending, duplicate, young, untagged, mismatch, misplaced,
      no_time, candidates, deleted, failed, missing, stale, stale_pending, mode apply|dry-run`. Return `failed ? 1 : 0`.
   `main()` copies `photo-sweep.js:202-279` with `USAGE = "usage: render-sweep.js [--apply] [--grace-minutes 30..43200] [--max-delete 1..10000]"`
   and `intFlag(..., 30, 43200, 60)`.
4. Fake Drive regex, then the tests in the table; then the four existing test files; then the two READMEs.
5. Run checks with Postgres available (the `*.db.test.ts` files must run, not skip; record that in impl-log).
6. Confirm `git diff --stat main -- server/photo-sweep.js` is empty.

CLAUDE.md rules:
- R1: no client code touched. R3: no secret or `VITE_*` change; the script uses the existing container env.
- R2 (as applied in this repo: `db/migrations/`, RLS in the same migration, never edit an applied file): a new file only;
  no `src/types/database.ts` exists for this stack. Applying to production is Ming's step.
- R4 (photos private): the sweep only deletes `tudo-render` files inside the configured root/subfolders, never folders,
  never `tudo` photo files; logs carry only render/row UUIDs (no Drive ids, user ids, tokens or Google text).
- R5: no stored derived values. R6/R9: no UI. R7: stay in this file list; extras go to follow-ups. R8: all new logic has tests.

## Specialist input used
- database-optimizer:
  - Adopted: policy shape identical to `photo_sweep_read` (F1); no `item_photos` reference and no row predicate (F2);
    two sequential `withMaintenance` calls and the (user_id, id) pair comparison (F3); keep the 30-minute minimum (F4);
    no new index (F5); rollback comment (F6); all test-file updates in F7, plus `db/migrations/README.md`.
  - Corrected: F7 lists `character_refs` among the tables that must read 0 rows. `character_refs_read` is `using (true)`
    (snapshot `rls.db.test.ts:486-492`), so every context reads it; it is left out of the 0-list (A6).
  - Corrected: re-check query becomes `drive_file_id = $1 or id = $2` (architect R3) to protect pending rows.
  - Answered Q1: subfolders carry `appProperties.userId` (`server/driveFolders.js:40`) and `listFiles` returns
    `appProperties` (`drive.js:530`), so the owner is read from the subfolder listing.
  - Q2 (stale for pending): pending rows are reported only as `stale pending` when the lease expired more than grace ago (A3);
    the photo-based stale check stays on ready rows.
  - Q3 → A5, Q4 → A6, Q5 → scheduling is a deployment-repo follow-up (architect F7).
  - Added (not in either consult): `migrator.db.test.ts` `beforeCredit` and the `cp` at line 754 need the new file,
    because it depends on `tryon_renders`; `server/test/fake-drive.ts` must accept `value='tudo-render'`.
- software-architect:
  - Adopted: separate script, `photo-sweep.js` byte-identical, helper extraction as follow-up (F1/R1); keep files of any
    row by `renderId` (R2); re-check by file id or row id (R3); `mismatch`/`misplaced` keep-and-count (R4); refuse guard
    and max-delete order (R5); output formats and summary fields (R6, plus `duplicate` and `untagged`); migration (R7);
    test files (R8); `renderFilesQuery` (R9); README section (R10).
  - Adjusted: the refuse guard counts `referenced + pending + duplicate` as evidence the DB belongs to this Drive (A2).
  - Open questions 1–5 → A1, A2, A3, A4, A12.

## Assumptions
For Ming to approve in the plan-approval round. Each has a recommended default; none blocks the plan.

- **A1. AC5 wording.** Postgres does not make UPDATE/DELETE "fail" under a SELECT-only policy: INSERT fails with 42501,
  UPDATE and DELETE match no row and affect 0 rows (same as the photo precedent, `rls.db.test.ts:579-601`). In addition,
  `withMaintenance` opens `begin read only`, so any write through it fails with 25006. **Default:** AC5 reads "INSERT
  fails with 42501; UPDATE and DELETE affect 0 rows (raw setting); any write through `withMaintenance` fails with 25006",
  and the tests assert exactly that.
- **A2. Refuse guard.** **Default:** mirror `photo-sweep.js` as-is: with `--apply`, if there are candidates and no listed
  render file is matched by any row (by `drive_file_id`, or by `renderId` = row id), refuse, exit 1; dry-run prints the
  same warning. Known gap (same as the photo sweep): if every render file really is an orphan (all rows cascaded and
  every best-effort delete failed), the guard refuses until a new render exists. Alternative (not planned): clear the
  refusal when some subfolder `userId` has `item_photos` rows. Follow-up only if it ever bites.
- **A3. Pending rows, including leases that expired long ago.** **Default:** a file whose `renderId` has a row is never a
  candidate, whatever the row's state or lease (pending = in flight; ready with another file = `duplicate`). A pending row
  whose `claim_expires_at` is older than grace is reported `stale pending <id>`, never deleted. Once a reclaim
  (`claimRender`, `renders.js:69-72`) deletes the expired row, the next run sweeps the file. No lease logic in the
  re-check. Alternative (not planned): treat such files as candidates, which needs the lease predicate in the re-check too.
- **A4. Root-level and mismatched files.** **Default:** report only, never deleted, never fail the run: a `tudo-render`
  file in the root is `misplaced` (`storeRenderFile` never writes there, `renderFiles.js:59-60`); a file whose `userId`
  tag differs from its subfolder's `userId` tag, or whose `renderId`/`userId` tag or folder tag is missing or not a UUID,
  is `mismatch`. Both print `keep <renderId|->: misplaced|mismatch` and appear in the summary.
- **A5. Reusing the `photo-sweep` task for the `item_photos` read.** **Default:** reuse it (precedent
  `photo-relocate.js:93`, README 119; already named in the approved split, `F-711.5/plan.md:299-300`). It needs no new
  policy and no new task. Query: only the photo ids referenced by ready rows older than grace, as `(user_id, id)` pairs;
  a separate transaction after the renders read (nested transactions are refused, `db.js:51`). Drift between the two
  reads can only cause a missed or false `stale` line, never a delete.
- **A6. `credit_settings_read` (and `character_refs_read`) visibility.** Both are `using (true)`, so they are readable in
  every context, including `render-sweep`; this is existing, intended behaviour for app-wide tables with no user data.
  **Default:** no change; the RLS test expects 1 `credit_settings` row (as for `photo-sweep`, line 564) and does not
  assert 0 for `character_refs`.
- **A7. Grace.** Minimum 30 (ticket), default 60, maximum 43200 minutes; below 30 is a usage error (exit 2). 30 minutes
  covers the 5-minute lease plus the provider timeout and store budget (about 8 minutes).
- **A8. Scoping guard.** `TABLE_RE` (`scoping.test.ts:10-11`) does not cover `tryon_renders`, and the item_photos lookup
  selects `user_id`, so no new literal is flagged. **Default:** still add three documentary ALLOW entries (pinned by the
  "not stale" test) so the global statements are on record. Extending `TABLE_RE` to `tryon_renders`/`character_refs` is a
  follow-up (it may flag existing cascade statements in `server/ai/`).
- **A9. Duplicated helpers.** `codeOf`, `listAll`, `intFlag` are copied into `render-sweep.js`; `photo-sweep.js` stays
  byte-identical (F-711.5 A4). Follow-up: extract a shared `server/sweepKit.js` once both scripts are covered.
- **A10. Migration timestamp.** `20261213120000_render_sweep_read.sql`; the latest on the branch (cut from `main`) is
  `20261212150000_character_ref_kind.sql`. The implementer re-checks at IMPLEMENT and before merge; renaming is allowed
  only while the file is unapplied.
- **A11. Hotspots.** The board has no ticket in `IN_PROGRESS`, `REVIEW` or `DONE` (only this one is `PLANNING`); F-711.6
  (BACKLOG, UI) does not touch these files. No rebase expected. Size: about 330 production lines (script ~280) plus
  ~550 test lines; one implement/review cycle.
- **A12. Ordering against the OpenAI key.** Until the key is set no render file exists, so the sweep is a no-op in
  production (bugs would surface late). **Default:** land this ticket before the OpenAI shared key is set, and ask Ming to
  add "F-711.5.2 merged and a production dry-run is clean" to the D59(2) / M-57 checklist. The planner does not edit
  `work/decisions.md` or `work/ming-todo.md`; the orchestrator records it if Ming agrees.
- **Follow-ups (not in this diff):** sweep scheduling (deployment repo); `sweepKit.js` extraction (A9); `TABLE_RE`
  extension (A8); refuse-guard override (A2); CLAUDE.md R2–R4 Supabase wording (already a F-711.5 follow-up).

## Blocking questions
None. A1–A12 have defaults and are settled in the mandatory plan-approval round.

## Split proposal
None. About 330 production lines; the test volume is mostly fixtures, comparable to `photo-sweep.db.test.ts`.
