# Review — T-037

## Attempt 1 — 2026-12-17
Verdict: PASS

Reviewed: branch `claude/amazing-einstein-mnnup0`, implementation commit 4a4684e, `git diff origin/main...HEAD`. Q1 = A (Ming, batch 2026-12-16-1).

### Checks (run by reviewer)
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm typecheck` (`tsc --noEmit && tsc -p tsconfig.server.json`): exit 0, clean.
- `pnpm test` (TEST_DATABASE_URL set to a throwaway Postgres 16 under /var/tmp with password auth, stopped and removed afterwards): exit 0, "Test Files 235 passed (235), Tests 3546 passed (3546)". No flakes this run. Matches impl-log.
- `pnpm build`: exit 0, "built in 720ms".
- Regression: with `server/ai/providerErrors.js` swapped for `origin/main`'s version, `vitest run server/ai` fails with "Tests 11 failed | 744 passed". The 11 failures are exactly the new and updated rows: claude.test.ts x2, gemini.test.ts x2, paidCall.test.ts x2, providerErrors.test.ts x3, suggestOutfits.test.ts x2. The OpenAI rows pass on main too, which shows the pin keeps OpenAI's behaviour unchanged. The file was restored and `git status` is clean.

### Acceptance criteria
- [x] A Claude 400 on a suggestion does not call Gemini, refunds the credits and logs the code. Evidence: `server/ai/providerErrors.js:16-17` (400 → `internal`, which is not in `FALLBACK_CODES`). `server/ai/suggestOutfits.test.ts:1082` checks a single Claude fetch, a `[500, "internal"]` response, credits `["reserve:suggest","refund"]`, balance 1000, settles `["internal"]`, and the log `{code:"internal", provider:"claude", fallback:false, primaryCode:null}`. `server/ai/paidCall.test.ts:672` checks providers `["claude"]`, refunded with errorCode `internal`, and the answer `[fail, 500, internal]`. All pass.
- [x] A Claude 529 maps to `provider_rate_limited` and falls back once to Gemini. Evidence: `providerErrors.js:19-20` and `providerErrors.test.ts:25`. `suggestOutfits.test.ts:1102` checks two fetches (Claude, then Gemini), a 200, settles `["provider_rate_limited","ok"]`, and `primaryCode: "provider_rate_limited", fallback: true`. `paidCall.test.ts:683` checks providers `["claude","gemini"]` and one commit. All pass.
- [x] Unknown 5xx statuses still map to `provider_unavailable`. Evidence: the table rows 500/502/503/504/599 (`providerErrors.test.ts:20-24`) and 0/402/408/413/418, plus the existing "claude 503 -> gemini answers" route test, which still passes unchanged.
- [x] Tests cover each status in `mapClaudeError` and the fallback decision in `paidCall`. Evidence: the full status table; `providerErrors.test.ts:40` ties the mapper to `FALLBACK_CODES` (Claude 400 and Gemini 400 `other` are not in it, 529 is); the `paidCall.test.ts:632` matrix row `["internal", 1]`; and the two `paidCall` cases above.
- [x] Checks green (see above).

### Scope
- Code changed: `server/ai/providerErrors.js` and 5 test files. All of them are in the plan's file list. `paidCall.js`, `claude.js`, `gemini.js`, `catalog.js` and `copy.ts` are unchanged, as the plan says.
- Changes in `gemini.test.ts:153` and `:402` (an oversized 400 error body now maps to `internal`): **inside the plan and correct.** The body is longer than `MAX_ERROR_BYTES`, so `geminiReasonOf` cannot read the reason. It becomes "other", and per A5 a 400 with reason "other" maps to `internal`. The plan explicitly allows updating any existing row that asserts the old 400 mapping ("updates that row only and records it"), and impl-log records it. One consequence: a Gemini 400 `API_KEY_INVALID` whose body is too large to read now reports `internal` instead of `provider_unavailable`. Both codes were already wrong for that case, and the new code is not a fallback code. Accepted.
- `mapOpenAiError`'s narrowed return type (`providerErrors.js:97-105`): **inside the plan and correct.** The plan requires pinning OpenAI 400/529 to `provider_unavailable`. Once `mapClaudeError`'s union gained `internal`, `openai.js:255,330` would not typecheck. The cast is sound because the only status that `mapClaudeError` maps to `internal` (400) returns before the cast (`:102`). The runtime behaviour matches origin/main (proved by the regression run). This is a type-only consequence of a planned change, not a scope expansion.
- `work/batches/2026-12-16-1.md`, `work/tickets/T-036/ticket.md` and `work/tickets/T-037/ticket.md` changes are orchestrator bookkeeping (commit 36cc9d0), not implementer scope.
- No High path from CLAUDE.md is touched. The plan treats `server/**` as High, and the plan was approved.

### Issues
None.

### Rules (CLAUDE.md)
No violations found. R7: the diff stays within the plan. R8: the pure mapper logic has table tests and the checks are green. R3: no provider message is read or logged, and the log line gains no field. R6: no new copy, because `internal` and `provider_rate_limited` already have Vietnamese notes.

### Blockers from review agents
None.

### Nits (do not block)
- `work/tickets/T-037/ticket.md` `## Handoff` still shows `Status: BLOCKED` (from the planning run). The orchestrator should update it when it records this run.
- The optional route case "gemini primary 400 -> no claude call" was not added. It was optional in the plan, and the mapper plus fallback-set tests cover it.

### Follow-ups (out of scope)
- 413 and 402 (`billing_error`) still map to `provider_unavailable` and fall back (plan A3, A9).
- Optional `providerStatus` log field to tell a Claude 400 apart from other `internal` errors (A4).
- If Claude ever serves photo fill, one 529 sets `AI_BATCH_OFF` for the rest of the batch (A7).
