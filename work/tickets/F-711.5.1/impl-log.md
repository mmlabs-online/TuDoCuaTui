
## Attempt 1

### Files touched
- `server/ai/renderLookup.js` (new): `resolveRender` and `handleRenderLookup`. Required: AC1-AC3.
- `server/ai/renderPlan.js`: `parseRenderQuery`, `renderCost` (price from `creditMath.js`). Required: one cost rule, R8.
- `server/ai/renderRoute.js`: POST uses `resolveRender` and `renderCost`; unused imports dropped. Required: "by construction".
- `server/ai/creditsRoute.js`: `costs.outfit_render`, `render {provider, capReached}` (A1). Required: AC4.
- `server/ai/spend.js`: `capReached` takes optional `kind` (A2). Required: a correct image cap flag.
- `server/api.js`: `allow: "GET, POST"`, GET dispatch to `handleRenderLookup`.
- `server/test/fake-ai.ts`: `capReached` / `has` accept a per-provider map, `capChecks` carries `kind`.
- `server/README.md`: new paragraph after the POST render paragraph.
- Tests: `server/ai/renderLookup.db.test.ts` (new), `renderPlan.test.ts`, `creditsRoute.test.ts`, `creditsRoute.db.test.ts`, `spend.test.ts`, `spend.db.test.ts`, `cutover.test.ts`.

### Tests added
All listed in the plan. Names follow the plan (the "archived item" case uses status `stored`, because `item_status` has no `archived`).

### Checks
- `pnpm typecheck`: clean.
- `pnpm format:check`: "All matched files use the correct format."
- `pnpm test` with TEST_DATABASE_URL (Postgres 16, port 55442, scram-sha-256): Test Files 194 passed (194), Tests 2799 passed (2799). DB test files run, not skipped (4 DB files re-run on their own: 59 passed, none skipped).
- `pnpm build`: OK.
- `renderRoute.db.test.ts` passes unmodified.

### Out-of-plan files
- `server/ai/credits.test.ts`: the guard "only credits.js imports creditMath.js" now also allows `renderPlan.js`, which imports `CREDIT_PRICES` from `creditMath.js` as the plan specifies. Alternative (not taken): take the price from `credits.js`, which breaks the other guard in the same test.

### Follow-ups
- F-711.6: relax the `cutover.test.ts` guard on `api/ai/render` in `src/`; client parsing of `costs.outfit_render` and `render`.
- Optional lookup rate limit (A5).

### Scope self-check
Only plan files plus `credits.test.ts` (above). No `src/`, migration or `.env*` change; OPENAI_API_KEY unset; no real OpenAI call.
