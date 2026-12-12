# Consult: software-architect, F-711.5.1

Orchestrator note (2026-12-12): F-711.5.1 was split out of F-711.5 at Ming's approval (M-64). The architecture consult for this scope is the F-711.5 consult below, sections F8, F9 and R7 (pre-tap cost lookup, creditsRoute costs and image cap/key flag). It is reused verbatim instead of a second consult.


## Findings

**F1. The photo route is the template.** `servePhoto` (`server/photos.js:304-393`) works like this:
- A `withUser` read-only lookup that returns 404 on a miss.
- Fixed headers in `PHOTO_HEADERS`: `private, no-cache`, CSP `default-src 'none'; sandbox`, `inline`, CORP `same-origin`.
- `ETag "<id>"`, and a 304 only after the owner check (D34).
- A 30 s `AbortController` deadline, aborted on `res.close`. Drive errors map as `drive_not_found` → 404, config errors → 503 `photos_unavailable`, anything else → 502.
- `nosniff` is already global (`server/http.js:25`, tested in `app.test.ts:127`). The render route only needs a test that asserts it.
- The router (`server/api.js:83-86, 228-231`) checks `parts[3]` as a UUID. A route `/api/renders/:id` (4 parts, GET) gets that check for free.

**F2. There are three photo-removal paths, not two.** All run inside `withUser` transactions, with Drive deletes after commit:
- (a) `removeItem` (`server/items.js:148-163`, called from `api.js:284-289`). It locks the item, selects its photos, then deletes the item; `item_photos` goes by FK cascade.
- (b) Photo DELETE (`photos.js:166-180`, inside `withLockedItem`).
- (c) **Photo replace via PUT** (`photos.js:280-285`). It deletes the old photo rows before inserting the new one. Under M-60 (photo ids in the key) this also has to cascade to renders. The ticket does not mention it.
- `backup.js` restore never deletes photos (line 4), and `photo-relocate.js` only reads. Neither needs a hook.

**F3. Existing seams.** `listRendersByPhoto` and `deleteRender` (`server/ai/renders.js:133-157`) each open their own `withUser` transaction. That means they cannot run inside the photo or item delete transaction. `listRendersByPhoto` also takes one photo id, while the item and replace paths remove several. The GIN index `tryon_renders_photo_ids` (default `array_ops`) supports both `@>` and `&&`.

**F4. "Photo deleted mid-render" is a real race, but most of it can be closed without a sweep.**
- If the cascade deletes rows in **any state** (pending and ready), a delete that lands between `claimRender` and `completeRender` removes the pending row. `completeRender` then returns null and the route deletes its file and refunds (`renderRoute` per the F-711.4 plan, step 8). The id fence already works.
- The window that stays open is between `loadRenderSources` (`renderRoute.js:113`) and `claimRender` (`:151`). In that window the cascade finds no row, and the later claim inserts one for a deleted photo.
- A photo check in `claimRender` alone does not close it: under READ COMMITTED the claim still sees the photo while the delete is uncommitted.
- What closes it is a check in `completeRender`. In the same transaction, before the UPDATE: `select id from item_photos where user_id = $2 and id = any(<row's photo_ids>) for key share`. If fewer rows come back than `cardinality(photo_ids)`, return null.
- The `FOR KEY SHARE` lock conflicts with the delete's row lock, so a concurrent delete either commits first (the check fails) or waits.
- Lock order has to be item_photos → tryon_renders in both `completeRender` and the cascade (`items` → `item_photos` delete → `tryon_renders` delete). Reversing it in `completeRender` (UPDATE first, photo lock second) can deadlock against the cascade.

