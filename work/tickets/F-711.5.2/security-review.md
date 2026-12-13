# Security review: F-711.5.2

Agent: security-ai-generated-code-auditor (output saved verbatim by the orchestrator).

## Attempt 1

## Security review: F-711.5.2 (render orphan sweep), attempt 1

**Verdict: PASS from security. No blockers and no should-fix items.** I could only read and search files, because no Bash was available. So I did not run `git diff` or the checks myself. Two claims come from impl-log.md alone: that `server/photo-sweep.js` is byte-identical (impl-log.md:24) and that the tests pass with the DB tests running (impl-log.md:35).

### Findings

**🔴 Blockers:** none.

**🟡 Should-fix:** none.

**🟢 Notes**

1. **Grace and max-delete limits are only checked in the CLI.** `/home/user/TuDoCuaTui/server/render-sweep.js:297-307` enforces grace 30..43200 and max-delete 1..10000. But `runRenderSweep` (`render-sweep.js:46-56`) is exported and accepts any `graceMinutes` or `maxDelete`, including 0. Only `main` calls it today, so there is no risk now; this follows the photo-sweep shape. Possible defence-in-depth (follow-up, not this diff): at the top of `runRenderSweep`, `if (!(graceMinutes >= 30) || !(maxDelete >= 1)) throw new Error("bad sweep bounds")`.
2. **One more maintenance value is worth testing.** `/home/user/TuDoCuaTui/server/rls.db.test.ts:682` checks that `'other'` and `'photo-sweep'` read 0 `tryon_renders` rows. The policy uses exact equality, so `'ai-spend'` (set read-write by `withSpendMeter`, `db.js:124`) also reads nothing, but no test pins it. Adding `"ai-spend"` to that loop costs one word.
3. **Small test gap.** `/home/user/TuDoCuaTui/server/render-sweep.cli.test.ts:41-49` does not test `--max-delete 10001`. The code path is the same `intFlag` (`render-sweep.js:258-263`), so this is minor.
4. **Known limit of the refuse guard.** `render-sweep.js:181-185` treats a single matched file as proof that the database belongs to this Drive. A restored or stale database that still references one file would pass. This is the same as the photo sweep and is accepted in plan A2. The re-check before each delete (`render-sweep.js:200-209`) still protects every file that has a current row.

### What I checked

- **RLS policy.** `/home/user/TuDoCuaTui/db/migrations/20261213120000_render_sweep_read.sql:9-10` is `for select using (current_setting('tudo.maintenance', true) = 'render-sweep')`.
  - It is SELECT only, uses exact equality, has no row condition and never references `item_photos`.
  - The test snapshot pins the exact rule (`rls.db.test.ts:558-561`).
  - `withUser` clears `tudo.maintenance` to `''` (`db.js:87`), so a normal user request can never pick up this policy.
  - Tests confirm: INSERT fails with 42501, UPDATE and DELETE touch 0 rows, admin re-reads show rows unchanged, and any write through `withMaintenance` fails with 25006 (`rls.db.test.ts:645-679`). The `render-sweep` context sees 0 rows in `item_photos` and every other user table (`:625-643`).
- **`MAINTENANCE_TASKS`** (`/home/user/TuDoCuaTui/server/db.js:40`). The task name is an allowlist entry and is passed only as `$1` (`db.js:103-106`). `withMaintenance` always opens `begin read only` and blanks `app.user_id`. Every server-side use of `tudo.maintenance` goes through fixed SQL in `db.js`. Safe.
- **`renderFilesQuery`** (`/home/user/TuDoCuaTui/server/drive.js:95-98`). The folder id must match `^[A-Za-z0-9_-]{10,200}$` (`checkRoot`, `drive.js:28,74-78`), so a quote or space cannot get into the query. Subfolder ids from the Drive listing go through the same check (`render-sweep.js:97`), and a bad id stops the run with `list: FAIL`. The query matches exactly `value='tudo-render'`. `taggedFilesQuery` is unchanged. Delete ids are checked against `FILE_ID_RE` and URL-encoded (`drive.js:350-353`).
- **What the sweep can never delete** (`render-sweep.js:159-176`):
  - **User photos:** the code re-checks `app !== "tudo-render"`, so photos are kept even if Drive ignores the tag filter. Tested with `list-ignore-tag`.
  - **Files that still have rows:** files matching a row's `drive_file_id` are kept.
  - **In-flight renders:** files whose `renderId` belongs to a pending or ready row are kept. The pending row exists before the upload (`renders.js:70-74`, `renderFiles.js:54-68`).
  - **Wrong location:** root-level files are kept as `misplaced`. Files whose subfolder has no UUID `userId` (owner `"?"`) or whose `userId` tag differs from the folder's are kept as `mismatch`.
  - **Missing time or too young:** files with no `createdTime` or younger than grace are kept.
  - Folders are never listed as candidates (`mimeType !=` in the query). A file with several parents is first seen under the root, so it is kept.
- **Guards.**
  - **Refuse guard:** applies in both modes and fails the run only with `--apply` (`:181-187`).
  - **`--max-delete`:** checked before any delete; deletes nothing and exits 1 (`:188-192`).
  - **Per-file re-check:** `drive_file_id = $1 or id = $2`, with values passed as parameters (`:200-209`). Candidates always have a UUID `renderId`, so the `uuid` cast cannot fail by surprise.
  - **Dry-run:** never deletes.
- **Grace limits:** enforced in the CLI (`:297-307`). Tests reject 29, 15, `abc` and 60000 and accept 30 (`render-sweep.cli.test.ts:40-60`). See note 1.
- **Logs and output.** Lines carry only render or row UUIDs, `-`, counts and error codes (`codeOf`). They never include Drive ids, user ids, page tokens or Google error text. Config errors name the missing variables, never their values. Unexpected errors print a fixed `sweep failed`. A test checks the output against tokens, secrets, Google text, file ids, both owner ids and page tokens (`render-sweep.db.test.ts:423-453`).
- **No secrets, no real network calls.** The new code has no hardcoded credentials and no `VITE_*` change. The DB tests use `startFakeDrive` with `fake.urls`. The CLI tests stop with exit 2 before any client or pool is created. The fake Drive change only widens the tag pattern (`/home/user/TuDoCuaTui/server/test/fake-drive.ts:83`) and still filters by the parsed key and value (`:104`).
- **`server/photo-sweep.js` unchanged:** not checked myself (no Bash). The orchestrator should run `git diff --stat main -- server/photo-sweep.js` and expect empty output.

### Follow-ups (out of scope)
- Bounds check inside `runRenderSweep` (note 1), possibly as part of the planned `sweepKit.js` extraction (plan A9).
- Add `"ai-spend"` to the "other maintenance value" RLS loop (note 2).
