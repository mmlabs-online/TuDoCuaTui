## Attempt 1 — 2026-12-13
Verdict: PASS

Scope reviewed: slice F-711.6.1 (data layer) only, code diff `git diff f61f4e9 d090c3f` (commit d090c3f), judged
against the slice ACs in plan.md. Split approved by Ming with defaults A1–A16.

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm test` with `TEST_DATABASE_URL` pointing at a throwaway PG16 cluster (port 55448, scram-sha-256 over TCP, OPENAI_API_KEY unset): exit 0, "Test Files 197 passed (197)", "Tests 2860 passed (2860)", no tests skipped (the log has no "skipped" line). The cluster was stopped and dropped afterwards.
- `pnpm build`: exit 0, "built in 723ms"
- My results match impl-log.md (197 files / 2860 tests, 0 skipped).

### Acceptance criteria
- [x] 1 lookup GET `${base}/ai/render?items=a,b&character=nu`, read-only, `cache: no-store`, Accept JSON, no body; cost/renderId/stale/notShown passed through unchanged (13 and 0). Evidence: `src/data/aiRender.test.ts` "sends GET with items and character", "returns the server cost unchanged (13)/(0)", 8 bad-shape cases. Matches the server body at `server/ai/renderLookup.js:102-107` and the query parser at `server/ai/renderPlan.js:51-64`.
- [x] 2 render POST body is exactly `{itemIds, characterId, redraw}`, built field by field (`src/data/aiRender.ts:155-168`); `Idempotency-Key` = opKey; opKey is a required positional parameter with no default (`aiRender.ts:43`, typecheck green). Evidence: "posts exactly itemIds, characterId, redraw with the given Idempotency-Key", "sends only the three fields even if the caller passes more", "parses the result, including renderId null". Matches `server/ai/renderRoute.js:87-123`.
- [x] 3 Error mapping: HTTP error → `AiSettingsError(status, code, requestId)`; unknown code → internal; non-JSON → internal with status; fetch rejection → `(0, "network")`; abort rethrows; ApiError 401 from authFetch → `unauthorized`; one fetch per call. Evidence: the "maps %i %s with requestId" table (402 x2, 503 x2, 409, 502, 500), "unknown code maps to internal; non-JSON error keeps the status", "network failure maps to network; abort rethrows", "401 after refresh maps to unauthorized", "makes one fetch call per render() call". The refresh-then-401 path itself is covered by `src/data/authFetch.test.ts:106` (see nit 1).
- [x] 4 characters parses `{id, version|null, ready}` in server order; bad shape → internal. Evidence: "parses the list in server order", 5 "rejects bad shape" cases.
- [x] 5 image GETs `${base}/renders/<encoded id>`, keeps `image/webp` and `image/jpeg` blob types, rejects non-image and 503 with `ApiError`. Evidence: "keeps image/webp type", "keeps image/jpeg type", "rejects a non-image content type with ApiError", "rejects 503 with ApiError".
- [x] 6 `parseCreditView` returns `costs.outfit_render` and `render {provider: "openai"|null, capReached}` as required fields; the existing fields are unchanged (`src/data/aiCredits.ts:34-62`). Evidence: `src/data/aiCredits.test.ts` "parses outfit_render and render flags", "rejects missing or invalid render fields" (missing render, provider "claude", non-boolean capReached, missing outfit_render). Matches `server/ai/creditsRoute.js:34-48`.
- [x] 7 Boundary guard: `src/data/aiRender.boundary.test.ts` (3 tests) passes. `server/ai/cutover.test.ts` is unchanged in the diff and passes in the full run. No `server/**` file is touched.
- [x] 8 Checks green (above).

Scope: every changed source file is in the plan's file list (the 7 fixture files fall under "Fixtures of other tests that build a CreditView", and they are fixture-only diffs). No High path is touched. `work/tickets/F-711.6/ticket.md` changes only the State field.

### Issues
#### Issue 1 — 🟡 should-fix — error class of `image()` transport failures
- **Where**: `src/data/aiRender.ts:107-121` (shared `send`), used by `image` at `src/data/aiRender.ts:172-182`
- **Expected**: plan.md Approach step 2 says image errors are `ApiError(status, code)` "because the image codes … are not AI codes and must not appear as AI errors".
- **Actual**: non-2xx and non-image responses raise `ApiError` (AC 5 is met). A network failure or an auth-lost 401 on `image()` goes through `send` and raises `AiSettingsError(0, "network")` / `AiSettingsError(401, "unauthorized")`, so the slice-3 hook has to handle two error classes for one call.
- **Fix instruction** (now or as the first step of F-711.6.3; it does not block this slice): in `image`, call `authedFetch` directly instead of `send`, rethrow on abort, let `ApiError` pass through, and map other rejections to `new ApiError(0, "network")`. Add one test, "image network failure rejects with ApiError(0, network)".

### Rules (CLAUDE.md)
No violations found. R1: the network code is only in `src/data/aiRender.ts`, and the new guard enforces it. R3: no secrets, since the bearer comes from `createAuthedFetch`. R6: no UI copy. R7: stays inside the plan. R8: every new parser and client method has unit tests. R2, R4, R5 and R9 are not affected.

### Blockers from review agents
None.

### Nits (do not block)
- 1. `aiRender.test.ts:142` "401 after refresh maps to unauthorized" uses `getToken: async () => null`, so fetch is never called. It tests the token-less path, not a refresh. The client branch is the same `ApiError(401)` one, and authFetch covers the real refresh path. Either rename the test or have getToken return a token and fetch return 401 twice.
- 2. `aiRender.ts:180`: `photoUrls.ts` lower-cases the content type before `startsWith("image/")`; this file does not. Harmless, because the server sends lowercase.
- 3. The impl-log "Scope self-check" says "not committed", but the attempt is commit d090c3f.

### Follow-ups (out of scope)
- Reword the comment at `server/ai/cutover.test.ts:75` in the next server ticket (from impl-log, A8).
- `parseCreditView` now requires `render`/`outfit_render` (A10), so the credit panel needs a server with F-711.5.1 or later. This matters only if the frontend is ever deployed ahead of the server.
