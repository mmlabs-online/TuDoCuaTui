## Attempt 1
Verdict: PASS

Reviewed commit 3393129 (`F-711.3: character references (owner only) (attempt 1)`) against plan.md (Ming approved it, M-62, with defaults A1–A10). Date: 2026-12-12.

### Checks (run by reviewer)
I ran these myself on HEAD 3393129 with a clean working tree. The DB suites used a throwaway local Postgres 16.15 cluster with scram-sha-256 auth, in `/var/lib/postgresql/review-f7113` on port 55433, and `TEST_DATABASE_URL` set. Afterwards I stopped the cluster and deleted it. The existing `16/main` cluster was not touched.
- `pnpm format:check`: exit 0, "All matched files use the correct format." The "No config found" line was already there before this ticket.
- `pnpm typecheck` (`tsc --noEmit && tsc -p tsconfig.server.json`): exit 0.
- `pnpm test`: exit 0. "Test Files 191 passed (191); Tests 2728 passed (2728)". This matches impl-log.
- DB suites re-run with `--reporter=verbose` (`characterStore.db`, `rls.db`, `migrator.db`, `schema.db`): "Test Files 4 passed (4); Tests 102 passed (102)", with 0 skipped. All the new `character_refs` cases are listed as passed (✓), so the real-Postgres suites did run.
- `pnpm build`: exit 0, "built in 564ms".
- No test calls the real OpenAI API. Every route test injects `providerFetch`, and the adapter tests use a fake fetch.

### Acceptance criteria
- [x] **Only the owner can create or replace a character; non-owners get 403 (test).** Evidence:
  - `characterRoutes.test.ts` › "non-owner: every method on /api/admin/characters and …/:id/generate -> 403, zero fetch, store, spend and drive calls". It also covers a JPEG body.
  - › "handler second layer: a non-owner passed directly -> 403".
  - Code: the `api.js:146` admin guard, plus `characterRoutes.js:69` `isOwner`.
  - At the DB level, `rls.db.test.ts` › "character_refs (F-711.3)" (2 cases) shows that `withUser`, `withSpendMeter`, `withAppKeys` and `withCreditAdmin` cannot write.
- [x] **No code path accepts a user-uploaded image as a character reference (test).** Evidence:
  - `characterRoutes.test.ts` › "owner POST generate with any Content-Type -> 415; Content-Length > 0 or Transfer-Encoding … -> 400; zero fetch and reserves". It also checks `Connection: close`.
  - `characters.test.ts` › "static: the string image[] appears in no server source file except openai.js; character modules never read a body".
  - `openai.test.ts` covers `buildGenerateBody` and `openAiGenerateCall` (JSON only, no image/mask key).
  - Code: `characterRoutes.js:103-110` rejects through `rejectUnread` before any I/O. The prompt comes only from `buildCharacterPrompt(characterId)` (`characters.js:46`), which reads constants only.
- [x] **Each character has a stable id and style version that the cache key can use.** Evidence:
  - `characters.test.ts` › ids frozen, `characterCacheRef` accepted by `checkRenderMeta`, `parseCharacterCacheRef` round-trip and invalid inputs.
  - `characterStore.db.test.ts` › "commit(null) inserts version 1; commit(1) -> 2; … conflict".
  - `characterStore.db.test.ts` › "getCharacterRef inside withUser returns {…, cacheRef}".
- [x] **Replacing a character does not delete or regenerate existing user renders.** Evidence:
  - `characterStore.db.test.ts` › "replace nu: tryon_renders rows for two users … identical before and after".
  - `characterRoutes.test.ts` › "replace: … version 2; deleteFile never called".
  - `characters.test.ts` › "static: character modules do not import renders.js and never mention tryon_renders or deleteRenderFiles".
  - Code: the only `deleteFile` is in the `finally` at `characterRoutes.js:223`, and it runs only for a just-created file whose row never landed.

Ming verification after merge: plan.md items 1–4 belong to Ming and must go on the PR. They are: the terms and price check covers `POST /v1/images/generations`; the owner runs generate for `nu` and `nam` from the browser console; the owner checks both Drive files; the owner checks that `/api/admin/spend` shows the two estimates.

### Scope
- Every production file is in the plan's file list. `spend.test.ts` was listed but did not need a change, because its existing migration↔`KIND_CEILINGS` and `USER_KINDS` tests pass with the new file.
- The out-of-plan files are justified:
  - `server/schema.db.test.ts`: one line adds `character_refs` to the "RLS enabled and forced on all tables" list. Without it, the existing guard test would fail.
  - `server/ai/cutover.test.ts`: the "one runner" test now allows `characterRoutes.js` as a `spend.reserve` caller. A new assertion (`/\bcredits\.reserve\(/` across all non-test sources in `server/` and `src/`) still expects exactly `["paidCall.js"]`, so `credits.reserve` stays restricted to paidCall.js. `characterRoutes.js` calls only `spend.reserve` and `spend.settle`, never credits. This is the minimal change and keeps the credit invariant enforced.
  - `server/migrator.db.test.ts` was a planned file. The extra unlink and cp of `CHARACTER_REFS` follows from the plan's own rationale: the new forced-RLS table would otherwise be checked on the credit-less fixture dirs. The new "leaves character_refs unforced" case passed.
- High paths changed (`db/migrations/**`, `server/**`) are all named in the approved plan.

### Rules (CLAUDE.md)
No violations found.
- R2/D32: RLS ENABLE and FORCE are in the same migration, there is no delete policy, the migrator guard covers the table, and no applied migration was edited.
- R3: the key comes only from `appKeys.open` and nothing reaches the client.
- R4/D59(4): user renders are untouched. Character files go to the Drive root with tag `tudo-character`, which `taggedFilesQuery` (value='tudo', exact match) and `subfoldersQuery` do not match.
- R5: `cacheRef` is computed.
- R7: no `src/` change.
- R8: pure helpers have unit tests.

### Blockers from review agents
None. The orchestrator fills this in from `security-review.md` if one is run.

### Nits (do not block)
- `characterRoutes.js:167`: if `spend.settle` throws (DB blip) after a successful provider call, the reservation stays `reserved` and the client gets 503 `db_unavailable`. A reserved row still counts toward the cap, so the failure is conservative. paidCall.js tracks a `settled` flag for this case; the route could do the same later.
- `characterRoutes.js:218-220`: if `commit` throws after a paid call, the response is 503 `db_unavailable`. The new file is deleted in `finally`, which is correct, but the log code `db_unavailable` does not show that a paid result was dropped. It could be logged as `commit_failed`.
- The `characters.test.ts` static `image[]` scan covers only `.js` files under `server/`. That is enough today, because the server is all JS.

### Follow-ups (out of scope)
- CLAUDE.md R2/R4 and Risk tiers still name `supabase/` paths (A10).
- The generations endpoint parameters and price are unverified (A2, A3). M-57 must name `POST /v1/images/generations`.
- F-711.4 decides the cache-key fallback (A1) and reads `getCharacterRef` inside `withUser`.