**F5. Maintenance context** (`server/db.js:40, 101-109`):
- `MAINTENANCE_TASKS = ["photo-sweep"]`, and `withMaintenance` is always read-only.
- Policies key on `current_setting('tudo.maintenance', true)`. `photo_sweep_read` covers `item_photos` only (`20261114200000_row_level_security.sql:48-49`).
- `scoping.test.ts:123-125` allow-lists `tudo.maintenance` (db.js only) and the `withMaintenance` callers (db.js, photo-relocate.js, photo-sweep.js). A render sweep has to update that list.
- `photo-relocate.js:5` already reuses the `"photo-sweep"` task name to read `item_photos`, so that precedent exists.
- **Trap:** a maintenance DELETE policy on `tryon_renders` such as `using (... and not exists (select 1 from item_photos ...))` would be evaluated under `item_photos` RLS. In a `render-sweep` context it would see no photos and match **every** row. Do not write that policy.

**F6. Photo-sweep exclusion is already true in two layers:**
- the query matches `app='tudo'` exactly (`drive.js:87`);
- the classification at `photo-sweep.js:120` counts any `app !== "tudo"` file as `untagged`.

Neither layer has a test yet. Existing test files are `server/photo-sweep.db.test.ts` and `server/photo-sweep.cli.test.ts`.

**F7. Account deletion (F-104) does not exist server-side.**
- There is no route or helper.
- The `docs/feature-list.md:130` text is stale: it describes a Supabase Edge Function. F-104 is P2/M3 and not on the board.
- `tryon_renders` has no FK to anything user-level.
- AC3 ("Account deletion removes render rows and files (test)") **cannot be met literally** without building F-104. This is a scope conflict to flag.

**F8. The pre-tap cost has no server owner.**
- F-711.6 scope says "Out of scope: Server changes (F-711.1–F-711.5)", and its AC2 is "The cost shown before the tap matches the server (13 new, 0 cached)".
- The F-711.2 review follow-up "add `outfit_render` to the `creditsRoute` costs and the cap flag" was assigned to F-711.6. That is a server change, so it is also orphaned.
- `creditsRoute.js:22-32` exposes only `photo_fill`/`suggest` costs, and `capReached` only for the text provider.
- If neither F-711.5 nor a new ticket takes these, F-711.6 has to re-gate.

**F9. The replay case.** A `credit_ops` replay can return a `renderId` that the cascade has since deleted. The serve route answers 404 (row gone). The lookup (R7) then shows cost 13.

## Recommendations

**R1. Serve route `GET /api/renders/:id`** (AC1, AC5; follows `servePhoto`). Put it in a new `server/ai/renderServe.js`, or in `renderRoute.js`.
- Lookup: a new `getReadyRenderFile(pool, userId, renderId)` that runs `select drive_file_id, mime_type from tryon_renders where id=$1 and user_id=$2 and state='ready'` (`withUser`, read-only).
  - Pending, missing or foreign ids all return 404 `not_found`, with the same body, so existence does not leak.
- Content-Type: map the row's `mime_type` through a fixed table `{ "image/webp": "image/webp", "image/jpeg": "image/jpeg" }`. Any other value → 502, never echoed. Never pass Drive's content type through.
- Headers: the same set as `PHOTO_HEADERS`, minus the type. `ETag "<renderId>"` is safe because render ids are immutable (a redraw makes a new id). 304 only after the owner check, the same as D34.
  - Keep `private, no-cache` rather than `immutable`, so a deleted render or a different user on a shared browser always re-checks.
- Deadline: wrap `readRenderFile(drive, id, { signal })` in an `AbortController` with a 30 s timer, aborted on `res.close`, piped with `pipeline(..., { signal })`.
  - Optional: cap the stream at `RENDER_DB_MAX_BYTES` (the Drive account is shared; the photo route has no cap either).
- Drive ids only from the RLS row (F-711.1 security 🟡). Logs carry the code only, never the render or Drive id.
- Error codes: reuse existing ones (`not_found`, `photos_unavailable`, `photo_fetch_failed`, `db_unavailable`) to avoid a client parity change. Confirm against `catalog.js` / `src/shared` parity.
- Duplication trade-off:
  - (a) duplicate about 40 lines of `servePhoto` into the render module (zero risk to the photo route);
  - (b) extract `serveDriveImage({ res, drive, driveFileId, etag, contentType, log, event, deadlineMs })` from `photos.js` and use it in both. Less code, but it touches a hotspot.
  - Recommend (a) for this ticket and (b) as a follow-up, unless the planner is confident the existing photo header tests (`api.db.test.ts:~701`) cover the refactor.
