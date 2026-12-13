## Attempt 1 — 2026-12-12 (slice 1 only; F-711.5.1 and F-711.5.2 not built)

### Files touched
| File | Required because |
|---|---|
| `server/ai/renderServe.js` (new) | `serveRender` + `renderContentType` (AC1, AC5); copy of `servePhoto` (A6) |
| `server/ai/renders.js` | `getReadyRenderFile`, `deleteRendersForPhotosOn`, `deleteAllRendersOn`, photo fence in `completeRender` (FOR KEY SHARE on item_photos, then update); removed unused `listRendersByPhoto` / `deleteRender`; lock order in the header comment |
| `server/items.js` | `removeItem` deletes the renders after the cascade and returns `{ photos, renders }` |
| `server/photos.js` | Photo DELETE and photo replace call the helper in the item-locked transaction, then `deleteRenderFiles` after commit |
| `server/api.js` | Route `/api/renders/:id` (GET) + dispatch; item DELETE deletes render files |
| `server/README.md` | Route list entry |
| `server/ai/renderServe.test.ts` (new), `server/api.db.test.ts`, `server/isolation.db.test.ts`, `server/ai/renders.db.test.ts`, `server/ai/renderRoute.db.test.ts`, `server/rls.db.test.ts`, `server/photo-sweep.db.test.ts` | Tests listed in the plan; rls test adapted to `{ photos, renders }` |

Lock order item_photos -> tryon_renders: `completeRender` key-shares the photo rows before updating the render; all three cascades delete the photo rows first, then call `deleteRendersForPhotosOn`. Comments at both sites. `server/photo-sweep.js` is unchanged (empty diff).

### Tests added / changed
- `renderServe.test.ts`: content-type map, unknown mime -> 502 with no Drive call, deadline abort, disconnect abort, log hygiene.
- `api.db.test.ts`: GET render headers (webp, jpeg; Drive's text/html ignored), pending/unknown/deleted -> identical 404, 304 / Drive-off 503 / 405 / 400 / Drive-gone 404, cascades for item DELETE, photo DELETE (stale id deletes nothing), photo replace, render Drive delete failure -> `render_orphan`, pending row cascaded.
- `isolation.db.test.ts`: B GET of A's render -> 404 (also with If-None-Match), A 200.
- `renders.db.test.ts`: real photos ID(1)..ID(4) seeded in the outer beforeEach; helper tests, `deleteAllRendersOn`, fence sequential, fence blocked-lock interleaving (no deadlock); old `listRendersByPhoto`/`deleteRender` test removed.
- `renderRoute.db.test.ts`: photo deleted via API during provider call; photo row removed outside the app (pending row left).
- `rls.db.test.ts`: `removeItem` result adapted; also asserts A's seeded render is deleted and B's stays.
- `photo-sweep.db.test.ts`: render-tagged files kept (root and subfolder), also with `list-ignore-tag` (counted `untagged`).

### Checks (actual output summary)
Run with a throwaway local Postgres 16.15 (scram-sha-256, port 54329, under /var/lib/postgresql); stopped and deleted afterwards.
- typecheck: `tsc --noEmit && tsc -p tsconfig.server.json` exit 0.
- format:check: "All matched files use the correct format."
- test: `Test Files 194 passed (194)`, `Tests 2799 passed (2799)`; `*.db.test.ts` files confirmed running (7 DB files re-run: 189 passed, 0 skipped).
- build: `built in 457ms`.
- Note: one full run had `redraw replay: same Idempotency-Key twice` fail with `ai_busy` (renderRoute.db.test.ts:350); it passed in 3 isolated runs and in the next full run. Looks like a timing flake of that test's cleanup poll under load; the same test was not changed.

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- The `ai_busy` flake above (the test posts the replay right after the first request without waiting for cleanup).
- Plan follow-ups unchanged: A5 guard, A6 extraction, serve-route stream cap, `folders.resolve` typedef, F-104 text in `docs/feature-list.md:131`.
- 304 is answered before the `mime_type` check in `serveRender` (an unknown mime row gets 304 on a matching ETag); harmless, mime only matters when bytes are sent.

### Scope self-check
- Could the diff be smaller? No; every file is in the plan's list.
- Diff size: about +510 / -44 lines including the new files (tracked diff: 467 insertions, 44 deletions, plus two new files).
