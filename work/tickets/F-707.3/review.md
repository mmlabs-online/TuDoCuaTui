## Attempt 1 — 2026-12-02
Verdict: PASS

### Checks (run by reviewer)
- `pnpm format:check`: exit 0.
- `pnpm typecheck`: exit 0.
- `TEST_DATABASE_URL=postgres://postgres:pw@localhost:55432/postgres pnpm test`: exit 0. Test Files 179 passed (179), Tests 2533 passed (2533), nothing skipped, so the DB suites ran. Matches impl-log.
- `pnpm build`: exit 0.

### Acceptance criteria
- [x] Repeat request on the same UTC+7 day with the same fingerprint, occasion and weather bucket: no provider call, 0 credits. Evidence: `server/ai/suggestOutfits.test.ts › same-day cache › second identical request with a new Idempotency-Key is a hit` (1 fetch, credits.log `["reserve:suggest","commit"]`, balance 999, 1 spend reserve, log `cache: "hit"`). `› a hit works with no shared key configured, with balance 0 and with the spend cap reached`. Misses per key part: `› a different day (UTC+7 midnight), occasion, weather flag, season or wardrobe metadata is a miss and pays` (16:59:59Z vs 17:00:00Z). The lookup sits before the limiter and `runPaidCall` (`server/ai/suggestOutfits.js:87-101`). Unit: `server/ai/suggestCache.test.ts › weatherBucket / cacheOccasion`. All pass.
- [x] Fingerprint covers item ids and prompt metadata, not wear logs. Evidence: `server/ai/suggestCache.js:22-35` hashes id, category, colors, seasons, material and name only. `suggestCache.test.ts › suggestFingerprint › unchanged by wear_count, last_worn and by row order` and `› changes with id, name, category, ...`. Route test `› logging a wear (wear_count / last_worn change) between two requests is still a hit`. All the item fields in the prompt (`outfitSuggest.js:146-159`) are covered except wearCount and daysSinceWorn, which the AC excludes.
- [x] Shuffle is a new AI suggestion (1 credit) and replaces the cached result. Evidence: `› shuffle (non-empty avoidIds) bypasses a cached row, pays 1 credit, and the next normal request returns the shuffle result` (balance 998, then a hit with the shuffle body). `› the first request with non-empty avoidIds also writes the row`. DB `suggestCache.db.test.ts › put on the same key replaces result (one row)`.
- [x] A client disconnect after dispatch does not waste the call. Evidence: `signal` is no longer passed to `suggestWithGemini` (`suggestOutfits.js:133-142`; the 30 s timeout at `gemini.js:124,187` still applies). `onCommitted` runs after `credits.commit` whether or not `res` is still open (`paidCall.js:174-185`). Test `› client disconnect after dispatch: provider not aborted, op committed, cache row written; same-key retry gets it with 1 fetch` (signal not aborted, commit logged, 1 put, retry returns the stored outfits, balance 999). `› cache write fails: 200, same-key retry served by the credit replay`. All pass.
- [x] Cache table has RLS, covered by RLS tests, never served across users. Evidence: `db/migrations/20261201120000_suggest_cache.sql:23-27` (enable + force + `owner_only`). `server/migrator.js:116,129` adds the `RLS_TABLES` guard entry. `server/rls.db.test.ts › suggest cache (F-707.3)` (B select 0 rows, insert for A gives 42501, update and delete affect 0 rows), plus the READABLE, catalog and `pg_policies` lists. `schema.db.test.ts` forced and user_id lists. `migrator.db.test.ts › a later file that leaves suggest_cache unforced fails the guard and rolls back`. `suggestCache.db.test.ts › B never reads A's row with an identical key`. Route `› same key parts for user B are a miss`. All ran against real Postgres and passed.
- [x] All checks pass. See Checks.

Ming verification after merge (from plan.md; carry these into the PR):
- Apply the migration on the home server with the normal `migrate` one-shot.
- Optional smoke after deploy: open "Gợi ý trang phục" twice on the same day with AI on and nothing changed. The balance should drop by 1, not 2. This is fully observable only after F-707.4.

### Scope
Every changed file is in the plan's file list. `work/tickets/F-707.3/*` holds the ticket bookkeeping. Every High path changed (`db/migrations/**`, `server/**`) is named in the approved plan. The edits to existing tests in `suggestOutfits.test.ts` (rate-limit and in-flight tests now send `SHUFFLE`) are justified in impl-log: identical bodies would now hit the cache. They stay inside a planned file.

### Issues
None.

### Rules (CLAUDE.md)
No violations found.
- R2: new migration with RLS in the same file. No applied migration was edited. Ming applies it.
- R3: no secrets. Logs use fixed fields only (`suggest_cache_write_failed {id, code}`, `suggest_cache_read_failed {id}`, `ai_suggest … cache: "hit"`). A test asserts that neither the reason text nor the key appears in logs.
- R5: wear values are neither stored nor hashed.
- R8: the new pure logic and the store have unit tests and DB tests.

### Blockers from review agents
None. security-ai-generated-code-auditor (Attempt 1): PASS, no 🔴; two 🟡 (cache write runs before the response is sent; generic runner logs a suggest-specific event name) carried as follow-ups, see security-review.md.

### Nits (do not block)
- `server/README.md` (suggest-outfits paragraph) still says "Logs: `ai_suggest` with `{id, code, ms}` only". It now also carries `cache: "hit"`, and there are two new events: `suggest_cache_read_failed` and `suggest_cache_write_failed`.
- `paidCall.js:180` logs `suggest_cache_write_failed` from the generic `onCommitted` hook. That is fine while suggest is the only caller. A generic name such as `after_commit_failed` would fit better if tag-photo ever uses the hook. The plan allowed either name.
- `SUGGEST_CACHE_VERSION` names two different things: the migration version string in `server/migrator.js:116` and the fingerprint version number in `server/ai/suggestCache.js:10`. They are module-local, so nothing breaks, but grepping for the name is confusing.
- A cache hit skips the credit replay's request-hash check. A reused Idempotency-Key with a different body is therefore served from the cache instead of getting 400. This is harmless because the cache key matches that body, but it is worth knowing for F-706.9 and F-707.4.

### Follow-ups (out of scope)
- CLAUDE.md R2 still names `supabase/migrations/` and `src/types/database.ts`. The real path is `db/migrations/` (also noted in impl-log).
- tag-photo still aborts the provider call when the client disconnects.