- Tests:
  - user B gets 404 on user A's id;
  - a pending row → 404;
  - a deleted id (replay case) → 404;
  - exact `content-type` for webp and jpeg, `nosniff`, `cache-control`, CSP;
  - 304 only for the owner;
  - deadline abort → 502 or a closed stream with no hang.

**R2. Cascade inside the delete transaction, Drive after commit** (AC2, D59(4)).
- Replace the two seams with one in-transaction helper in `renders.js`: `deleteRendersForPhotosOn(client, userId, photoIds)` → `delete from tryon_renders where user_id=$1 and photo_ids && $2::uuid[] returning id, drive_file_id`.
  - No state filter, so pending rows are fenced (F4).
  - Return early on an empty array.
- Call it in all three paths, after the `item_photos` rows are known or deleted:
  - `removeItem`: return `{ photos, renders }`, or add a second array; `api.js` then calls `deleteDriveFiles` and `deleteRenderFiles`.
  - photo DELETE: `photos.js:169-176`.
  - photo replace: `photos.js:280-285`, with the old ids from the `returning`.
- Row first, inside the same transaction. A rollback of the photo delete then keeps the renders, and no reader ever sees a ready render whose photo is gone.
- Drive best effort after commit, through `deleteRenderFiles` (logs `render_orphan`).
- Drop or keep `listRendersByPhoto`/`deleteRender`. Unused exports are dead code, so drop them unless a test needs them.
- Tests (DB):
  - item delete, photo delete and photo replace each remove only renders containing that photo: a render of another outfit stays, and another user's render with the same photo id pattern stays;
  - a Drive delete failure still returns 204 and logs `render_orphan`;
  - a pending row is removed too.

**R3. Fence in `completeRender`** (AC2; closes the A13 race, F4).
- Inside its transaction, first lock and count the row's photos `for key share`, then run the existing UPDATE. Return null when any photo is missing.
- Optionally add `and claim_expires_at > now()` in the same edit. That would also close the F-711.4 security 🟢 "RENDER_STORE_BUDGET_MS not enforced". It is the same function, but it is outside this ticket's AC, so take it under R7 only with plan approval.
- Test: delete the photo after the claim and before complete → `completeRender` returns null, no ready row exists, and the route deletes the file and refunds.
- If a deterministic interleaving test is not practical, a sequential test (delete committed before complete) is enough.

**R4. Orphan sweep as a separate script, `server/render-sweep.js`.** Leave `photo-sweep.js` unchanged so the exclusion test means something.
- Migration `db/migrations/2026121216xxxx_render_sweep_read.sql`: `create policy render_sweep_read on tryon_renders for select using (current_setting('tudo.maintenance', true) = 'render-sweep');`. Include the manual rollback comment.
  - **No write policy.** RLS is already enabled and forced on the table.
- `db.js`: add `"render-sweep"` to `MAINTENANCE_TASKS`. Update `scoping.test.ts` (callers list) and the migration count in `migrator.db.test.ts`.
- `drive.js`: add `renderFilesQuery(parent)` with `value='tudo-render'` exact, the same shape as `taggedFilesQuery`.
- Behaviour: mirror `runSweep`:
  - dry-run by default, `--apply`, `--max-delete`;
  - the "refusing: no listed file is referenced" guard;
  - re-check `select 1 from tryon_renders where drive_file_id=$1` before each delete;
  - log the render id from `appProperties.renderId` (if a UUID) only.
  - Grace: a minimum of at least 30 min and a default of 60. A file is created before `completeRender`, inside the 5 min lease, and F-711.4 notes reserve-to-commit up to about 10 min.
  - Optional (F-711.1 security follow-up): skip files whose `appProperties.userId` does not match the subfolder's user.
