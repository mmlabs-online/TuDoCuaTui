# Consult: database-optimizer (F-711.5.2)

Consult for F-711.5.2 (render orphan sweep). Read-only: I read the code and tests below and did not run anything.

## Findings

1. **Policy shape.** The precedent is `photo_sweep_read` in `db/migrations/20261114200000_row_level_security.sql:48`: `for select using (current_setting('tudo.maintenance', true) = 'photo-sweep')`. `render_sweep_read` should be identical with value `'render-sweep'`.
   - `tryon_renders` already has `owner_only for all using (user_id = (select app_user_id()))`.
   - `withMaintenance` sets `app.user_id` to `''`. `owner_only` therefore matches nothing in a maintenance context. The existing test at `server/rls.db.test.ts:571` already shows `photo-sweep` reading 0 `tryon_renders` rows.
   - Permissive policies combine with OR. `render_sweep_read` adds visibility only when the setting is `'render-sweep'`, and only for SELECT. `withUser` resets `tudo.maintenance` to `''`, so the user path never matches it.
   - With no INSERT, UPDATE or DELETE policy for that context, INSERT fails with 42501. UPDATE and DELETE see no rows and affect 0 (same as the photo precedent, `rls.db.test.ts:579-601`). `withMaintenance` also opens `begin read only`, which is a second layer.
2. **Policy must not reference `item_photos`.** The qual must be only the `current_setting` comparison. A subquery on `item_photos` would run under the `photo_sweep_read` policy. In a maintenance context that policy can see every row, so the qual would be true for every render. The ticket and the F-711.5 plan already say this. Do not add a row predicate such as `state = 'ready'` either. The `ai_spend` policies do this, but the sweep must also see pending rows for its re-check, and fewer predicates means fewer surprises.
3. **Stale detection without widening access.**
   - `withMaintenance` has a nested-transaction guard (`server/db.js:51`). One `render-sweep` transaction therefore cannot also read `item_photos`.
   - Do two sequential `withMaintenance` calls, as the ticket plan proposes and as `photo-relocate.js` does. First, read ready rows with `render-sweep`: `select id, user_id, drive_file_id, photo_ids, created_at, state from tryon_renders`. Second, use the existing `photo-sweep` task to read only the photo ids that renders reference. For example, use `select id, user_id from item_photos where id = any($1::uuid[])`. Do not select every row.
   - Compare as (user_id, photo id) pairs, like `completeRender` does (`renders.js:124`). A render is stale if any of its `photo_ids` is missing for that user.
   - The two reads are not atomic, but photo ids are immutable. The only race is a photo deleted between the reads, which gives a false negative that the next run catches. A false positive is impossible. Because stale is report-only (A3), the worst outcome is a log line.
   - This needs no new policy and no new `MAINTENANCE_TASKS` entry for `item_photos`.
4. **Pending rows.**
   - A pending row has `drive_file_id` null. A file created by `storeRenderFile` before `completeRender` runs therefore looks orphaned. The 5-minute lease (`RENDER_LEASE_MS`) is covered by the 30-minute grace minimum, so keep that minimum.
   - The re-check before each delete should be `select 1 from tryon_renders where drive_file_id = $1`. The unique partial index `tryon_renders_drive_file_id` serves it. Tag it with `app=tudo-render` and use the same `appProperties.renderId` as the label.
   - A `ready` row that is later deleted by the app (cascade, supersede) has its file deleted best effort. The sweep catches the failures.
5. **Indexes.** No new index is needed.
   - Re-check by `drive_file_id`: the existing unique partial index.
   - The full read of `tryon_renders` (ready rows): a seq scan on a small table. The policy qual is a constant, so it does not affect the plan.
   - The GIN index on `photo_ids` is not used by the sweep. Do not add an index on `created_at`.
6. **Migration rollback.** Add the comment `-- Manual rollback (never run automatically): drop policy render_sweep_read on tryon_renders;`. Dropping the policy is safe. The sweep then reads 0 rows and its refuse guard stops it. Use a timestamp after `20261212150000`, the latest I saw. No `force row level security` change is needed, because the migrator guard already covers `tryon_renders`.
7. **Test updates (what I found).**
   - `server/scoping.test.ts`
     - `ALLOW` (lines 42-58) needs entries for the new `render-sweep.js` literals that lack `user_id`: the global list of `tryon_renders`, the re-check by `drive_file_id`, and the item_photos lookup. First check that `TABLE_RE` covers `tryon_renders`; if it does not, still add entries.
     - Each entry needs `includes` text matching exactly, or the "allow-list entries are not stale" test fails.
     - Add `render-sweep.js` to the "never call pool.query( or pool.connect(" list (line 103).
     - Line 125 becomes `["db.js", "photo-relocate.js", "photo-sweep.js", "render-sweep.js"]`.
   - `server/migrator.db.test.ts`
     - Line 255 changes from 19 to 20.
     - Check the blocks at 623-720 that enumerate files and tables. No new table is added, so the `forced` lists should not change.
     - If a new test stage lists migrations explicitly, add the new file.
   - `server/rls.db.test.ts`
     - Add a `render_sweep_read` row to the pg_policies expectation (`rls.db.test.ts:394-555`): `cmd` SELECT, permissive, qual `(current_setting('tudo.maintenance'::text, true) = 'render-sweep'::text)`, no with_check.
     - Add a "maintenance (render sweep)" describe block mirroring 560-611. It should check: `render-sweep` sees both users' `tryon_renders` rows and nothing else (0 rows in `item_photos`, `items`, `ai_spend_ops`, `credit_*`, `character_refs`, `ai_app_keys`); INSERT gives 42501; UPDATE and DELETE affect 0 rows; another value (`'other'`) reads 0 rows.
     - The existing negative lists (`photo-sweep` sees 0 `tryon_renders`, at 571, 653 and 730) must stay green. Add `render-sweep` to the "other maintenance sees nothing" checks at 675, 755 and 870.
     - `credit_settings_read` may expose that table to any maintenance value. Check it, and adjust the "nothing else" assertion for `render-sweep` accordingly.
   - Also update `db/migrations/README.md` (around line 26), which lists the maintenance values.

