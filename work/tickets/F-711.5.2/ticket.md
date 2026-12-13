# F-711.5.2: Render orphan sweep

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | M |
| Areas | security, db, architecture |
| Gate | plan-approval |
| Depends on | F-711.5 |
| Needs Ming | M-57 |
| Attempts | 0 |
| Created | 2026-12-12 |
| Claimed by | |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/140 |

## Goal
Remove render files that no row points to, and report renders whose source is gone, so nothing outlives its source. Proposed to land before the OpenAI shared key is set (F-711.5 A4).

## Scope reference
`docs/feature-list.md` E7 → F-711 (split of F-711.5, approved by Ming 2026-12-12, M-64); D59 (as amended). Split defined in `work/tickets/F-711.5/plan.md` → Split proposal.

## Scope
- Migration `db/migrations/<ts>_render_sweep_read.sql`: SELECT-only policy `render_sweep_read` on `tryon_renders` for `tudo.maintenance = 'render-sweep'`, manual rollback comment. No write policy, and never a policy referencing `item_photos` (it would match every row under a maintenance context).
- `server/db.js` `MAINTENANCE_TASKS` gains `"render-sweep"`; `server/drive.js` gains `renderFilesQuery(parent)` (exact `value='tudo-render'`).
- New `server/render-sweep.js` mirroring `runSweep`: dry-run default, `--apply`, `--max-delete`, `--grace-minutes` (min 30, default 60); refuse guard; re-check before each delete; logs only the render UUID; skips files whose `appProperties.userId` does not match the subfolder; reports missing-file rows and stale rows (report only, F-711.5 A3).
- Updates `server/scoping.test.ts`, `server/migrator.db.test.ts`, operations section of `server/README.md`.

## Out of scope
- Deleting stale rows (report only); per-user render cap / LRU.

## Acceptance criteria
- [x] An orphan `tudo-render` file older than grace is deleted with `--apply`; referenced, young and `tudo`-tagged files are kept (DB test).
- [x] The refuse guard and `--max-delete` stop a mass delete (test).
- [x] Dry-run deletes nothing (test).
- [x] Stale and missing rows are reported, never deleted (test).
- [x] The policy allows SELECT only: INSERT, UPDATE and DELETE fail in the maintenance context (RLS test).

## Technical notes
- High paths: `db/migrations/**`, `server/**` → plan approval.
- No user photo reaches OpenAI until Ming meets the F-711 preconditions; the OpenAI shared key stays unset.

## Test plan
- As listed in the acceptance criteria.

## Notes / answers from Ming
Plan approved 2026-12-13 (Ming, M-67): defaults A1–A12. A12 recorded as D59(2)(d).

## Handoff

### 2026-12-13 — claude — BLOCKED
- Agent calls: database-optimizer×1 opus 50k, software-architect×1 opus 58k, planner×1 opus.
- Done: consults saved; plan READY. Migration `20261213120000_render_sweep_read.sql` (SELECT-only), new `server/render-sweep.js` (mirrors photo-sweep; photo-sweep.js byte-identical), `renderFilesQuery`, `render-sweep` maintenance task, tests incl. rls/migrator/db/fake-drive updates.
- In progress / next: Ming approves the plan (M-67), then implement.
- Gotchas: migrator test `beforeCredit` must unlink the new migration; fake Drive must accept `tudo-render`.

### 2026-12-13 — claude — DONE
- Agent calls: implementer×1 opus 90k, reviewer×1 opus 90k, security-ai-generated-code-auditor×1 opus 62k (consults and planner in the BLOCKED entry).
- Done: attempt 1 PASS; security clean (4 🟢). PR https://github.com/mmlabs-online/TuDoCuaTui/pull/140 opened. M-68 added (apply migration + production dry-run = D59(2)(d)).
- In progress / next: Ming merges; then M-68.
- Gotchas: renderRoute.db.test.ts concurrency flake now fails often (3/5 full runs here, 1/5 on main); propose a BUG ticket. Board rows adjacent to PR #139's; whichever merges second may conflict on work/backlog.md.
