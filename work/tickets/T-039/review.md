# Review — T-039

## Attempt 1 — 2026-12-16
Verdict: REWORK

### Checks (run by reviewer)
Branch `claude/amazing-einstein-mnnup0` at 6755d52, diff `origin/main...HEAD`. DB tests ran against a throwaway PG16 (`TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres`), which was stopped and removed afterwards.
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm typecheck`: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`)
- `pnpm test`: exit 0, "Test Files 235 passed (235), Tests 3535 passed (3535)". A separate run of `isolation.db.test.ts`, `config.test.ts`, `shared.test.ts` and `index.cli.test.ts` gave 4 files and 49 tests passed, none skipped, so the DB suite really ran.
- `pnpm build`: exit 0, "built in 404ms"
- These results match impl-log Attempt 1.

### Acceptance criteria
- [x] AC1 (unset, provider claude or unset: Gemini only, Claude key never read, no fallback). Evidence:
  - `server/ai/shared.js:38-43`: when not ready, `suggest` is `[gemini]`.
  - `server/app.js:115-118`: the default fails closed (`=== true`).
  - `shared.test.ts:33` (not-ready table).
  - `paidCall.test.ts:836` (`appKeys.calls` equals `["gemini"]`, one reserve).
  - `suggestOutfits.test.ts:1013`, `:1024` and `:1039` (both keys stored, one Gemini fetch, `appKeys.calls` never contains `claude`, no fallback on a Gemini 503, balance unchanged).
- [x] AC2 (unset, provider gemini: Gemini only). Evidence: the same `shared.test.ts` table and the `suggestOutfits.test.ts:1039` loop over `gemini`.
- [~] AC3 (`=1`: behaviour exactly as after F-712.2). The code is correct: when ready, `shared.js:39-42` gives the same `[p, other]` chain. The F-712.2 Claude-path tests at `suggestOutfits.test.ts:983-1150` opt in with `claudeReady: true`. However, the log-shape regression test lost its Claude and fallback coverage. See Issue 1.
- [x] AC4 (any other value exits 2, value never printed). Evidence:
  - `config.js:40-45`: exact `"1"`, fixed message.
  - `config.js:56-61`: parsed inside the `try`, so it is checked even with AI off, and `AI_KEK` is still deleted.
  - `config.test.ts` table.
  - `index.cli.test.ts:220` (`yes-ready-x`, `true`, `""`, `"1 "`: exit 2, fixed stderr, value absent).
- [x] AC5 (one off line at start, no values). Evidence: `config.js:64-66` and `index.js:57`. `index.cli.test.ts:229` checks that the off line is present without `=1`, the KEK is absent, and the line is gone with `=1`.
- [x] AC6 (checks green including DB tests, harness explicit). Evidence: the checks above, and `isolation.db.test.ts:416` sets `claudeSuggestReady: false`. A grep of `kindTargets(` and `suggestProvider:` shows that every production caller passes the flag (only `app.js:115`).

Ming verification after merge (not reviewer's; carry into the PR):
- With the variable unset, the start log shows `claude suggestions off (TUDO_CLAUDE_SUGGEST_READY not set)`, and a real suggestion logs `provider:"gemini", fallback:false`.
- After `TUDO_CLAUDE_SUGGEST_READY=1` and a restart, the off line is gone, and a suggestion logs `provider:"claude"` (provider `claude` or unset).

### Issues
#### Issue 1 — 🔴 blocker — test regression / AC3 evidence
- **Where**: `server/ai/suggestOutfits.test.ts:1169-1197`, test "ai_suggest log keys per path: exactly the fixed set; no key, names, reasons or result". Its servers `a` (:1171), `b` (:1174), `c` (:1180) and `d` (:1183-1187) all use `suggestProvider: "claude"` without `claudeReady: true`.
- **Expected**: Plan.md says: "Every test in the F-712.2 provider block that expects a Claude call or Claude fallback sets `claudeReady: true`". This test is in that block (`describe` at :969). Its comments say it covers primary ok on Claude, Claude-to-Gemini fallback plus replay plus cache hit, both fail, and a missing primary key. It is the only test that checks the exact `ai_suggest` key set (`FIELDS`, :977 and :1192). It is also the only test that checks the shared key never shows up in the logs on those paths.
- **Actual**: Under the new fail-closed default, all four servers run a Gemini-only chain:
  - `a` and `d` make a plain Gemini call.
  - `b` and `c` make a single Gemini call (`b` succeeds, `c` fails).
  - No log line has `fallback: true`, a non-null `primaryCode` or `provider: "claude"`.

  The test still passes, so the exact-key-set and no-secret checks for the Claude and fallback paths have been lost without any signal.
- **Fix instruction**: Add `claudeReady: true` to the four `start({...})` calls at `suggestOutfits.test.ts:1171`, `:1174`, `:1180` and `:1183`. To stop this from happening again silently, add the following after the key-set loop (about :1194):
  - `expect(all.some((l) => l.fallback === true)).toBe(true)`
  - `expect(all.some((l) => l.provider === "claude")).toBe(true)`

  Re-run `pnpm test`.

### Rules (CLAUDE.md)
- No violations found.
- R1, R2, R4, R5, R6 and R9 are not touched: no client, schema or UI change.
- R3 / secrets: the messages and the log line contain only variable names (`config.js:44`, `:66`). No `.env*` value is involved, and `.env.example` gains only a name.
- R7: every changed source file is in the plan's file list. `work/batches/2026-12-16-1.md` and `work/tickets/T-035/ticket.md` come from the orchestrator commit 88a4a56, not from the implementation.
- R8: the new pure logic (`loadClaudeSuggestReady`, `kindTargets`) has unit tests.
- High paths: everything under `server/**` was named in the approved plan.

### Blockers from review agents
None.

### Nits (do not block)
- `server/ai/suggestOutfits.test.ts:1047`: `toBeGreaterThanOrEqual(500)` is loose. Asserting the exact status and code for a Gemini 503 (e.g. 502 or `provider_unavailable`) would be stricter.
- `server/ai/shared.js:4` and `server/ai/suggestOutfits.js:6-7`: the comment lines are long or oddly wrapped after the edit. The formatter accepts them.

### Follow-ups (out of scope)
- Show the readiness state in `/readyz` or the admin AI view (the admin can still store the Claude key and see `hasKey`). This comes from the consult's Risk 4 and Open question 3.
- Add a one-line D63 note to F-712.2 in `docs/feature-list.md:382` if Ming wants it (A8).

## Attempt 2 — 2026-12-16
Verdict: PASS

### Checks (run by reviewer)
Branch `claude/amazing-einstein-mnnup0` at d2f03a4, diff `origin/main...HEAD`. DB tests ran against a throwaway PG16 (`TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres`, under `/var/tmp`), which was stopped and removed afterwards.
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm typecheck`: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`)
- `pnpm test`: exit 0, "Test Files 235 passed (235), Tests 3535 passed (3535)". No flakes in this run. A separate run of `isolation.db.test.ts` and `suggestOutfits.test.ts` gave 2 files and 79 tests passed with none skipped, so the DB suite really ran.
- `pnpm build`: exit 0, "built in 393ms"
- These results match impl-log Attempt 2.

