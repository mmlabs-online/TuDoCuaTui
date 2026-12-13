# Consult: software-architect (F-711.5.2)

## F-711.5.2 Render orphan sweep: architecture consult (read-only)

### Findings

**F1. Mirror `photo-sweep.js`; don't share code with it.** `server/photo-sweep.js` keeps everything in one function. `runSweep` (lines 43-183) does the folder check, then `listAll` with a shared page budget and a seen-token guard, then a single DB read, then classification, the refuse guard, the `--max-delete` check, a per-file re-check and delete, the missing report and a summary line. The only reusable pieces are about 40 lines of helpers: `codeOf`, `listAll` and `intFlag` (not exported). Extracting them would change `photo-sweep.js`, and the F-711.5 plan (A4) and review rely on that file having an empty diff so the AC4 exclusion test means something.

**F2. A render's Drive file exists before its row points to it.**
- `storeRenderFile` (`server/ai/renderFiles.js:54-75`) creates the file with `appProperties {app:"tudo-render", renderId, userId}` while the row is still `pending` with `drive_file_id` null. The migration's check constraint enforces that null.
- `completeRender` (`renders.js:110-132`) sets `drive_file_id` afterwards.
- So a check like photo-sweep's ("is `drive_file_id` referenced?") sees every in-flight render as an orphan. Today only the grace period protects them.
- Time budgets: lease `RENDER_LEASE_MS` = 5 min, provider timeout 120 s, `RENDER_STORE_BUDGET_MS` = 60 s, which is not enforced (A5). `completeRender` does not check `claim_expires_at` (A5), so a late completion succeeds for as long as the pending row exists.
- A pending row is deleted only by `abandonRender`, by a reclaim of the same key after the lease expires (`claimRender:70`), or by a cascade. A crash can leave a pending row and its file for a long time.

**F3. The folder layout gives a second ownership check.**
- `subfoldersQuery` returns folders tagged `tudo-folder`. `listFiles` returns their `appProperties`, which carry `userId`.
- `storeRenderFile` writes only into `folders.resolve(userId)` and never into the root. A `tudo-render` file in the root, or in a folder whose `userId` differs from the file's, can only come from a bug or a manual change.

**F4. The scope misses two test files that will break or need updating.**
- `server/rls.db.test.ts:394-558` snapshots every row of `pg_policies`. A new `render_sweep_read` policy fails this test until the snapshot gets the new entry.
- The same file (561-613) holds the maintenance tests. They need a matching `render-sweep` describe.
- `server/db.test.ts:179` has the title "accepts only photo-sweep" (still passes, but the title becomes wrong).
- The ticket lists only `scoping.test.ts` and `migrator.db.test.ts`.

**F5. AC5's wording does not match how Postgres behaves.** Under a SELECT-only policy with FORCE RLS:
- INSERT fails with 42501;
- UPDATE and DELETE do not fail. They just affect 0 rows.

The existing photo-sweep test asserts exactly this (`rls.db.test.ts:579-601`). Separately, `withMaintenance` opens a read-only transaction, so any write inside it fails with 25006 anyway.

**F6. Each maintenance transaction carries exactly one task.** The stale check needs `tryon_renders` (read under `render-sweep`) and `item_photos` (read under `photo-sweep`, the `photo-relocate.js:93` precedent). That means two transactions and a set comparison in JS, not a join. The snapshots can drift between the two reads. Because stale rows are only reported, this can produce a false report but never a wrong delete.

**F7. Production runs it the same way as photo-sweep.** It is a one-shot `docker compose -p tudocuatui -f apps/tudocuatui/compose.yml --env-file apps/tudocuatui/release.env exec tudocuatui node server/<script>.js` (README 144-151). The container already has the four Google variables and `DATABASE_URL`. Scheduling is a follow-up in the deployment repo.

### Recommendations

**R1. Placement (scope bullet 3, F-711.5 A4).**
- Create a new `server/render-sweep.js` that copies the shape of `runSweep` and `main`, including `codeOf`, `listAll` and `intFlag`.
- Leave `photo-sweep.js` byte-identical.
- Record a follow-up: extract the shared helpers (e.g. `server/sweepKit.js`) once both scripts have tests.