- Rows whose photo is gone (pre-fence data, or a fence bug): with R3 in place, **report only**:
  - read `item_photos` ids via `withMaintenance("photo-sweep")` (the photo-relocate precedent) and `tryon_renders` via `"render-sweep"`;
  - print `stale render <id>` for ready rows older than the grace period with any missing photo;
  - also report ready rows whose Drive file is missing, like photo-sweep's `missing`.
  - If the planner wants deletion, do it per row through `withUser(row.user_id, …)` with the R2 helper plus a `not exists` re-check (owner RLS makes the check correct). Never use a maintenance DELETE policy (F5 trap).
- Tests: orphan `tudo-render` older than grace → deleted with `--apply`; referenced, young, or `tudo`-tagged → kept; the refuse guard; dry-run deletes nothing; stale-row reporting.

**R5. Photo-sweep exclusion test** (AC4), in `photo-sweep.db.test.ts`:
- (i) assert that `taggedFilesQuery(root)` contains `value='tudo'` and never matches `tudo-render`;
- (ii) a fake `listFiles` that ignores `q` and returns a `tudo-render` file with no row, older than grace → with `--apply`, `deleteFile` is never called for it and it is counted as `untagged`.

No production change to `photo-sweep.js`.

**R6. Account deletion (AC3): flag the conflict and ship a helper.**
- Add `deleteAllRendersOn(client, userId)`, which returns `{id, drive_file_id}[]`, plus a DB test that it removes only that user's rows and returns their file ids. The F-104 implementer then calls it and `deleteRenderFiles`.
- Note that render files live in the user's own Drive subfolder (`storeRenderFile` → `folders.resolve`), so deleting that folder also covers the files.
- Record in the plan, and as a Ming item, that AC3 is satisfied "at helper level" until F-104 exists. The `feature-list.md` F-104 text (Supabase) needs updating, and render deletion should be added to it.
- The alternative is to build a minimal F-104 here, which is far outside an M ticket.

**R7. Pre-tap cost: add a read-only lookup, but split it out** (F-711.4 A13, F-711.6 AC2).
- F-711.6 explicitly takes no server changes, so the server side must land before it.
- Shape: `GET /api/ai/render?items=<uuid>,<uuid>…&character=<slug>`. Add `GET` to the `allow` on the existing `/api/ai/render` match. As a GET it skips the same-origin write check and needs no Idempotency-Key.
  - Parse with the same validator as `parseRenderBody` (1–5 UUIDs, deduped and lowercased; allow-listed character).
  - Response 200: `{ renderId: string|null, stale: boolean, cost: 0|13, notShown: string[] }`.
    - `cost` is 0 when a ready render exists or no garment is left; otherwise it is the credit price constant used by `runPaidCall` for `outfit_render`, never a literal 13.
  - 404 when an item is missing or foreign; 409 `not_configured` when there is no character.
  - No slot, limiter, Drive or provider call.
- **Factor one `resolveRender(pool, userId, itemIds, characterId)`** (`loadRenderSources` → `planGarments` → `renderCacheKey` inputs → `findLatestRender`), used by both POST (`renderRoute.js:113-143`) and GET. The displayed cost then matches the server by construction, which is F-711.6 AC2.
- In the same piece: add `outfit_render` to `creditsRoute` `costs`, plus an OpenAI render cap/key flag (the F-711.2 follow-up). Then F-711.6 can show "AI off / at cap" without a server change.
- Placement:
  - (a) inside F-711.5: same High gate, but the ticket grows past M (serve, cascade, fence, sweep, migration, lookup);
  - (b) a new split, e.g. F-711.5.1 "render lookup and costs", Medium/High (`server/**`), that F-711.6 depends on.
  - Recommend (b). Either way it is not in the F-711.5 ticket scope today (R7), so Ming must approve it in the plan round.

