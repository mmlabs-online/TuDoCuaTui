Status: READY

> The gate is plan-approval (High path `server/**`). Ming must approve this plan **and** assumptions A1 to A7 together in one
> round. A1 (AC3 met at helper level), A2 (new split F-711.5.1) and A4 (sweep moved to F-711.5.2) change the ticket's
> scope. They are listed as assumptions with proposed defaults rather than blocking questions, because the gate already
> asks Ming to decide.

# Plan: F-711.5, serve renders and clean them up (slice 1 of 3)

## Scope summary
- `docs/feature-list.md:358`: "**F-711.5 Serving and lifecycle:** authenticated render read; a render is deleted when any
  item or photo in its key is removed; account deletion (F-104) covers renders; a photo-sweep exclusion test."
- `docs/feature-list.md:371` (F-711 AC): "Render files do not count in `item_photos` quotas, and **`server/photo-sweep.js`
  leaves them alone** (test)."
- `docs/feature-list.md:363` (F-711 AC): "Cache key = the sorted set of garment photo ids (immutable: a replace always
  makes a new id; D59(4) as amended by M-60) … Renders are never shared across users."
- `work/decisions.md` D59(4), binding as amended: "Cache key = … (amended 2026-12-12, M-60: the immutable garment photo
  ids instead …) … per user, never shared across users (RLS). … Renders live in the user's own Drive folder under the tag
  `app=tudo-render`, outside `item_photos` quotas, untouched by the photo sweep, stored compressed with no server
  re-encode (D48), and deleted when an item or photo in their key is removed."
- D32 (RLS, owner only), D34 (304 only after the owner check, the photo route precedent).
- The ticket's scope bullets, quoted: "Authenticated `GET` for render bytes: owner check, fixed content type, `nosniff`,
  same pattern as the photo route." / "Delete renders whose key contains a removed item or photo (row first, Drive best
  effort, orphan sweep for render-tagged files without a row)." / "Account deletion (F-104) removes renders." /
  "Photo-sweep exclusion test: `server/photo-sweep.js` leaves render files alone."

**Scope conflicts (flagged; see Assumptions):**
1. **AC3 account deletion.** F-104 has no server implementation: no route and no helper. `docs/feature-list.md:131`
   is stale ("Edge Function removes the storage folder `{uid}/` …", which describes Supabase). F-104 is P2/M3 and is not on
   the board. AC3 cannot be met literally unless F-104 is built, which is far larger than an M ticket. Proposed: A1.
2. **Photo replace is a third removal path the ticket does not name.** `PUT /api/items/:id/photo` deletes every old
   `item_photos` row of the item (`server/photos.js:280-285`) before it inserts the new one. Under M-60 the old photo id
   is in the render key, so D59(4) requires the renders to be deleted. The feature list wording ("a photo … is removed")
   covers this path, so this plan includes it. This is not a scope addition.
