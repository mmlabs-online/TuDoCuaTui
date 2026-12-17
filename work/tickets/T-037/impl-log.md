## Attempt 1 — 2026-12-17

Q1 = A (Ming): Claude 400 -> `internal` (no fallback, refund); 529 -> `provider_rate_limited`. Plan line references adapted to current main (T-039 `claudeReady: true` used in the new route cases; T-036 irrelevant).

### Files touched
| File | Required because |
|---|---|
| server/ai/providerErrors.js | mapClaudeError 400 -> internal, 529 -> provider_rate_limited; mapGeminiError non-key 400 -> internal; mapOpenAiError pinned (400, 529 stay provider_unavailable) with its own return type (excludes "internal", needed so openai.js still typechecks) |
| server/ai/providerErrors.test.ts | Updated mapper tables; new "400 and 529 against the fallback set" test |
| server/ai/claude.test.ts | Existing rows asserted old mapping (tag HTTP errors; suggest non-2xx) plus 400/529/503 rows |
| server/ai/gemini.test.ts | ERROR_CASES 400 rows -> internal; also lines 153 and 402 (oversized 400 error body, reason "other") now `internal` |
| server/ai/paidCall.test.ts | Claude 400 / 529 cases via real mapClaudeError; `["internal", 1]` matrix row |
| server/ai/suggestOutfits.test.ts | Route cases "claude 400 -> no gemini call..." and "claude 529 -> gemini answers once..." |

### Tests added / changed
- providerErrors.test.ts › maps Claude statuses (400, 529, 504, 599, 402, 413), maps Gemini statuses (400 other -> internal), OpenAI (529 added), "400 and 529 against the fallback set"
- claude.test.ts › tag: HTTP errors; suggest: non-2xx is mapped by mapClaudeError
- gemini.test.ts › ERROR_CASES, check/tag oversized-error expectations
- paidCall.test.ts › Claude 400 never falls back; Claude 529 falls back once; fallback matrix row internal
- suggestOutfits.test.ts › claude 400 -> no gemini call; claude 529 -> gemini answers once
- Not added: optional "gemini primary 400 -> no claude call" route case (optional in plan; mapper and fallback-set tests cover it).

Regression first: tests were written before the fix and `vitest run server/ai` failed with 11 failures (claude x2, gemini x2, paidCall x2, providerErrors x3, suggestOutfits x2). After the fix all pass.

### Checks (actual output summary)
- typecheck: tsc --noEmit && tsc -p tsconfig.server.json clean (first attempt failed in openai.js on the return type; fixed by narrowing mapOpenAiError's type)
- format:check: All matched files use the correct format.
- test (TEST_DATABASE_URL set, throwaway Postgres 16, stopped and removed): Test Files 235 passed, Tests 3546 passed (3546); no flakes hit
- build: built in 596ms

### Out-of-plan files
None. (gemini.test.ts lines 153/402 are in a planned file but beyond the ERROR_CASES rows named in the plan.)

### Follow-ups (noticed, not done)
- 413 / 402 stay provider_unavailable (A3, A9).
- Optional `providerStatus` log field (A4).

### Scope self-check
- Could the diff be smaller? No.
- Diff size: +102 / -13 lines across 6 files (before this log). Not committed.