## Risks
- **Deadlock** if `completeRender` takes its locks in the opposite order from the cascade (R3). Write a DB test with the documented order, and a comment at both sites.
- **Missed path:** forgetting photo replace (F2c) leaves renders of replaced photos alive. Under M-60 that violates D59(4).
- **Unbounded GIN `&&` delete:** cost is bounded by renders per user. The per-user render cap and LRU are out of scope; carry them as a follow-up.
- **Sweep mass-delete:** if a wrong `DATABASE_URL` makes every file look orphaned, the refuse guard and `--max-delete` are mandatory. A maintenance DELETE policy referencing `item_photos` would delete everything (F5); do not add one.
- **Size:** everything in one PR (route, cascade in three paths, fence, sweep script, migration, helper, lookup) is likely 500+ production lines plus about 800 test lines. That argues for splitting the sweep and the lookup out.
- **The serve 404 on a replayed renderId** must be handled by F-711.6 (re-query the lookup). Note it in the F-711.6 ticket.
- **CLAUDE.md R2–R4 still describe Supabase** (F-711.1 security follow-up). The reviewer should read them as `db/migrations/` + `withUser`/RLS, and Drive per-user folders.

## Open questions (for Ming / planner)
1. **AC3:** accept "helper plus test, F-104 calls it" in place of a real account deletion, and record the F-104 feature-list text update? Or move AC3 to F-104?
2. **Pre-tap lookup and `creditsRoute` costs/cap flag:** add them to F-711.5, or make a new split (recommended) before F-711.6?
3. **Stale rows in the render sweep:** report only (recommended, with the R3 fence), or delete per user via `withUser`?
4. **Sweep placement:** a new `server/render-sweep.js` (recommended), or extend photo-sweep (which weakens AC4)? Also, should the render sweep be split into its own ticket together with its migration?
5. **Include the optional `claim_expires_at > now()` guard in `completeRender`** (F-711.4 security 🟢) while that function is open, or leave it as a follow-up?
6. **Serve helper:** duplicate it (recommended now) or extract a shared `serveDriveImage` from `photos.js`?

## Follow-ups collected from F-711.1–F-711.4 reviews
- **F-711.1 security:**
  - Drive ids only from RLS rows (`renderFiles.js:81-99`); optionally check the tag and owner before deleting.
  - A maintenance policy migration for the sweep.
  - The serve route takes Content-Type from `mime_type`, sends `nosniff`, and has a deadline.
  - CLAUDE.md R2–R4 still describe Supabase.
- **F-711.1 review:** an orphan `tudo-render` sweep and the photo-sweep exclusion test.
- **F-711.2 review:** add `outfit_render` to `creditsRoute` costs and the cap flag (assigned to F-711.6, which takes no server changes, see R7).
- **F-711.4 review:** a deleted `renderId` from a `credit_ops` replay → clean 404; the A13 items; the pre-tap cost lookup; the UI must not infer the charge from a replay's `cached` flag.
- **F-711.4 security:**
  - `nosniff` and exact Content-Type; a deadline on `readRenderFile`; a maintenance policy; a sweep for photos deleted mid-render and for orphan files;
  - `RENDER_STORE_BUDGET_MS` not enforced (the optional R3 guard);
  - an orphan file when `createFile` times out (covered by the R4 sweep);
  - rate-limit quota is spent on non-drawing results (F-711.6 note);
  - widen the `folders.resolve` typedef (`renderRoute.js:243`).

## Relevant files
- `work/tickets/F-711.5/ticket.md`
- `server/photos.js` (lines 82-92, 166-180, 280-299, 304-393)
- `server/items.js` (148-163)
- `server/api.js` (44-46, 83-93, 224-241, 284-289)
- `server/ai/renders.js` (105-157)
- `server/ai/renderFiles.js` (81-100)
- `server/ai/renderRoute.js` (113-160)
- `server/ai/creditsRoute.js` (22-32)
- `server/photo-sweep.js` (88, 103-125)
- `server/drive.js` (85-94)
- `server/db.js` (40, 101-109)
- `server/scoping.test.ts` (116-125)
- `db/migrations/20261212120000_tryon_renders.sql`
- `db/migrations/20261114200000_row_level_security.sql` (48-49)
- `docs/feature-list.md` (130-131 F-104, 358 F-711.5)
- `work/tickets/F-711.6/ticket.md` (scope, AC2)
- `work/tickets/F-711.4/plan.md` (A13, lines 327-332)
