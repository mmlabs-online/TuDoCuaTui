## Attempt 1 — 2026-12-12
Verdict: PASS

Reviewed commit `194af63` (the F-711.1 implementation files in impl-log.md). The earlier commits on the branch (idea spec, D59, F-711 tickets, F-705 follow-up) are outside this review.

### Checks (run by reviewer)
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm typecheck`: exit 0 (both `tsc --noEmit` and `tsc -p tsconfig.server.json`).
- `pnpm test` with `TEST_DATABASE_URL` pointing at a throwaway local Postgres 16.15 (initdb `--auth=scram-sha-256`; a wrong password was confirmed to fail): exit 0, Test Files 187 passed (187), Tests 2664 passed (2664). These match impl-log.md.
- I re-ran the 7 touched or new test files with `--reporter=verbose`: Test Files 7 passed, Tests 133 passed, 0 skipped. Every `tryon_renders` case in `renders.db.test.ts`, `rls.db.test.ts`, `migrator.db.test.ts` and `photoQuota.db.test.ts` shows as passed ("real Postgres" suites), so the `*.db.test.ts` files really ran. I stopped and deleted the Postgres afterwards.
- `pnpm build`: exit 0 ("built in 442ms").

### Acceptance criteria
- [x] Migration creates the render table with RLS enabled and an owner-only policy in the same file, and no applied migration is edited. Evidence: `db/migrations/20261212120000_tryon_renders.sql:41-45` (enable, force, `owner_only` using and with check). The only file under `db/migrations/` that commit `194af63` changes is the new file (plus the README line). `server/migrator.js:117,131` adds the table to the guard. Tests passed: `migrator.db.test.ts` › "a later file that leaves tryon_renders unforced fails the guard and rolls back", plus the `schema.db.test.ts` forced and NOT NULL lists and the `rls.db.test.ts` catalog and pg_policies lists.
- [x] A user cannot read or write another user's render rows. Evidence: `rls.db.test.ts` › "tryon renders (F-711.1): B cannot select A's row; insert for A -> 42501; update/delete of A's row touch 0 rows" passed. `renders.db.test.ts` › "same cache_key for A and B: separate rows, findRender never returns the other user's row" and "completeRender on a ready row or another user's id returns null and changes nothing" passed.
- [x] `(user, cache_key)` is unique, and a second insert for the same key is rejected or returns the existing row. Evidence: `renders.db.test.ts` › "second claim ... returns the existing row (busy), no new row", "claim on a ready key returns { status: 'ready' }", "5 concurrent claims for one key -> exactly one 'claimed'" and "raw duplicate insert (admin pool) -> 23505" all passed.
- [x] Render files are written with the render tag and are not counted in `item_photos` quotas. Evidence: `renderFiles.test.ts` › "writes to the user's folder with appProperties { app: 'tudo-render', renderId, userId }" and "RENDER_TAG is 'tudo-render' ... taggedFilesQuery(root) does not match it" passed. `photoQuota.db.test.ts` › "render rows do not count toward the stored cap (F-711.1)" passed (storedMax 1, 3 ready render rows, photo PUT -> 200).
- [x] The stored size bound is enforced on write. Evidence: `server/ai/renderFiles.js:37` rejects anything over `RENDER_MAX_BYTES = 400 KiB` before `folders.resolve` or `createFile`, and `server/ai/renders.js:122` repeats the check in `completeRender`. The DB backstop is 1 MiB (`20261212120000_tryon_renders.sql:24`). Tests passed: "RENDER_MAX_BYTES + 1 -> render_too_large; folders.resolve and createFile never called", "exactly RENDER_MAX_BYTES ... is stored", "completeRender with bytes > RENDER_MAX_BYTES throws render_too_large, row stays pending" and "DB check rejects bytes above the ceiling (23514) ... contains 1048576".

Ming verification after merge (carry to the PR): the migration is applied through the normal deploy (`migrate` service). Afterwards, `\d tryon_renders` shows the table and the deploy log has no `row level security not forced` error. There is no user-visible change, and the OpenAI shared key stays unset (D59(2)).

### Issues
None.

### Scope
Every file in `194af63` is on the plan's file list. The one in-file edit outside the plan, `server/migrator.db.test.ts:255` (migration count 15 -> 16), is forced by the new migration and is justified in impl-log.md under "Out-of-plan files". The High paths changed (`db/migrations/**`, `server/**`) are exactly the ones the plan names, and Ming approved the plan (M-59). `server/drive.js`, `photos.js`, `photoQuota.js`, `photo-sweep.js`, `backup.js` and `src/**` are untouched, as planned.

### Rules (CLAUDE.md)
No violations found.
- R1: no client change.
- R2/D32: RLS is in the same migration and no applied file is edited.
- R3: no secret involved.
- R4 (Drive form): files go to `folders.resolve(userId)` with no root fallback, and reads go only through the caller's RLS row.
- R5: nothing derived is stored.
- R7: in scope.
- R8: pure logic (`checkRenderMeta`, `checkRenderBytes`) has unit tests, and the repo has DB tests.
- D48: magic-byte sniff only, no decode.

Logs carry only `renderId` and `code`, never Drive ids, cache keys or photo ids.

### Blockers from review agents
None.

### Nits (do not block)
- `server/ai/renders.js:93-101`: if the conflicting row is deleted between the `on conflict do nothing` insert and the follow-up select (for example by a concurrent `abandonRender`), `claimRender` returns `{ status: "busy", row: null }`. F-711.4 should handle `row === null` (retry or treat as busy). It may be worth noting in the JSDoc return type.
- `server/ai/renders.js:117`: `completeRender` does not check the `driveFileId` format before SQL. A bad id surfaces as a DB 23514 instead of a `RenderFileError`. This is harmless because the value always comes from Drive.
- `server/rls.db.test.ts`: the new tryon isolation case sits inside the `credit ledger (F-706.1)` describe block. A sibling block would read more clearly.
- A late `completeRender` from a holder whose lease has expired but not yet been taken over still succeeds. That is acceptable: it is the same render, and the fence only matters after a takeover.

### Follow-ups (out of scope)
- F-711.4: add `render` to `credit_ops.kind` and the 13-credit price in a new migration. Handle `claimRender` returning `row: null`.
- F-711.5: an orphan `tudo-render` file sweep (needs a maintenance read policy) and the sweep-exclusion test.
- CLAUDE.md R2-R4 and the risk tiers still describe Supabase (`supabase/migrations/`, anon key, `wardrobe` bucket). Needs a doc fix (Ming / kit).
- Test environment: the DB tests need password (scram) auth, not trust, because of `migrate.cli.test.ts`. Worth a line in the test docs.
