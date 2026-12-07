## Attempt 1 — 2026-12-01
Verdict: PASS

### Checks (run by reviewer)
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm typecheck`: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`).
- `pnpm test`: exit 0, Test Files 160 passed | 15 skipped (175); Tests 2188 passed | 297 skipped (2485).
- `TEST_DATABASE_URL=postgres://postgres:pw@localhost:55432/postgres pnpm test`: exit 0, Test Files 175 passed (175); Tests 2485 passed (2485).
- `pnpm build`: exit 0, built OK.
These match the impl-log numbers.

### Acceptance criteria
- [x] Occasion is checked against the enum, and free text gets 400. Evidence: `server/ai/outfitSuggest.js:85` (exact string, `SUGGEST_OCCASIONS.includes`, no trim and no case folding). Unit tests `parseSuggestBody › accepts each of the five occasion ids, with and without avoidIds` and `› rejects occasion that is not an enum id` (labels, NFD, trailing space, upper case, "", null, 5, [], {}, "toString", "__proto__"). Route rows in `request guards` (`"Đi làm"`, `null`, `"party"`) give 400 `bad_request`. All green.
- [x] At most 20 candidates reach the provider, enforced on the server. Evidence: `SUGGEST_LIMITS.candidates: 20` (`server/ai/outfitSuggest.js:9`). Unit test `› accepts 20 candidate ids, rejects 21 (also when they dedupe to 20)`. Route test `candidates › 21 candidate ids -> 400 before any DB query or reserve; 20 -> 200 with aliases i1..i20 and no i21` asserts no query, no credit log and no fetch for 21. All green.
- [x] The suggestion request has no image data (tested on the outgoing provider payload). Evidence: route test `shared key and credits › outgoing provider payload is text only, without and with occasion`. It parses `fetches[0].init.body`, checks that every part has only the key `text`, and checks that the body has no inline_data, inlineData, file_data, fileData, image/ or /9j/. Green.
- [x] A request without `occasion` (older bundle) is still accepted. Evidence: the edited accept test expects `occasion: null`. Prompt test `› without occasion the prompt has no Occasion line and the header lines are unchanged`. The idempotency hash leaves `occasion` out when it is unset (`server/ai/suggestOutfits.js:91-97`), so old hashes stay the same. The existing `BODY` route tests still pass.
- [x] All checks pass. See Checks above.

### Scope
Changed files: `server/README.md`, `server/ai/outfitSuggest.js`, `server/ai/outfitSuggest.test.ts`, `server/ai/parity.test.ts`, `server/ai/suggestOutfits.js`, `server/ai/suggestOutfits.test.ts`, plus ticket work files. Every one is in the plan's file list. The High path `server/**` is named in the plan, and Ming approved the plan (batch 2026-12-01-1). There is one documented deviation: `parity.test.ts` does not check the cap against `AI_CANDIDATE_CAP`, because importing `suggest.ts` broke the server tsconfig. Instead, `outfitSuggest.test.ts` asserts `SUGGEST_LIMITS.candidates === 20`. Plan Approach step 4 allows this fallback, and impl-log records the reason.

### Issues
None.

### Rules (CLAUDE.md)
No violations found. R1: no client change. R3: no secrets, and the logs keep their fixed fields. R6: the Vietnamese labels stay in `src/constants/occasions.ts`, and the server uses only ids and fixed English hints. R7: changes stay inside the plan. R8: the new parse and prompt logic has unit tests. D53 is unchanged: the test asserts that a suggestion with an occasion still costs 1 credit.

### Blockers from review agents
None. security-ai-generated-code-auditor ran (Areas `security`, paths `server/`): PASS, no 🔴, see security-review.md Attempt 1.

### Nits (do not block)
- `server/ai/suggestOutfits.js:5`: the added sentence makes this header comment line much longer than the lines around it (oxfmt does not reflow comments). Rewrap it when the file is next touched.
- The "without occasion" prompt test compares only the first three header lines plus `occasion: null` against no occasion. It does not compare against a full literal snapshot of the pre-change prompt. The plan allowed this, and it is enough because the only change is a conditional empty string.

### Follow-ups (out of scope)
- Lower the `KIND_CEILINGS` input ceiling for suggest now that the cap is 20 (from impl-log; D53 unchanged).
- F-707.3 must build its cache key from `parsed.value.occasion` and use the same hash shape (plan contract notes).
