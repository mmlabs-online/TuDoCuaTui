## Attempt 1 — 2026-12-12
Verdict: PASS

Reviewed: `git diff c39aa5d f86f8fc` (commit f86f8fc, branch `claude/f711-5-1-179707488721078`). Plan approved by Ming with defaults A1–A6 (M-66). The docs-only F-711.5 commits (0cb95f8 and earlier) are not part of this review.

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0 (both `tsc --noEmit` and `tsc -p tsconfig.server.json`).
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm test` with TEST_DATABASE_URL set to a throwaway Postgres 16 cluster (port 55443, scram-sha-256 for TCP, OPENAI_API_KEY unset): exit 0, "Test Files 194 passed (194), Tests 2799 passed (2799)". This matches impl-log.
- DB tests not skipped: `vitest run renderLookup.db.test.ts creditsRoute.db.test.ts spend.db.test.ts renderRoute.db.test.ts` gave "Test Files 4 passed (4), Tests 59 passed (59)", none skipped. `renderLookup.db.test.ts` on its own with the verbose reporter: 11 passed. The cluster was stopped and dropped afterwards.
- `pnpm build`: exit 0, "built in 368ms".
- `server/ai/renderRoute.db.test.ts` is unchanged in the diff and passes, so the POST refactor keeps its behaviour.

### Acceptance criteria
- [x] The lookup's cost equals what POST would charge (13 new, 0 cached or no garment) (DB test). Evidence: `server/ai/renderLookup.db.test.ts:247` (new outfit costs 13 and POST debits 13; the cached lookup costs 0, POST debits 0 and returns the same renderId), `:266` (no garment: costs 0, POST debits 0), `:287` (stale: costs 0, POST debits 0), `:301` (only a pending row: costs 13). Each case asserts `lookup.cost === balanceBefore - balanceAfter`. POST and GET share `resolveRender` (`server/ai/renderLookup.js:22`) and `renderCost` (`server/ai/renderPlan.js:73`), so the two prices match by construction. The pure rule is tested at `server/ai/renderPlan.test.ts` › "renderCost (F-711.5.1)".
- [x] The lookup makes no provider, Drive, limiter or credit call (test). Evidence: `renderLookup.db.test.ts:313` (0 fetches, Drive read/create counts unchanged, no new credit_ops / ai_spend_ops / tryon_renders row, balance unchanged) and `:327` (25 lookups, then a POST still gets 200, not 429). Static guard: `server/ai/cutover.test.ts` › "renderLookup.js never names the provider, Drive, slots, limiter, ledger or claim helpers".
- [x] User B gets 404 for user A's items (test). Evidence: `renderLookup.db.test.ts:335` (B gets 404 not_found, a mix of own and foreign items gets 404, A gets 200) and `:347` (B never sees A's render).
- [x] `/api/ai/credits` returns `costs.outfit_render === 13` and the image key/cap flags (test). Evidence: `server/ai/creditsRoute.test.ts` exact-shape test (`costs: {photo_fill:1, suggest:1, outfit_render:13}`, `render: {provider:"openai", capReached:false}`), plus tests that the provider flags and cap flags are independent per provider. Against real Postgres: `server/ai/creditsRoute.db.test.ts` (render.provider is null before the key is put and "openai" after; render.capReached is true at CAP − est + 1 while the text capReached stays false).

Ming verification after merge: none (from the plan).

### Implementer's points
- **(a) Out-of-plan change to `server/ai/credits.test.ts` (creditMath import guard now also allows `renderPlan.js`): accepted.** The approved plan says `renderPlan.js` imports `CREDIT_PRICES` from `./creditMath.js`, so the old guard could not pass without this change. Importing from `credits.js` instead would break the other guard in the same test, the one that limits who imports `credits.js`, and would pull the ledger into a pure module. The guard still compares against an exact sorted list (`["credits.js", "renderPlan.js"]`), so it stays strict, and the reason is commented in the test. impl-log justifies it under Out-of-plan files.
- **(b) The "archived" test uses status `stored`: accepted.** `item_status` is `('active','stored','laundry','lent','out')` (`db/migrations/20261110120000_init.sql:19-20`), so it has no `archived`. `loadRenderSources` filters on `i.status = 'active'` (`server/ai/renders.js:174`), so any non-active status tests the same path. The test name says "non-active (stored)" (`renderLookup.db.test.ts:357`), and the README writes "not an active outfit item".
- **(c) `renderLookup.js` header says "rate limit" instead of "limiter": accepted.** The plan's static guard regex in `cutover.test.ts` matches `limiter` anywhere in the source, comments included. "rate limit" means the same thing and does not weaken the guard. The guard still catches any real `ai.limiter` use.

### Issues
None.

### Scope
Changed files: `server/ai/renderLookup.js` (new), `renderPlan.js`, `renderRoute.js`, `creditsRoute.js`, `spend.js`, `server/api.js`, `server/test/fake-ai.ts`, `server/README.md`, the test files named in the plan, and `work/tickets/F-711.5.1/{impl-log.md,ticket.md}`. All of them are in the plan's file list, except `credits.test.ts`, which is justified (see (a)). The changed High paths (`server/**`) are all named in the plan, and the plan was approved (M-66). No `src/`, migration or `.env*` change.

### Rules (CLAUDE.md)
No violations found.
- R1: no client change.
- R3/R4: the lookup returns only the caller's item ids and an RLS-scoped render id. The test at `renderLookup.db.test.ts:386` checks that responses and logs contain no photo id or Drive id.
- R5: the cost is computed, never stored.
- R7: the diff stays within the plan.
- R8: the pure `parseRenderQuery` and `renderCost` have unit tests, and so does `capReached` with a kind (`spend.test.ts`, `spend.db.test.ts`).

### Code notes (correctness)
- POST refactor (`renderRoute.js:106-123`): the old check order (not_found, then not_configured, then bad_outfit) is kept. The old early return for no garments and the old "latest && !redraw" hit are now one branch, `renderCost(r, {redraw}) === 0`, with the same outputs. `baseKey` is only narrowed after the free branch, where garments ≥ 1. The slot, limiter and claim path is unchanged.
- `spend.capReached({kind})` (`spend.js:183-191`) validates the kind the same way `reserve` does (lines 96-97). Without a kind, the behaviour is unchanged. The DB test shows it matches `reserve` exactly at the boundary.
- `parseRenderQuery` rejects repeated keys (duplicates count in `keys.length`) and unknown keys, and delegates to `parseRenderBody`. A percent-encoded comma decodes to a comma, which is equivalent input, and trailing empty ids are rejected.

### Blockers from review agents
None (to be filled by the orchestrator from `security-review.md` if a security audit runs).

### Nits (do not block)
- `spend.js:185` repeats the kind check from `reserve` (`spend.js:96`). A small shared `assertKind` helper would keep the two in sync.
- `creditsRoute.test.ts` uses `as any` in the two new `get` helpers. A narrow type, as the neighbouring tests use, would be tidier.

### Follow-ups (out of scope)
- F-711.6: relax the `cutover.test.ts` guard that forbids `api/ai/render` in `src/`; parse `costs.outfit_render` and `render` on the client.
- Optional rate limit for the lookup if abuse ever shows (A5).
