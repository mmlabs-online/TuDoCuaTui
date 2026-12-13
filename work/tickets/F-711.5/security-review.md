# Security review: F-711.5

Agent: security-ai-generated-code-auditor (output saved verbatim by the orchestrator).

## Attempt 1

## Security review: F-711.5, attempt 1 (branch claude/f711-5-179707295715255, fbdc210)

**Verdict: no blockers and no should-fix findings, so security does not block a PASS.** I found four low-severity notes and two follow-ups.

I only had file read and search tools, so I read the files directly and did not run `git diff` or the checks. Two things rest on the impl-log rather than on my own check: that `server/photo-sweep.js` has an empty diff, and that the tests pass.

### Everything you asked me to check holds
- **Owner-only access** (`/home/user/TuDoCuaTui/server/ai/renders.js:156-168`): `getReadyRenderFile` runs a read-only `withUser` query with `id = $1 and user_id = $2 and state = 'ready'`. RLS policy `owner_only` (FOR ALL, `user_id = app_user_id()`) adds a second layer. `server/api.js:232-235` checks the id is a UUID before it calls `serveRender` (`api.js:246-255`).
- **No existence leak** (`/home/user/TuDoCuaTui/server/ai/renderServe.js:58`): missing, pending, foreign and deleted ids all hit the same `sendError(res, 404, "not_found")`. The 503s for Drive or DB being off (`:46-47`) fire before the lookup, so they look the same for every id. A missing Drive file also returns the same 404 body (`:87`), and only the owner can ever get that far.
- **304 only after the owner check** (`renderServe.js:60-65`): the ETag comparison runs only after a ready row owned by the caller was found. `isolation.db.test.ts:222-244` covers B sending `If-None-Match` and getting 404, never 304.
- **Content-Type** (`renderServe.js:11-21, 66-70, 93-98`): the type comes from a fixed table, via `Object.hasOwn`, keyed on the row's `mime_type`. Nothing from Drive's metadata is used. An unknown value gets 502 and is never echoed or logged (`code: "bad_mime"` only).
- **Headers** (`renderServe.js:23-29`): same as `PHOTO_HEADERS` minus the type (`server/photos.js:322-329`): `private, no-cache`, `default-src 'none'; sandbox`, `inline`, CORP `same-origin`. `nosniff` comes from `server/http.js`. The 304 carries the cache headers and ETag but no type, like the photo route.
- **Deadline and abort** (`renderServe.js:72-77, 81, 100, 103-105`): a 30 s `AbortController`, aborted on `res` `close`. The signal goes to `getMedia` and to `pipeline`, and the timer is cleared on every path.
- **Drive ids** come only from the RLS row (`:51, :81`). The serve route's logs hold only `id` (the request id), `dbLogFields`, and the error code: no render id, no Drive id.
- **Cascade, all three removal paths.** Each runs inside the same transaction, deletes the photo rows first and the renders second, and deletes Drive files only after commit:
  - Item DELETE: `server/items.js:151-171`. It locks the item row, then `delete from items` (the FK cascade removes `item_photos`), then calls `deleteRendersForPhotosOn` with the photo ids it selected under that lock. File cleanup happens after commit at `server/api.js:299-301`.
  - Photo DELETE: `server/photos.js:173-188`, inside `withLockedItem`, using ids from the `delete … returning` rows.
  - Photo replace: `server/photos.js:292-302`, right after deleting the old rows and before the insert. File cleanup is at `:316-317`. On rollback or quota failure, `renders` is never acted on, so rows and files stay together.
- **Only the caller's renders are deleted** (`renders.js:177-184`): `user_id = $1 and photo_ids && $2::uuid[]`, with ids taken only from rows the caller's own transaction deleted, plus RLS.
- **`deleteAllRendersOn`** (`renders.js:192-198`) is scoped to `user_id = $1`, plus RLS when it is given a `withUser` client.
- **`completeRender` fence** (`renders.js:110-138`):
  - It reads `photo_ids` with no lock, takes `FOR KEY SHARE` on `item_photos` (`user_id = $1`, so foreign or forged ids also fail the count), then runs the UPDATE again with `state = 'pending'`.
  - **Interleavings:**
    - If a photo delete commits first, the locking select re-checks under READ COMMITTED, sees fewer rows, and returns null. The pending row is also gone, so the UPDATE would match nothing anyway.
    - If the fence takes its lock first, the `DELETE` on `item_photos` waits (it conflicts with KEY SHARE). The later `deleteRendersForPhotosOn` statement then starts with a fresh snapshot, sees the now-ready row and deletes it.
  - **No deadlock:** `tryon_renders` has no FKs, and the fence never touches `items`. The lock order is `items` → `item_photos` → `tryon_renders` on every path, and it is documented at `renders.js:7-8` and `:103-106`.
- **Photo sweep can't delete render files:** two exact matches protect them. `server/drive.js:87` matches `value='tudo'` exactly, and `server/photo-sweep.js:120` counts anything with `app !== "tudo"` as `untagged`, so it is never a delete candidate.

### Findings
**🟢 N1: a disconnect during the DB lookup is not seen** (`/home/user/TuDoCuaTui/server/ai/renderServe.js:74`).
- The `res.once("close")` listener is attached after the `getReadyRenderFile` await. If the client drops during the lookup, `close` has already fired, so the Drive fetch runs until it ends or the 30 s deadline hits.
- `servePhoto` (`photos.js:380`) behaves the same way, and the cost is bounded.
- Fix (optional, best done in the A6 `serveDriveImage` extraction): after the lookup, `if (res.destroyed) return;`, or create the controller and listener before the DB call.

**🟢 N2: `render_orphan` logs the render row id** (`/home/user/TuDoCuaTui/server/ai/renderFiles.js:97`, existing code).
- The three new cascade paths now call it. This is the plan's accepted best-effort log, and it never logs a Drive id.
- The render id only works through the owner-checked route, and that row has just been deleted. Not a leak. Noted because the brief says "logs never carry render ids"; that rule holds for the serve route.

**🟢 N3: 304 is answered before the mime check** (`renderServe.js:62-70`). Already noted in the impl-log. No bytes and no type are sent, so it is harmless.

**🟢 N4: `deleteAllRendersOn` trusts the caller's client** (`renders.js:192`).
- It has no caller until F-104 exists, and its safety relies on F-104 passing a `withUser` transaction client. The `user_id` filter still scopes it if a non-RLS client is passed.
- Fix: state "must be a `withUser` client" in the JSDoc when F-104 is planned.

### Follow-ups (outside this ticket)
- No byte cap on the stream in the serve route. It mirrors the photo route and is already a plan follow-up.
- The CLAUDE.md R2–R4 rules still describe Supabase; already in the plan's follow-ups.

Files reviewed: `/home/user/TuDoCuaTui/server/ai/renderServe.js`, `/home/user/TuDoCuaTui/server/ai/renders.js`, `/home/user/TuDoCuaTui/server/items.js`, `/home/user/TuDoCuaTui/server/photos.js`, `/home/user/TuDoCuaTui/server/api.js`, `/home/user/TuDoCuaTui/server/ai/renderFiles.js`, `/home/user/TuDoCuaTui/server/drive.js`, `/home/user/TuDoCuaTui/server/photo-sweep.js`, `/home/user/TuDoCuaTui/db/migrations/20261212120000_tryon_renders.sql`.