### Attempt 1 blocker
- Issue 1 is fixed. `server/ai/suggestOutfits.test.ts:1169-1213`: all four `start()` calls (`a` :1171, `b` :1178, `c` :1188, `d` :1195) now pass `claudeReady: true`. The new assertions `all.some((l) => l.fallback === true)` (:1209) and `all.some((l) => l.provider === "claude")` (:1210) make sure the Claude and fallback paths are really exercised. The exact key-set check and the no-secret check now cover those paths again.
- Every other test in the F-712.2 block that expects a Claude call or a Claude fallback opts in with `claudeReady: true` (:984, :1060, :1085, :1099, :1117, :1129, :1147). The not-ready tests (:1013, :1025, :1039) deliberately leave it out.
- The Attempt 1 nit was also addressed. `suggestOutfits.test.ts:1047` now asserts exactly `502` for a not-ready Gemini 503. This is a test-only tightening inside a planned file.

### Acceptance criteria
- [x] AC1: evidence unchanged from Attempt 1 (`shared.js:38-43`, `app.js:115-118` fail-closed, `shared.test.ts:33`, `paidCall.test.ts:836`, `suggestOutfits.test.ts:1013`, `:1025`, `:1039`).
- [x] AC2: the `shared.test.ts` table and the gemini case of the `suggestOutfits.test.ts:1039` loop.
- [x] AC3: when ready, `shared.js:39-42` gives the F-712.2 `[p, other]` chain. The Claude-path tests listed above pass, and the log-shape test now proves the Claude and fallback paths (:1209-1210).
- [x] AC4: `config.js:40-45` and `:56-61`, the `config.test.ts` table, `index.cli.test.ts:220`.
- [x] AC5: `config.js:64-66`, `index.js:57`, `index.cli.test.ts:229`.
- [x] AC6: all checks green including the DB suite. `isolation.db.test.ts:416` sets `claudeSuggestReady: false`. The only production `kindTargets(` caller is `app.js:115`.

Ming verification after merge (not reviewer's; carry into the PR):
- With the variable unset, the start log shows `claude suggestions off (TUDO_CLAUDE_SUGGEST_READY not set)`, and a real suggestion logs `provider:"gemini", fallback:false`.
- After `TUDO_CLAUDE_SUGGEST_READY=1` and a restart, the off line is gone, and a suggestion logs `provider:"claude"` (provider `claude` or unset).

### Scope
- Attempt 2 changes only `server/ai/suggestOutfits.test.ts`, `impl-log.md`, and the `ticket.md` state line. The rest of the ticket diff is unchanged from Attempt 1, where every file was in the plan or came from the orchestrator. No unplanned High path.

### Rules (CLAUDE.md)
- No violations. The Attempt 1 assessment still holds (R3: names only, no values; R7: in plan; R8: unit tests for the new pure logic).

### Blockers from review agents
- None. `security-review.md` gives PASS with no 🔴 or 🟡 findings.

### Nits (do not block)
- `server/ai/shared.js:4` and `server/ai/suggestOutfits.js:6-7`: the comment wrapping is still uneven (carried over from Attempt 1).

### Follow-ups (out of scope)
- Show the readiness state in `/readyz` or the admin AI view.
- Add a one-line D63 note to F-712.2 in `docs/feature-list.md:382` if Ming wants it (A8).
- Security-review note: the admin "Test key" for Claude still calls Anthropic `GET /v1/models` when the variable is unset. It sends no user data, and D63 does not cover it.
