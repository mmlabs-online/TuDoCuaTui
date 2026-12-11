## Attempt 1 — 2026-12-11
Verdict: PASS

### Checks (run by reviewer)
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm typecheck`: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`)
- `pnpm test` (TEST_DATABASE_URL=postgres://postgres@localhost:5433/postgres): "Tests 1 failed | 2616 passed (2617)". The only failure is `server/migrate.cli.test.ts > ... > exit 1 on wrong password`, the known environment-only failure (local trust auth), unrelated to this diff. This matches impl-log.
- `pnpm build`: exit 0, "built in 338ms"

### Acceptance criteria
- [x] No test store defines `getSecret`; `rg -n 'getSecret' server src` returns nothing. Evidence: `rg` shows only `server/ai/cutover.test.ts:30` and `:32`, the guard Ming allowed (Q7, 2026-12-11). Stubs, counters and assertions are gone from `server/ai/tagPhoto.test.ts` and `server/ai/suggestOutfits.test.ts`. Both suites and `cutover.test.ts` are green.
- [x] `parseRequest` no longer accepts `apiKey`, other fields behave as before, parity test is green. Evidence: `src/shared/ai/validate.ts:30` (type has no `apiKey`), `:50` (allowed keys `action, provider, model`), `:52` (request has exactly those fields). `src/shared/ai/validate.test.ts:59-62`: save with `apiKey` returns `{ ok: false, code: "bad_request" }`. The `{provider, model}` ok case just above it is unchanged. `server/ai/parity.test.ts` is green and does not use `parseRequest`.
- [x] `createHttpAiSettings` has no unused parameter and the existing client tests are green. Evidence: `src/data/aiSettings.ts:31` is `call(method, path)` and `:36` is `headers: { Accept: "application/json" }`. Both callers passed no body, so the request is unchanged. `src/data/aiSettings.test.ts` is green, including "get and deleteKey use the right method, path and request options".
- [x] All checks pass. See above. The one failure is the known environment-only one.

### Issues
None.

### Scope
Changed code files: `server/ai/tagPhoto.test.ts`, `server/ai/suggestOutfits.test.ts`, `src/shared/ai/validate.ts`, `src/shared/ai/validate.test.ts`, `src/data/aiSettings.ts`. The plan names all of them. `server/ai/parity.test.ts` was left untouched, as the plan expected. The other changes are the ticket work files. The High path `server/**` is touched only in the two test files the plan named, and the plan was approved by Ming on 2026-12-11. No behaviour change in production code: `parseRequest` has no production caller (`server/ai/validate.js:2`), and the client never sent a body.

### Rules (CLAUDE.md)
No violations found. R7: diff stays inside the plan. R8: checks green, and the changed validation logic has updated unit tests.

### Blockers from review agents
None.

### Nits (do not block)
- The ticket's criterion 1 wording ("returns nothing") is still literally false because of the cutover guard. Ming's Q7 answer covers this.

### Follow-ups (out of scope)
- `parseRequest` (and `AiRequest`) in `src/shared/ai/validate.ts` has no production caller. Removing it entirely could be a later cleanup (the plan's Assumptions mention this).
