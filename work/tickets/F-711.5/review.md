# Review: F-711.5

## Attempt 1
Verdict: PASS

Reviewed commit `fbdc210` against plan.md (slice 1 only). F-711.5.1 and F-711.5.2 are separate tickets (M-64) and were not expected here.

### Checks (run by reviewer)
DB setup: a throwaway Postgres 16.15 with scram-sha-256 auth under `/var/lib/postgresql/rev-f7115-55441`, on port 55441. Tests ran with `CI=1` (so `server/test/pg.ts` throws instead of skipping), `TEST_DATABASE_URL` set and `OPENAI_API_KEY` unset. The server was stopped and deleted afterwards.
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm typecheck`: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`).
- `pnpm test`: exit 0, `Test Files 194 passed (194)`, `Tests 2799 passed (2799)`. This matches impl-log.
- `pnpm build`: exit 0, "built in 347ms".
- The DB tests really ran. A verbose run of the 6 touched `*.db.test.ts` files gave `Test Files 6 passed`, `Tests 182 passed`, with none skipped. Every new test name below appears with a ✓.
- Flake check: `server/ai/renderRoute.db.test.ts` was run 8 times in isolation. All 8 runs gave `26 passed (26)`. "redraw replay" did not fail in any run, including the full suite run.

### Acceptance criteria
- [x] AC1: a user cannot read another user's render. Evidence: `isolation.db.test.ts` › "B GET of A's render -> 404, also with If-None-Match (never 304); no Drive media request; A gets 200" ✓, and `api.db.test.ts` › "GET render: pending row, unknown id and a deleted (replayed) id -> 404 not_found with the same body" ✓. In code, `getReadyRenderFile` (`server/ai/renders.js:156-169`) runs `withUser` read-only with `id = $1 and user_id = $2 and state = 'ready'`. The 304 is only reached after that lookup (`server/ai/renderServe.js:58-65`).
- [x] AC2: deleting an item or a photo deletes the renders that used it. All three removal paths call `deleteRendersForPhotosOn` inside the item-locked transaction, after the `item_photos` rows are gone, and delete the Drive files only after commit:
  - (a) item DELETE: `server/items.js:163-168`, with `server/api.js:299-301` deleting the files;
  - (b) photo DELETE: `server/photos.js:173-188`;
  - (c) photo replace: `server/photos.js:292-317`. On the quota-over or not-found exit the renders are kept, which is correct because no photo was removed.

  Tests (all ✓):
  - `api.db.test.ts`: the item, photo and replace cascade tests, "render Drive delete fails -> … logs render_orphan", "a pending render row is removed by the cascade";
  - `renders.db.test.ts`: the `deleteRendersForPhotosOn` test and both fence tests;
  - `renderRoute.db.test.ts`: both "photo … during the provider call" tests;
  - `rls.db.test.ts`: `removeItem` removes A's render and keeps B's.
- [x] AC3 (met at helper level per A1): account deletion removes render rows and files. Evidence: `renders.db.test.ts` › "deleteAllRendersOn removes only the caller's rows (pending and ready) and returns their Drive ids" ✓. The file side is covered by the existing `server/ai/renderFiles.test.ts:135` (`deleteRenderFiles`). As A1 says, no account deletion endpoint is expected.
- [x] AC4: `server/photo-sweep.js` does not delete render-tagged files. Evidence: `photo-sweep.db.test.ts` › "render-tagged files (app=tudo-render) are never listed … (root and user subfolder)" ✓. The test covers both layers: the `taggedFilesQuery` exact match, and the sweep's own tag check under `list-ignore-tag` (counted as `untagged 2`, no deletes). `git diff origin/main...fbdc210 -- server/photo-sweep.js server/drive.js db/ src/` is empty.
- [x] AC5: fixed image content type and `nosniff`. Evidence: `api.db.test.ts` › "GET render streams the stored bytes with fixed headers (webp and jpeg)" ✓, where Drive's `text/html` is ignored. `renderServe.test.ts` covers the `renderContentType` map and "unknown mime -> 502, no Drive call". In code, `renderContentType` uses a fixed `Object.hasOwn` table and the type is never taken from Drive.

