# Impl log — F-711.5.2

## Attempt 1 — 2026-12-13

Plan approved with defaults A1–A12 (M-67). Latest migration re-checked before creating the file: `20261212150000`.

### Files touched
| File | Required because |
|---|---|
| `db/migrations/20261213120000_render_sweep_read.sql` (new) | SELECT-only `render_sweep_read` policy (AC5) |
| `server/db.js` | `MAINTENANCE_TASKS` adds `render-sweep`; doc comment |
| `server/drive.js` | `renderFilesQuery` (exact `app=tudo-render`) |
| `server/render-sweep.js` (new) | the sweep script |
| `server/test/fake-drive.ts` | fake answers the `tudo-render` list query |
| `server/render-sweep.db.test.ts` (new) | AC1–AC4 |
| `server/render-sweep.cli.test.ts` (new) | CLI contract, grace minimum 30 |
| `server/drive.test.ts` | `renderFilesQuery` unit test |
| `server/db.test.ts` | `render-sweep` accepted task |
| `server/rls.db.test.ts` | snapshot row, "maintenance (render sweep)" describe, 0-row checks for `ai_app_keys` and `credit_grants` |
| `server/scoping.test.ts` | 3 ALLOW entries, lists include `render-sweep.js` |
| `server/migrator.db.test.ts` | count 19 -> 20, `RENDER_SWEEP` unlink in `beforeCredit` and `cp` |
| `server/README.md` | maintenance sentence, "Render sweep (F-711.5.2)" section |
| `db/migrations/README.md` | bullet for the new migration |
| `server/photo-sweep.js` | NOT touched; `git diff -- server/photo-sweep.js` is empty |

### Tests added / changed
- `render-sweep.db.test.ts` (18 tests): RLS guard; apply deletes orphan; keeps referenced (two users), young, no createdTime, tudo-tagged (list-ignore-tag), pending row + stale pending, duplicate, root-level/mismatch; re-check after late insert (ready and pending); dry-run; refuse guard; blind pool; max-delete; stale/missing reports and rows unchanged; failed delete; checkFolder/list/DB failure; output redaction; `main` wiring and unexpected error.
- `render-sweep.cli.test.ts` (5 tests), `drive.test.ts` (renderFilesQuery), `db.test.ts` (render-sweep), `rls.db.test.ts` (snapshot row + 4 new tests + 2 extra 0-row checks).
- `scoping.test.ts`, `migrator.db.test.ts` updated as planned.

### Checks (actual output summary)
Run with `TEST_DATABASE_URL` pointing at a throwaway PG16 cluster `f71152` (port 55445, scram-sha-256 over TCP, under /var/lib/postgresql); cluster stopped and dropped afterwards. `OPENAI_API_KEY` unset; no real OpenAI or Google calls.
- typecheck: exit 0
- format:check: exit 0 ("All matched files use the correct format.")
- test: exit 0, `Test Files 197 passed (197)`, `Tests 2849 passed (2849)`; no skipped tests, so the `*.db.test.ts` files ran
- build: exit 0 (`built in 562ms`)

### Out-of-plan files
None. (First test run failed on my own fixture, an `item_photos` row without `drive_file_id`; fixed in the new test file.)

### Follow-ups (noticed, not done)
- Sweep scheduling (deployment repo); `sweepKit.js` extraction (A9); `TABLE_RE` extension (A8); refuse-guard override (A2).
- A12: Ming decides whether "F-711.5.2 merged, dry-run clean" joins the D59(2)/M-57 checklist.

### Scope self-check
- Could the diff be smaller? No; each file is in the plan list.
- Not committed (orchestrator commits).