**R2. In-flight versus orphan (AC1).** Read `id, user_id, state, drive_file_id, photo_ids, claim_expires_at, ready_at, created_at` from `tryon_renders` under `render-sweep`. A listed file is a delete candidate only if all of these hold:
- `appProperties.app === "tudo-render"` (checked in the query and again in code);
- `appProperties.renderId` is a UUID;
- the parent is a user subfolder whose `userId` tag is a UUID equal to `appProperties.userId`;
- no row has `drive_file_id = f.id`;
- **no row has `id = renderId`, whatever its state.** A pending row means in flight: keep the file and count it `pending`. A ready row with a different `drive_file_id` is an anomaly: keep it and count it;
- `createdTime` is not null and is older than grace (30..43200 minutes, default 60, which is well above lease + provider + store, about 8 min).

Keeping files that belong to any pending row is the smallest safe choice:
- once a reclaim deletes the expired pending row, the next run sweeps the file;
- it never has to reason about lease timing in code.

Also report pending rows whose lease expired more than grace ago, as `stale pending <id>` (report only).

**R3. Re-check right before each delete (AC1, AC2).** Run `select 1 from tryon_renders where drive_file_id = $1 or id = $2` under `render-sweep`. On a hit, log `keep <renderId>: referenced` and skip.

**R4. userId and subfolder mismatch (scope bullet 3).**
- Keep the file and count it `mismatch` when the file's `userId` tag differs from the folder's tag, or when either is missing or not a UUID.
- Still list the root. Count any `tudo-render` file there as `misplaced` and never delete it.
- Neither count fails the run. Both appear in the summary so Ming can investigate.

**R5. Refuse guard and max-delete (AC2).**
- Mirror photo-sweep: with `--apply`, if there are candidates and the referenced count is 0, print `refusing: no listed render file is referenced (check DATABASE_URL)` and exit 1. Dry-run prints the same warning.
- `--max-delete` behaves as in photo-sweep: range 1..10000, default 50, all or nothing, exit 1.
- The refuse check runs before the max-delete check, as in photo-sweep.

**R6. Report format (AC4).** Line formats:
- `would delete <renderId>` in dry-run;
- `delete <renderId>: ok|FAIL <code>`;
- `keep <renderId>: referenced`;
- `missing file for render <row id>`: ready rows whose `drive_file_id` is not among the `tudo-render` files listed before classification, and whose `ready_at` is older than grace;
- `stale render <row id>`: ready rows older than grace with any `photo_ids` element not in the `item_photos` id set. Read `item_photos` (ids only) under `photo-sweep`, *after* the renders read, so a photo cascade mid-run shows up at worst as a false stale report;
- `stale pending <row id>` (R2);
- the summary: `listed, pages, folders, referenced, pending, young, mismatch, misplaced, no_time, candidates, deleted, failed, missing, stale, stale_pending, mode`.

What the logs print and what they leave out:
- They print only render and row UUIDs.
- No Drive ids, user ids, page tokens or Google text.
- `renderId` is printed only when it is a valid UUID, otherwise `-`.

Reports never change the exit code.

**R7. Migration (AC5).**
- One policy: `create policy render_sweep_read on tryon_renders for select using (current_setting('tudo.maintenance', true) = 'render-sweep');` plus a commented rollback `drop policy`.
- No write policy, no policy on `item_photos`, and no subquery.

**R8. Tests and files the ticket list misses (F4, AC5).**
- `rls.db.test.ts`: add the `render_sweep_read` row to the `pg_policies` snapshot.
- `rls.db.test.ts`: add a new describe that checks:
  - `render-sweep` sees both users' `tryon_renders` and 0 rows in every other table, including `item_photos`;
  - `photo-sweep` still sees 0 `tryon_renders`, which is already asserted at line 571;
  - with raw `set_config`, INSERT fails with 42501 and UPDATE/DELETE affect 0 rows.