3. **The pre-tap cost lookup and the `creditsRoute` costs/cap flag have no owner.** F-711.6 needs them (its AC2: "The
   cost shown before the tap matches the server (13 new, 0 cached)"; the F-711.2 review follow-up assigned
   "`outfit_render` in `creditsRoute` costs and the cap flag" to it). But F-711.6 lists "Out of scope: Server changes
   (F-711.1–F-711.5)". Neither the F-711.5 ticket nor the feature-list line 358 contains them. Proposed: A2 (new
   split F-711.5.1).

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | A user cannot read another user's render (test). | `server/isolation.db.test.ts` › "B GET of A's render -> 404, also with If-None-Match (never 304); no Drive media request"; `server/api.db.test.ts` › "GET render: pending row, unknown id and a deleted (replayed) id -> 404 not_found with the same body". |
| 2 | Deleting an item or a photo deletes the renders that used it (test). | `server/api.db.test.ts` › the three cascade tests (item DELETE, photo DELETE, photo replace PUT), "render Drive delete fails -> still 204/200, logs render_orphan" and "a pending render row is removed by the cascade"; `server/ai/renders.db.test.ts` › `deleteRendersForPhotosOn` tests and the `completeRender` photo fence tests (sequential and the blocked-lock interleaving); `server/ai/renderRoute.db.test.ts` › "photo deleted during the provider call …" (two tests). |
| 3 | Account deletion removes render rows and files (test). **Met at helper level per A1.** | `server/ai/renders.db.test.ts` › "deleteAllRendersOn removes only the caller's rows (pending and ready) and returns their Drive ids"; `server/ai/renderFiles.test.ts` (existing `deleteRenderFiles` coverage) for the file side. No account deletion endpoint exists, and the reviewer must not expect one. |
| 4 | `server/photo-sweep.js` does not delete render-tagged files (test). | `server/photo-sweep.db.test.ts` › "render-tagged files (app=tudo-render) are never listed by taggedFilesQuery and never deleted, even when the listing ignores the tag (root and user subfolder)". `git diff main -- server/photo-sweep.js` is empty. |
| 5 | Responses carry a fixed image content type and `X-Content-Type-Options: nosniff`. | `server/api.db.test.ts` › "GET render streams the stored bytes with fixed headers (webp and jpeg)" asserts the exact `content-type` from the row's `mime_type`, never Drive's, plus `x-content-type-options: nosniff`, CSP, `cache-control`, CORP, `content-disposition` and the ETag. `server/ai/renderServe.test.ts` › "renderContentType maps only image/webp and image/jpeg"; "unknown mime_type in the row -> 502, never echoed". |

Checks: `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`. They must all be green. The DB tests need the
local Postgres the existing `*.db.test.ts` files use.