## Recommendations
- Migration `<ts>_render_sweep_read.sql` (after `20261212150000`; AC5): the same shape as `photo_sweep_read` with `'render-sweep'`, `for select` only, a rollback comment, no `item_photos` reference. Add `"render-sweep"` to `MAINTENANCE_TASKS` (`server/db.js:40`) and the doc comment on `withMaintenance`.
- `render-sweep.js` flow:
  1. Run the `drive.checkFolder` and listing steps like `runSweep` (`photo-sweep.js:43`). Use `subfoldersQuery` plus `renderFilesQuery(parent)`.
  2. Read rows through `withMaintenance("render-sweep")`.
  3. Read the item_photos id pairs through a second `withMaintenance("photo-sweep")`.
  4. Classify files: untagged (not `tudo-render`), referenced, young, `no_time`, candidate.
  5. Apply the refuse guard, `--max-delete` and the per-file re-check exactly as in `runSweep`.
  6. Delete candidates (`--apply` only).
  7. Report missing-file rows (skip rows younger than grace) and stale rows. Never delete rows.
- Skip any file whose `appProperties.userId` does not match the user of its subfolder (the userId-vs-subfolder skip in the ticket scope). Also skip any file whose `appProperties.renderId` is not a UUID. Log only the UUID, never a Drive id.
- `renderFilesQuery(parent)` must use an exact `appProperties has { key='app' and value='tudo-render' }`. It must not match `tudo`. The photo sweep must keep `tudo` only, so it never touches renders.
- Keep the `tudo` vs `tudo-render` tests in both directions: the photo sweep keeps render files, and the render sweep keeps photo files (AC1 "tudo-tagged kept").
- DB tests for AC1-AC4, with a fake Drive. Include these cases:
  - a pending row's file younger than grace is kept;
  - a ready row's file is kept;
  - an orphan older than grace is deleted with `--apply`;
  - an empty `tryon_renders` table with candidates triggers the refuse guard;
  - candidates above `--max-delete` stop the run with exit 1;
  - dry-run makes 0 `deleteFile` calls;
  - a stale row and a missing-file row are reported, and the row count is unchanged after the run.

## Risks
- A policy qual that touches `item_photos`, or one that is not keyed on the exact setting, would expose every render to any maintenance context. The `pg_policies` test is the guard, so pin it exactly.
- Without the grace minimum of 30 minutes, an in-flight render file (created before `completeRender`) could be deleted and the user charged for a render that then 404s. Also reject `--grace-minutes` below 30 (usage error, exit 2).
- Pairing ids with user ids matters: querying `item_photos` by id alone, without `user_id`, is the check the scoping test would otherwise want documented.
- The nested-transaction guard means two `withMaintenance` calls must run strictly in sequence, not inside one callback.
- The drive-file userId vs subfolder-owner check relies on how `folders.resolve(userId)` names subfolders. If the mapping is not recoverable from the subfolder, the "skip mismatch" check is untestable.
- In production the sweep is a no-op until the OpenAI key is set, so a bug will surface late. That is a reason to merge before the key is set, as A4 proposes.
- Migration timestamp collisions: F-711.5.1 or F-711.6 may add migrations. Check the order when the ticket starts.

## Open questions
1. How does the sweep learn which user owns a subfolder? Does `photo-relocate.js` or the folder resolver expose a name-to-user mapping? Needed for the userId skip rule.
2. Should the stale check also apply to `pending` rows? Proposed: no. Pending rows have no file, and an expired lease is handled by `claimRender`.
3. Is the second maintenance task name `photo-sweep` acceptable to reuse for the `item_photos` lookup (the `photo-relocate` precedent), or does Ming want a dedicated value? I recommend reuse, because no new policy is needed.
4. Does `credit_settings_read` apply to every maintenance value? If so, the rls test for `render-sweep` must expect 1 row there, not 0.
5. Where does the run get scheduled (cron, manual)? The README operations section needs a line, and M-57 presumably depends on it.

Files read: /home/user/TuDoCuaTui/work/tickets/F-711.5.2/ticket.md, /home/user/TuDoCuaTui/work/tickets/F-711.5/plan.md, /home/user/TuDoCuaTui/server/photo-sweep.js, /home/user/TuDoCuaTui/server/db.js, /home/user/TuDoCuaTui/db/migrations/20261114200000_row_level_security.sql, /home/user/TuDoCuaTui/db/migrations/20261212120000_tryon_renders.sql, /home/user/TuDoCuaTui/server/ai/renders.js, /home/user/TuDoCuaTui/server/ai/renderFiles.js, /home/user/TuDoCuaTui/server/scoping.test.ts, /home/user/TuDoCuaTui/server/rls.db.test.ts, /home/user/TuDoCuaTui/server/migrator.db.test.ts.
