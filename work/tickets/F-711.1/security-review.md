# Security review: F-711.1

## Attempt 1

Agent: security-ai-generated-code-auditor (read-only). **Verdict: no blockers. Security PASS.**

### What was checked
- **RLS enabled, forced, with an owner policy:** `db/migrations/20261212120000_tryon_renders.sql:41-45`, `owner_only for all using/with check (user_id = (select app_user_id()))`, the same pattern as `db/migrations/20261114200000_row_level_security.sql:15-21`. If `app.user_id` is empty, `app_user_id()` returns NULL, so no rows match.
- **Migration guard covers the new table:** `server/migrator.js:117,131` adds `tryon_renders` to `RLS_TABLES`, so `assertRlsForced` checks it.
- **Every query is scoped to the caller:** all six functions in `server/ai/renders.js` (lines 42, 64, 107, 122, 133, 148) run inside `withUser` with an explicit `user_id = $n`. `withUser` (`server/db.js:80-92`) rejects a malformed userId and clears `tudo.maintenance`. All SQL is parameterised.
- **Stale claims can't overwrite a newer one:** an expired pending row is deleted and re-inserted with a new id (`renders.js:65-68`). `completeRender` only accepts `id + user_id + state='pending'` (`renders.js:112`).
- **Size and magic-byte validation is correct:** `server/ai/renderFiles.js:29-44` checks an allow-listed MIME type, a non-empty Uint8Array, the 400 KiB cap before the magic bytes, JPEG `FF D8 FF`, and WebP `RIFF....WEBP` with at least 12 bytes. Short buffers fail safely. `completeRender` checks bytes and MIME again (`renders.js:104-106`). The DB has a 1 MiB backstop plus CHECKs on MIME, Drive id, cache key and state shape (migration:16-36).
- **Drive writes stay in the caller's folder:** `storeRenderFile` validates both UUIDs, writes only into `folders.resolve(userId)` with no fallback to the root, and builds the file name from the validated renderId (`renderFiles.js:55-67`). `drive.js` checks file and folder ids against a regex (`drive.js:340-343, 356`).
- **The photo sweep can't delete render files:** it lists only `app='tudo'` exactly (`drive.js:87`, `photo-sweep.js:88`), so files tagged `tudo-render` are never candidates.
- **No secrets and no unsafe defaults:** logs carry only the render id and an error code (`renderFiles.js:97`). Nothing goes to the client.

### Findings
- 🟡 **`deleteRenderFiles` / `readRenderFile` trust any Drive id they receive** (`renderFiles.js:81-82, 90-99`). One Drive account owns every user's files. If F-711.4 or F-711.5 ever passes in an id that did not come from an RLS-scoped row, the server could read or delete another user's file. `photos.js` has the same pattern, so this is not a regression. Fix: say in the JSDoc that ids must come from `findRender` / `listRendersByPhoto` / `deleteRender` results. F-711.4 must never take a Drive id or render id from the client. Optionally check the tag and owner before deleting.
- 🟡 **`photo_ids` are not checked for ownership** (migration:18 has no FK by design; `checkRenderMeta` in `renders.js:21-38` checks only UUID format). Nothing leaks in this ticket. F-711.4 must resolve `photoIds` under `withUser(userId)` and reject any id that is not found.
- 🟢 **No maintenance policy on `tryon_renders` yet.** That is correct for now. The F-711.5 sweep needs a read-only maintenance policy in its own migration.
- 🟢 **The global unique index on `drive_file_id`** (migration:38) could in theory show that a Drive id exists for another user. Ids are server-generated and can't be guessed, so this doesn't matter in practice.
- 🟢 **`readRenderFile` has no size cap.** Acceptable because only validated bytes are written. The F-711.4 serve route should pass a deadline signal, send `nosniff`, and take Content-Type from the row's `mime_type`.
- 🟢 **For F-711.4:** cap the provider response while reading it, not only after it is fully buffered.

### Follow-ups (out of scope)
- F-711.4: photo ownership check, no Drive or render ids from the client, capped provider read, safe headers on the serve route.
- F-711.5: a maintenance policy migration for the sweep; optionally check the tag and owner before deleting.
- CLAUDE.md R2-R4 still describe Supabase.