- Reword AC5 to match. Under the plan's R7 rule ("stay inside the ticket's plan"), these test files go into this ticket's plan, not into follow-ups.
- Also update `db.test.ts:179` (title and positive case), `scoping.test.ts:125` (add `render-sweep.js`), and `migrator.db.test.ts` (count +1; check the current number at PLAN time).
- The new tests go in `render-sweep.db.test.ts` and `render-sweep.cli.test.ts`, using the photo-sweep fake Drive modes, including `list-ignore-tag`, which shows that `tudo`-tagged files are counted and kept.

**R9. `drive.js`.** Add `renderFilesQuery(parent)` next to `taggedFilesQuery`, with the same folder-id validation and an exact `value='tudo-render'`. Leave `taggedFilesQuery` unchanged.

**R10. README.** Add a "Render sweep (F-711.5.2)" section after "Photo sweep" covering:
- purpose, flags and ranges, the R2 rules and exit codes;
- the output format from R6;
- the policy and task name, plus one line in the RLS section (README 109);
- a runbook with the same `docker compose … exec tudocuatui node server/render-sweep.js [--apply]` pair;
- scheduling as a deployment-repo follow-up.

### Risks

- **Mass delete through a wrong DB:** covered by the refuse guard, `--max-delete` and the per-file re-check. The leftover risk: with a *different* non-empty database, a few files may be listed as referenced by chance, which is unlikely since the Drive ids would have to match.
- **The refuse guard can get stuck:** if every listed render file really is an orphan (all rows cascaded and every best-effort Drive delete failed), the guard refuses forever and has no override. Photo-sweep has the same gap. See Q2.
- **Deleting an in-flight file:** prevented by keeping any file whose `renderId` has a row (R2), even though `completeRender` has no lease guard (A5). Matching on `drive_file_id` alone with a short grace would be unsafe.
- **Snapshot drift between the two maintenance reads:** it can only cause a false `stale` report, never a delete.
- **The `pg_policies` snapshot test fails** if the plan leaves out `rls.db.test.ts` (F4).
- **Duplicated sweep code** can drift between the two scripts. Accept it for now and track the extraction as a follow-up.

### Open questions

1. **AC5 wording:** may the AC say "INSERT fails with 42501; UPDATE and DELETE affect 0 rows", matching Postgres and the photo-sweep test? (Recommended.)
2. **Refuse guard:** mirror photo-sweep as-is (recommended, smallest)? Or also clear the refusal when the DB clearly belongs to this Drive, for example when at least one subfolder `userId` has `item_photos` rows, so the all-orphan case can't get stuck?
3. **Pending rows whose lease expired long ago:** keep the file and report the row (recommended)? Or treat the file as a candidate once `claim_expires_at` is more than grace in the past, which needs the same predicate in the re-check?
4. **Root-level and mismatched `tudo-render` files:** is report only, never deleted, acceptable (recommended)?
5. **Ordering:** should landing this before the OpenAI shared key is set be added to the D59(2) checklist (M-57)? The ticket says "proposed" only.

Relevant files:
- /home/user/TuDoCuaTui/work/tickets/F-711.5.2/ticket.md
- /home/user/TuDoCuaTui/work/tickets/F-711.5/plan.md (A3, A4, A5, split proposal 284-309)
- /home/user/TuDoCuaTui/server/photo-sweep.js
- /home/user/TuDoCuaTui/server/drive.js (81-100, 525-570)
- /home/user/TuDoCuaTui/server/ai/renderFiles.js
- /home/user/TuDoCuaTui/server/ai/renders.js
- /home/user/TuDoCuaTui/db/migrations/20261212120000_tryon_renders.sql
- /home/user/TuDoCuaTui/server/db.js (40, 101-105)
- /home/user/TuDoCuaTui/server/rls.db.test.ts (394-613)
- /home/user/TuDoCuaTui/server/db.test.ts (179)
- /home/user/TuDoCuaTui/server/scoping.test.ts (116-125)
- /home/user/TuDoCuaTui/server/README.md (105-151)