## Ming verification after merge
None. No real render can exist until the F-711 preconditions in D59(2) are met (the OpenAI shared key stays unset), and the
first visible use is F-711.6. The decisions in A1 to A7 are made in the plan round, not after the merge.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/renderServe.js` (new) | `serveRender(req, res, { pool, userId, drive, renderId, id, log, deadlineMs = 30_000 })` copied from `servePhoto` (`server/photos.js:304-393`): own `RENDER_HEADERS` constant (the `PHOTO_HEADERS` set minus the type), ETag `"<renderId>"`, 304 only after the owner lookup, 30 s `AbortController` aborted on `res.close`, `pipeline(..., { signal })`. Also exports pure `renderContentType(mime)`, which returns the type for `image/webp` / `image/jpeg` and `null` for anything else. Logs `render_read_failed` with the code only. | AC1, AC5 (A6: duplicate rather than extract) | yes (`server/**`) |
| `server/ai/renders.js` | Add `getReadyRenderFile(pool, userId, renderId)` (read-only `withUser`: `select drive_file_id, mime_type from tryon_renders where id = $1 and user_id = $2 and state = 'ready'`). Add in-transaction helpers `deleteRendersForPhotosOn(client, userId, photoIds)` and `deleteAllRendersOn(client, userId)`. Add the photo fence to `completeRender` (lines 105-120). Remove the unused seams `listRendersByPhoto` / `deleteRender` (lines 133-157). Update the header comment (lines 4-6) with the lock order. | AC1, AC2, AC3 | yes |
| `server/items.js` | `removeItem` (lines 142-163): after `delete from items`, call `deleteRendersForPhotosOn(client, userId, photos.map(p => p.id))`; return `{ photos, renders }`. Update the JSDoc. | AC2 (path a) | yes |
| `server/photos.js` | Photo DELETE (lines 166-180): call the helper with `old` ids inside `withLockedItem`, then `deleteRenderFiles` after commit. Photo replace (lines 262-299): call the helper right after the old-row delete (line 285) inside the same callback, then `deleteRenderFiles` after commit next to line 299. No change to `servePhoto`. | AC2 (paths b, c) | yes |
| `server/api.js` | `match`: add `parts.length === 4 && a === "renders" && b` → `{ route: "/api/renders/:id", allow: "GET" }`. Dispatch to `serveRender` after the existing UUID check of `parts[3]` (lines 228-231), next to `/api/photos/:id`. Item DELETE (lines 284-289): destructure `{ photos, renders }` and call `deleteRenderFiles(drive, renders, log)` after `deleteDriveFiles`. | AC1, AC2 | yes |
| `server/README.md` | Add `GET /api/renders/:id` to the route list (line 54). One sentence: item/photo removal deletes the renders that used the photo (row in the same transaction, Drive best effort, `render_orphan` log). | Docs for the new route | yes (`server/**`) |
| `server/ai/renderServe.test.ts` (new) | Unit tests with `fakePool` / fake res, modelled on `server/photos.test.ts:1-80`. | AC5, deadline | yes |
| `server/api.db.test.ts` | Render GET tests and cascade tests (see Tests). Render rows are seeded through the admin pool and render files through `fake.files` with `appProperties { app: "tudo-render", renderId, userId }`. | AC1, AC2, AC5 | yes |
| `server/isolation.db.test.ts` | Cross-user GET test, next to the photo one (lines 208-220). | AC1 | yes |
| `server/ai/renders.db.test.ts` | New helper tests and fence tests. Replace the `listRendersByPhoto`/`deleteRender` test (lines 195-209). The fence makes `completeRender` require live `item_photos` rows, so the outer `beforeEach` (line 79) must also seed one `OWNER_A` item with photos `ID(1)`..`ID(4)` (`on conflict do nothing`, re-seeded every test because the inner block runs `truncate items cascade`, line 279). | AC2, AC3; keeps the existing tests valid | yes |
| `server/ai/renderRoute.db.test.ts` | Two route tests that use the existing `respond` hook (the pattern at lines 539-553). | AC2 (race) | yes |
| `server/rls.db.test.ts` | Lines 204-205: adapt to `removeItem` returning `{ photos, renders }`. | Signature change | yes |
| `server/photo-sweep.db.test.ts` | Exclusion test, using the existing `list-ignore-tag` fake mode (pattern at lines 177-196). | AC4 | yes |

Not touched: `server/photo-sweep.js`, `server/drive.js`, `server/db.js`, `db/migrations/**`, `server/ai/renderRoute.js`,
`server/ai/creditsRoute.js`, `src/**`.

## Data model / migration
None in this slice. No schema change. The existing GIN index `tryon_renders_photo_ids`
(`db/migrations/20261212120000_tryon_renders.sql:39`, default `array_ops`) serves `photo_ids && $2::uuid[]`. The
maintenance policy for the orphan sweep moves to F-711.5.2 (A4).

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/renders/:id` | `:id` must be a UUID (otherwise 400 `invalid_input` `{field:"id", reason:"idInvalid"}`, from the existing router check). Optional `If-None-Match`. | 200: the image bytes. `Content-Type` comes from the row's `mime_type` through the fixed table (`image/webp` or `image/jpeg`), never from Drive. Headers: `Cache-Control: private, no-cache`, `Content-Security-Policy: default-src 'none'; sandbox`, `Content-Disposition: inline`, `Cross-Origin-Resource-Policy: same-origin`, `ETag: "<id>"`, `Content-Length` when Drive gives one. `X-Content-Type-Options: nosniff` comes from `server/http.js:25`. 304: same headers minus the type, only after the owner lookup. | 200, 304; 404 `not_found` (missing, pending, another user's, or deleted: one identical body); 503 `photos_unavailable` (Drive off or Drive config error); 503 `db_unavailable`; 502 `photo_fetch_failed` (Drive error, or a `mime_type` outside the table); 405 with `Allow: GET`. | Signed-in user; owner only, through `withUser` RLS plus `user_id = $2`. |
| DELETE | `/api/items/:id` | unchanged | unchanged (204) | unchanged | unchanged. Now also deletes that user's renders containing any of the item's photo ids. |
| DELETE | `/api/items/:id/photo?photo=<id>` | unchanged | unchanged (204) | unchanged | unchanged. Also deletes renders containing that photo id. |
| PUT | `/api/items/:id/photo` | unchanged | unchanged (200 `{item}`) | unchanged | unchanged. Also deletes renders containing any replaced photo id. |

The error codes reuse the photo route's codes, so `src/data/apiErrors.ts` needs no change. The client shows renders through
`<img src>` (F-711.6), so the codes are not shown to the user.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/renderServe.test.ts` › "renderContentType maps only image/webp and image/jpeg; text/html, image/png, '' and undefined -> null" | AC5 pure mapping (R8) |
| `server/ai/renderServe.test.ts` › "unknown mime_type in the row -> 502 photo_fetch_failed, no Drive call, body never contains the value" | AC5 |
| `server/ai/renderServe.test.ts` › "aborts the getMedia signal after the deadline" / "… when the client disconnects mid-stream" (copies of `photos.test.ts:54-78`) | Deadline (F-711.4 security follow-up) |
| `server/ai/renderServe.test.ts` › "logs carry no render id or Drive id" | Log hygiene |
| `server/api.db.test.ts` › "GET render streams the stored bytes with fixed headers (webp and jpeg)": the fake Drive file's `meta.mimeType` is set to `text/html` and the response type must still equal the row's; asserts `nosniff`, CSP, `cache-control`, CORP, disposition, ETag; no Drive id in headers or logs | AC5 |
| `server/api.db.test.ts` › "GET render: pending row, unknown id and a deleted (replayed) id -> 404 not_found with the same body; no Drive media request" | AC1, F9 replay |
| `server/api.db.test.ts` › "GET render: If-None-Match -> 304 for the owner, no Drive media request; Drive not found -> 404; Drive off -> 503 photos_unavailable; POST -> 405 Allow: GET; bad uuid -> 400" | AC1, routing |
| `server/isolation.db.test.ts` › "B GET of A's render -> 404, also with If-None-Match (never 304); no Drive media request; A gets 200" | AC1 |
| `server/api.db.test.ts` › "DELETE item deletes the renders that used its photo (row and Drive file); A's render of another outfit and B's render stay" | AC2 (a) |
| `server/api.db.test.ts` › "DELETE photo deletes the renders containing that photo id only; a stale photo id deletes no render" | AC2 (b) |
| `server/api.db.test.ts` › "photo replace (PUT) deletes the renders of the replaced photo; the new photo id has none" | AC2 (c) |
| `server/api.db.test.ts` › "render Drive delete fails -> DELETE still 204 (PUT still 200), row gone, logs render_orphan with the render id and code only" | AC2, best effort |
| `server/api.db.test.ts` › "a pending render row is removed by the cascade" | AC2, F4 fence by id |
| `server/ai/renders.db.test.ts` › "deleteRendersForPhotosOn: deletes pending and ready rows overlapping the ids, only for that user; empty array -> [] with no query; returns id and drive_file_id" | AC2 helper |
| `server/ai/renders.db.test.ts` › "deleteAllRendersOn removes only the caller's rows (pending and ready) and returns their Drive ids" | AC3 (A1) |
| `server/ai/renders.db.test.ts` › "completeRender returns null and leaves no ready row when a photo in photo_ids was deleted before it (sequential)" | AC2, A13 race |
| `server/ai/renders.db.test.ts` › "completeRender waits on an uncommitted photo delete (FOR KEY SHARE) and returns null after it commits; no deadlock". An admin client holds `begin; delete from item_photos where id = ID(1)` open; `completeRender` must not resolve within about 150 ms; then commit; it resolves null. | AC2, lock order |
| `server/ai/renders.db.test.ts` › "completeRender succeeds when all photos exist" (the existing tests now pass with the seeded photos) | Regression |
| `server/ai/renderRoute.db.test.ts` › "photo deleted through the API during the provider call -> pending row removed by the cascade, 502 provider_unavailable, new Drive file deleted, credits refunded" | AC2 end to end |
| `server/ai/renderRoute.db.test.ts` › "photo row removed outside the app during the provider call (pending row left) -> completeRender fence returns null, 502, file deleted, refunded, no pending row left" | AC2, window between load and claim |
| `server/rls.db.test.ts` › existing "FK actions under RLS …" adapted to `{ photos, renders }` | Signature |
| `server/photo-sweep.db.test.ts` › "render-tagged files (app=tudo-render) are never listed by taggedFilesQuery and never deleted, even when the listing ignores the tag (root and user subfolder)". Asserts that `taggedFilesQuery(root)` contains `value='tudo' }` and not `tudo-render`; that with `--apply` and no row, older than grace, there is no `deleteFile` call; and that in `list-ignore-tag` mode they count as `untagged`. | AC4 |

## Approach
1. **Helpers in `server/ai/renders.js`.**
   - `deleteRendersForPhotosOn(client, userId, photoIds)`: if `photoIds.length === 0`, return `[]`. Otherwise
     `delete from tryon_renders where user_id = $1 and photo_ids && $2::uuid[] returning id, drive_file_id`. No state
     filter: pending rows are deleted too, so a later `completeRender` finds no row (id fence).
   - `deleteAllRendersOn(client, userId)`: `delete from tryon_renders where user_id = $1 returning id, drive_file_id`.
     The JSDoc says that F-104 calls it inside its own transaction, then calls `deleteRenderFiles`.
   - `getReadyRenderFile` as listed in Files.
   - Remove `listRendersByPhoto` and `deleteRender`, and their test.
2. **Photo fence in `completeRender`.** Inside its existing `withUser` write transaction:
   - (a) `select photo_ids from tryon_renders where id = $1 and user_id = $2 and state = 'pending'`. This takes no lock.
     If there is no row, return null.
   - (b) `select id from item_photos where user_id = $1 and id = any($2::uuid[]) for key share`. If `rowCount`
     is less than `photo_ids.length`, return null.
   - (c) Run the existing UPDATE.

   Lock order is **item_photos before tryon_renders** in both this function and every cascade. Write a comment at both
   sites. The cascade order (items lock → item_photos delete → tryon_renders delete) means a concurrent delete either
   commits first (the fence sees fewer rows) or waits for the fence's transaction (then its render delete, a new
   READ COMMITTED statement, sees the now-ready row and deletes it). `FOR KEY SHARE` under the `owner_only` FOR ALL policy
   works for the owning user, because the policy's USING clause applies.
3. **Three cascade paths.** Each calls the helper inside the existing transaction, **after** the `item_photos` rows are
   deleted, and deletes the Drive files after commit with `deleteRenderFiles` (best effort, logs `render_orphan`).
   - (a) `removeItem` returns `{ photos, renders }`; `api.js` deletes both sets of files.
   - (b) Photo DELETE.
   - (c) Photo replace.

   On a rollback the renders stay with their photos (row first, D59(4)).
4. **Serve route.**
   - `renderServe.js` and the router entry as in API contract.
   - Drive ids come only from the RLS row (F-711.1 security follow-up). The type is never taken from Drive.
   - Pending, missing, foreign and deleted ids all return the same 404 body.
   - `private, no-cache` stays (not `immutable`), so a deleted render or a shared browser always re-checks.
5. **Photo-sweep exclusion test.** Test only. `photo-sweep.js` is unchanged. Exclusion already holds in two layers:
   `drive.js:87` matches exactly, and `photo-sweep.js:120` checks the tag.
6. Run every check. Write the impl-log with the lock-order note and the follow-ups listed under Assumptions.

CLAUDE.md rules:
- R1: no client change.
- R2: read as `db/migrations/` + RLS; no migration in this slice; every query runs through `withUser` with `user_id`.
- R3: nothing secret reaches the client; no Drive id in a response or log.
- R4: read as per-user Drive folders and render ids; files are reachable only through the owner-checked route.
- R5: not affected.
- R7: the lookup, sweep and lease guard are excluded, see A2, A4 and A5.
- R8: the pure mapping and the helpers have tests.
- R9: not applicable; there is no UI.

The CLAUDE.md R2–R4 text still describes Supabase (F-711.1 security follow-up). The reviewer applies these rules in the
sense above.

## Specialist input used
`consult-software-architect.md`:
- **Adopted:**
  - F1/R1 (serve route, shape and tests) with the module `server/ai/renderServe.js`.
  - F2/R2 (all three removal paths, in-transaction helper, no state filter, drop the unused seams).
  - F3.
  - F4/R3 (fence in `completeRender`, lock order and the deadlock test).
  - F6/R5 (exclusion test, no change to `photo-sweep.js`).
  - F7/R6 (AC3 helper level, see A1).
  - F9 (replay → 404 test).
  - Risks: deadlock, missed replace path, mass delete, size.
- **Deferred to new splits:**
  - R4 orphan sweep and its migration go to F-711.5.2 (A4). F5's trap ("no maintenance DELETE policy that references
    `item_photos`") is copied into that ticket.
  - R7 lookup and `creditsRoute` costs/cap go to F-711.5.1 (A2).
- **Not adopted now (follow-ups):**
  - The optional `claim_expires_at > now()` guard (A5).
  - The `serveDriveImage` extraction (A6).
  - The optional `RENDER_DB_MAX_BYTES` stream cap on the serve route. The photo route has none; follow-up.
  - Widening the `folders.resolve` typedef (`renderRoute.js:243`); follow-up.

## Assumptions
Each assumption has a proposed default. Ming approves them all in the plan round, or changes one.

- **A1. AC3 is met at helper level (consult open question 1).** Default: F-711.5 ships `deleteAllRendersOn(client, userId)`
  plus its DB test. The file side is the existing `deleteRenderFiles`. Render files also live in the user's own Drive
  subfolder (`storeRenderFile` → `folders.resolve`), so a future F-104 that removes that folder covers them too. AC3 reads
  as "the helper F-104 will call removes render rows and returns their files (test)".
  - Follow-up (orchestrator to record, a Ming item): rewrite `docs/feature-list.md:131` F-104 for the Node API, so that it
    deletes the user's Drive subfolder, the DB rows including `tryon_renders` (through `deleteAllRendersOn`), then signs
    out; the feature list is a scope source and this plan does not edit it.
  - Alternative: move AC3 to F-104 entirely, and drop the helper here.
- **A2. The pre-tap lookup and `creditsRoute` costs/cap go to a new split, F-711.5.1 (consult open question 2).** Default:
  not in this ticket. F-711.6 then depends on F-711.5 **and** F-711.5.1, so it does not need a re-gate. Description under
  Split proposal. Alternative: add it to F-711.5, which pushes this ticket well past M (consult risk "500+ production
  lines").
- **A3. Stale rows are report-only in the render sweep (consult open question 3).** Default: report only. With the
  A13 fence (step 2) a stale ready row can only come from data before the fence or from a fence bug. Deletion, if Ming ever
  wants it, goes through `withUser(row.user_id, …)` plus the A1/R2 helper, never a maintenance DELETE policy. This lives in
  F-711.5.2.
- **A4. The orphan sweep becomes a new `server/render-sweep.js`, split out as F-711.5.2 (consult open question 4).**
  Default: split it out with its migration. The ticket's scope bullet names the sweep, but no AC requires it. Moving it
  out keeps a migration and a new script out of this PR. `photo-sweep.js` stays untouched, so the AC4 exclusion test
  means something. Until F-711.5.2 lands, orphaned `tudo-render` files (a `createFile` timeout, a failed best-effort
  delete) just wait. That only becomes real once the OpenAI key is set. Proposed: F-711.5.2 lands before Ming sets the
  OpenAI shared key (Ming decides whether to add that to the D59(2) checklist).
- **A5. No `claim_expires_at > now()` guard in `completeRender` (consult open question 5).** Default: leave it as a
  follow-up (F-711.4 security note "RENDER_STORE_BUDGET_MS not enforced"). The guard is outside every AC. A reclaim already
  gets a new id that fences the stale holder. Without a competitor, completing an expired lease gives the user the render
  they paid for, while the guard would turn that into a refund after the provider has charged. Alternative: add the
  one-line guard plus a test.
- **A6. Duplicate the serve helper; do not extract it (consult open question 6).** Default: copy about 40 lines into
  `renderServe.js`. `servePhoto` and `PHOTO_HEADERS` stay unchanged, because `photos.js` is already a hotspot in this
  diff. Follow-up: extract `serveDriveImage` and use it in both, covered by the existing photo header tests
  (`api.db.test.ts:688-717`, `photos.test.ts:54-78`).
- **A7. Other defaults.**
  - Route path `/api/renders/:id`: 4 parts, so it gets the router's UUID check for free.
  - Error codes reuse the photo route's codes, so `src/data/apiErrors.ts` needs no change.
  - Archiving an item (status change) is not a removal: renders stay.
  - Only item delete, photo delete and photo replace remove photos. `backup.js:4` restore never deletes; `photo-relocate.js`
    only reads.
- **Hotspots:**
  - No other ticket is `IN_PROGRESS`, `REVIEW` or `DONE` (board, 2026-12-12).
  - F-711.5.1 (if approved) edits `server/api.js` (router) and `server/ai/renderRoute.js`. If it runs before this ticket
    merges, expect a rebase on `api.js`.
  - F-711.5.2 edits `server/db.js`, `server/drive.js`, `server/scoping.test.ts` and `server/migrator.db.test.ts` (count
    19 → 20, line 255), none of which this slice touches.
- **Size:** this slice is about 180 production lines plus about 450 test lines, mostly fixtures. That fits one
  implement/review cycle. If Ming prefers smaller PRs, the serve route (AC1, AC5) and the cascade (AC2–AC4) could split
  further. This plan does not propose that.
- **Follow-ups (not in this diff):**
  - The A5 guard and the A6 extraction.
  - A serve-route stream cap.
  - The `folders.resolve` typedef.
  - A per-user render cap / LRU (out of scope in the ticket; the GIN `&&` delete cost is bounded by renders per user).
  - CLAUDE.md R2–R4 Supabase wording.
  - F-711.6 notes: re-query the lookup when the serve route answers 404 for a replayed `renderId`; do not infer the charge
    from a replay's `cached` flag; rate-limit quota spent on non-drawing results.

## Blocking questions
None. The scope decisions are A1, A2 and A4, with defaults, and are made in the mandatory plan-approval round.

## Split proposal
F-711.5 becomes three tickets. This plan covers **slice 1 only**. The orchestrator creates the other two only if Ming
approves.

1. **F-711.5: Serve renders and clean them up (this plan).** `GET /api/renders/:id`, the cascade in all three removal
   paths, the `completeRender` photo fence, the `deleteAllRendersOn` helper (AC3 per A1) and the photo-sweep exclusion
   test. AC1–AC5 as above. High (`server/**`), no migration.

2. **F-711.5.1 (new): Render cost lookup and try-on credit flags.**
   - Fields: P1 · S/M · Areas: security, architecture, data · Gate: plan-approval (High, `server/**`) · Depends on:
     F-711.4 · Needs Ming: M-57.
   - Scope:
     - `GET /api/ai/render?items=<uuid,…>&character=<slug>`: add `GET` to the `allow` of the existing `/api/ai/render`
       match. Read-only: no slot, limiter, Idempotency-Key, Drive or provider call. Parsed with the `parseRenderBody`
       rules (1–5 UUIDs, deduped and lowercased; allow-listed character).
     - Response 200: `{ renderId: string|null, stale: boolean, cost: number, notShown: string[] }`. `cost` is 0 when a ready
       render exists or no garment is left; otherwise it is the `outfit_render` price constant (`server/ai/creditMath.js`),
       never a literal.
     - Errors: 404 when an item is missing or foreign; 409 `not_configured` when there is no character.
     - One shared `resolveRender(pool, userId, itemIds, characterId)` (`loadRenderSources` → `planGarments` → cache key
       inputs → `findLatestRender`), used by both POST (`renderRoute.js:113-143`) and GET, so the shown cost matches the
       server by construction.
     - `GET /api/ai/credits` adds `costs.outfit_render` and an image-provider status (shared OpenAI key present, and the
       app-wide cap reached for `SHARED_IMAGE`). The exact field names are set at its PLAN. The change is additive, so
       existing clients are unaffected (F-711.2 review follow-up).
   - AC:
     - The lookup's cost equals what POST would charge for the same items and character (13 for a new render, 0 when
       cached or when no garment is left) (DB test).
     - The lookup makes no provider, Drive, limiter or credit call (test).
     - B gets 404 for A's items.
     - `/api/ai/credits` returns `costs.outfit_render === 13` and the image key/cap flags (test).
   - F-711.6 then depends on F-711.5 and F-711.5.1, and its "no server changes" scope holds.

3. **F-711.5.2 (new): Render orphan sweep.**
   - Fields: P1 · M · Areas: security, db, architecture · Gate: plan-approval (High: `db/migrations/**`, `server/**`) ·
     Depends on: F-711.5 · Needs Ming: M-57. Proposed to land before the OpenAI shared key is set (A4).
   - Scope:
     - Migration `db/migrations/<ts>_render_sweep_read.sql`: SELECT-only policy `render_sweep_read` on `tryon_renders` for
       `current_setting('tudo.maintenance', true) = 'render-sweep'`, with a manual rollback comment. **No write policy**,
       and never a policy that references `item_photos` (consult F5 trap: under a maintenance context it would match every
       row).
     - `server/db.js` `MAINTENANCE_TASKS` gains `"render-sweep"`.
     - `server/drive.js` gains `renderFilesQuery(parent)`, an exact `value='tudo-render'` match.
     - New `server/render-sweep.js`, mirroring `runSweep`:
       - dry-run by default; `--apply`, `--max-delete`, and `--grace-minutes` (minimum 30, default 60);
       - the "refusing: no listed file is referenced" guard, and a re-check of `tryon_renders` before each delete;
       - logs only the UUID from `appProperties.renderId`; skips files whose `appProperties.userId` does not match the
         subfolder's user;
       - reports ready rows whose Drive file is missing, and report-only stale ready rows whose photo is gone (A3; reads
         `item_photos` through the `"photo-sweep"` task, the `photo-relocate.js` precedent).
     - Updates `server/scoping.test.ts` (allow-list and `withMaintenance` callers), `server/migrator.db.test.ts` (migration
       count) and the operations section of `server/README.md`.
   - AC:
     - An orphan `tudo-render` file older than grace is deleted with `--apply`; referenced, young and `tudo`-tagged files
       are kept (DB test).
     - The refuse guard and `--max-delete` stop a mass delete (test).
     - Dry-run deletes nothing.
     - Stale and missing rows are reported, never deleted.
     - The policy allows SELECT only (an RLS test proves that INSERT, UPDATE and DELETE fail in the maintenance context).