### Focus points checked
- **completeRender fence and lock order (photos before renders).** `server/ai/renders.js:114-137` runs these steps in one write transaction:
  1. a plain select of the pending row's `photo_ids`, which takes no lock;
  2. `select … from item_photos … for key share`, then `rowCount < photo_ids.length` returns null (`photo_ids` is distinct, `renders.js:33`, so the count is exact);
  3. the existing guarded UPDATE.

  Every cascade deletes the `item_photos` rows first and only then deletes from `tryon_renders`. For `removeItem` this goes through the FK cascade of `delete from items`, which takes the same row locks.

  Interleavings:
  - **Cascade's photo delete runs first.** The fence's KEY SHARE waits on the uncommitted delete. After the commit the deleted rows are skipped and the fence returns null.
  - **Fence takes KEY SHARE first.** The cascade's delete waits. `completeRender` finishes the UPDATE and commits. The cascade's render DELETE is a new READ COMMITTED statement, so it sees the ready row and deletes it.

  Neither side holds a render lock while it waits on a photo lock, so no deadlock is possible. The redraw and abandon paths touch `tryon_renders` only. The blocked-lock interleaving is proven by "completeRender waits on an uncommitted photo delete (FOR KEY SHARE) … no deadlock" ✓ (158 ms, not settled at 150 ms).
- **Removed seams.** `listRendersByPhoto` and `deleteRender` have no remaining callers (grep). `removeItem` has one production caller (`api.js`), and it is updated.
- **Scope.** The production and test files match the plan's file list exactly. The other files in `origin/main...HEAD` are the orchestrator's plan-stage `work/` commits, not part of `fbdc210`.

### "redraw replay" ai_busy flake: pre-existing, not caused by this change
- `renderRoute.js` sends the 200 inside `runPaidCall`. After that it still runs `deleteSupersededRenders`, Drive deletes, `abandonRender`, and only then `release?.()` in `finally` (`server/ai/renderRoute.js:270-302`). The slot is acquired at line 147, before the idempotency replay. So the test's back-to-back second POST with the same key (`renderRoute.db.test.ts:344-349`) can hit `ai_busy` if it arrives before the first request's post-response cleanup releases the slot.
- This window comes from F-711.4 (`24a84b4`). `fbdc210` adds no work after the response: the two fence queries run inside `completeRender`, before the response. The test itself is unchanged.
- It did not reproduce in 9 runs here. It is a timing flake of an existing test and goes under Follow-ups.

### Issues
None.

### Rules (CLAUDE.md)
No violations found.
- R1: there is no client change.
- R2: read as `db/migrations/` + RLS, the plan's reading. There is no migration, and every query runs through `withUser` with an explicit `user_id`.
- R3: no Drive id or render id appears in a response header or in serve logs (`renderServe.test.ts` log hygiene ✓). `render_orphan` logs the render id, as the plan intends.
- R4: render files are reachable only through the owner-checked route.
- R7: the diff stays inside the plan.
- R8: the pure mapping and the helpers have tests.

### Blockers from review agents
None (the security trigger's output, if any, is added by the orchestrator).

### Nits (do not block)
- `server/ai/renderServe.js:62-69` answers 304 before it validates `mime_type`. A row with an unknown type gets a 304 on a matching ETag. This is harmless (no bytes are sent) and is already noted in impl-log.
- `server/api.js:89-90`: oxfmt wraps the `renders` match over two lines while the `photos` line above fits on one. This is cosmetic only.

### Follow-ups (out of scope)
- Fix the `redraw replay` flake. Either release the render slot before the post-response cleanup, or make the test wait for the first request's cleanup (for example, poll until a fresh `tryAcquire` succeeds) before sending the replay.
- Plan follow-ups that are still open: the A5 lease guard, the A6 `serveDriveImage` extraction, a serve-route stream cap, the `folders.resolve` typedef, the `docs/feature-list.md:131` F-104 text for the Node API, and the CLAUDE.md R2–R4 Supabase wording.
