# Security review: F-711.3

## Attempt 1

Agent: security-ai-generated-code-auditor (static read; no shell, so no checks were run). **Verdict: PASS. No blockers and no should-fix items.** The working tree equals commit 3393129.

### Checks
1. **Owner-only, both layers:**
   - `server/api.js:147-151` returns 403 for any `/api/admin*` path from a non-owner, before route matching or the body.
   - `characterRoutes.js:69-72` checks `isOwner` first.
   - `isOwner` refuses when `ownerSub` is null (`server/me.js:5-7`).
   - So a non-owner causes no fetch and no DB write.
2. **No Drive id leaks:** `GET /api/characters` returns only `{id, version, ready}` (`characterRoutes.js:41-44`). The admin list (80-89) and the generate response (212-217) carry no `driveFileId`. Logs carry only error codes (190).
3. **The generate route never reads a body:**
   - any `Content-Type` → 415;
   - a non-zero `Content-Length` or any `Transfer-Encoding` → 400 (`characterRoutes.js:103-110`);
   - both go through `rejectUnread`, which closes the socket unread (`photos.js:28-31`);
   - the id must be in the frozen `CHARACTER_IDS` (113, `characters.js:36`).
4. **The prompt comes only from constants:** `buildCharacterPrompt` joins frozen strings (`characters.js:7-13, 18-30, 46`). `buildGenerateBody` is JSON with no image or mask field (`openai.js:216-235`).
5. **RLS on `character_refs`:**
   - enabled and forced in the same file (`20261212140000_character_refs.sql:15-16`);
   - insert and update only with `tudo.maintenance = 'character-admin'` (20-24), no delete policy;
   - `withUser` sets maintenance to `''` (`db.js:87`), so a user transaction cannot write;
   - the migrator guard covers the table (`migrator.js:118, 133`), with a regression test (`migrator.db.test.ts:826-840`).
6. **The character-admin context is isolated:** `withCharacterAdmin` clears `app.user_id` and passes the setting as a parameter (`db.js:180-190`). It is not in `MAINTENANCE_TASKS`, and only `characterStore.js` imports it.
7. **Drive:** files go to the root with `app=tudo-character` (`characterStore.js:36-41`). The sweep and folder queries match `tudo` / `tudo-folder` exactly (`drive.js:87, 93`). A replace keeps the old file. Only a file whose row never landed is deleted (`characterRoutes.js:222-223`).
8. **Spend:**
   - `spend.reserve({kind:"character_ref"})` runs under the advisory lock and the cap (`spend.js:105-117`);
   - the estimate is 53,000 micro-USD;
   - unpriced → 503 `server_misconfigured`, cap reached → 503 `ai_cap_reached`;
   - settle runs on success and on error (`characterRoutes.js:167`);
   - no credits code is touched.
9. **Key and provider call:**
   - the key is sent only in `Authorization` (`openai.js:263`) and never logged;
   - the URL is a fixed constant (207);
   - `redirect: "error"`, one fetch, no retry, a timeout, a capped read (256-279);
   - only one generation runs at a time, server-wide (`app.js:81`).
10. **The `cutover.test.ts` relaxation does not weaken the guard:** the spend callers are pinned exactly (`characterRoutes.js`, `paidCall.js`). A new assertion pins `credits.reserve` to `paidCall.js` only, which is stricter for credits (`cutover.test.ts:60-67`). A renamed or destructured call could still slip past the regex, but that gap was already there.

### Findings
- 🟢 `character_refs_read` is `using (true)`, so any `withUser` session can read `drive_file_id`. Acceptable: only the server talks to the DB and no endpoint returns the id. A future endpoint must not `select *` this table into a response.
- 🟢 `characterRoutes.js:197-223`: if COMMIT succeeds but the client sees an error, the `finally` block deletes the Drive file the committed row points to, so the reference is missing until the owner regenerates. Optional follow-up: on a commit error, re-read the row and skip the delete when it already points to the new file.
- 🟢 `characterRoutes.js:167-175`: if `buildGenerateBody` refuses its input (no fetch), the route returns 400 and the spend may be counted as charged. That only over-counts, and only through a code bug.

### Follow-ups
- CLAUDE.md R2–R4 and Risk tiers still name `supabase/` paths.
- The generations parameters and price are unverified (A2, A3). Until Ming confirms them, the cap may undercount these calls.
