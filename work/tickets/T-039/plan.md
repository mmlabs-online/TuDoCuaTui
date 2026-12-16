Status: READY

# Plan — T-039: Gate Claude outfit suggestions behind a readiness env var

## Scope summary
- `work/decisions.md:72` **D63**: "The server uses Claude for outfit suggestions (as primary or as fallback) only when `TUDO_CLAUDE_SUGGEST_READY=1` is set in the server env. Ming sets it as the last step of M-69 (paid tier with no training on inputs, Anthropic console cap, live prices confirmed). Unset: suggestions run on Gemini only, with no fallback to Claude, whatever `TUDO_SUGGEST_PROVIDER` says, and the server logs once at start that Claude suggestions are off (no value printed). Any value other than unset or exactly `1` stops the server (exit 2, like an invalid `TUDO_SUGGEST_PROVIDER`). Photo fill and try-on are unchanged."
- `work/decisions.md:71` **D62(3)**: "chosen by the env var `TUDO_SUGGEST_PROVIDER` (`claude` default, `gemini`); an invalid value stops the server." **D62(4)**: "The other provider is called once when the primary has no shared key or answers `provider_unavailable`, `provider_rate_limited` or `provider_bad_response`." **D62(8)**: "Before the release that routes suggestions to Claude: the Claude shared key is on a paid tier with no training on inputs (D54), an Anthropic console spend cap is set, and the live Sonnet 5.5 price is confirmed in the price table (M-69)."
- `docs/feature-list.md:382` F-712.2: "`TUDO_SUGGEST_PROVIDER` picks Claude Sonnet 5.5 (default) or Gemini 3.8 Flash; one automatic fallback to the other on provider errors or a missing key". D63 amends this: Claude only when ready.
- Ticket scope (ticket.md:24-27): parse in `server/ai/config.js`; Gemini-only chain when not ready; one start-up log line without values; docs in `server/README.md`, `.env.example`, M-69 wording in `work/ming-todo.md`.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Variable unset, provider `claude` (or unset): Gemini only; a stored Claude key is never read or called; a Gemini failure does not fall back to Claude | `shared.test.ts › not ready: suggest is [gemini] for claude and gemini`; `paidCall.test.ts › suggest, claude not ready: opens only the gemini key, no claude call on gemini failure`; `suggestOutfits.test.ts › not ready, provider claude, both keys stored, gemini 503 -> one gemini fetch, no Claude URL, appKeys never opens claude`; `suggestOutfits.test.ts › ai without suggestProvider and without claudeSuggestReady -> gemini only` |
| 2 | Variable unset, provider `gemini`: Gemini only, no Claude fallback | Same `shared.test.ts` table (gemini × not ready → `[gemini]`); `suggestOutfits.test.ts › not ready, provider gemini, gemini 503 -> 503/502 answer, one fetch, no Claude URL` |
| 3 | `TUDO_CLAUDE_SUGGEST_READY=1`: behaviour exactly as after F-712.2 | `shared.test.ts › ready: claude -> [claude, gemini], gemini -> [gemini, claude]` (today's table); every existing F-712.2 Claude-path test in `suggestOutfits.test.ts` (:979-1140) and `paidCall.test.ts` (:386-404, :620-830) passes unchanged except for passing `claudeReady: true` |
| 4 | Any other value (`0`, `true`, empty, `1 `) exits 2; value never printed | `config.test.ts › loadClaudeSuggestReady` table (unset, `1`, `0`, `""`, `true`, `"1 "`, `" 1"`, `TRUE`) with the error message equal to the fixed string; `initAi` throws even when `AI_KEK` is unset and still deletes `AI_KEK`; `index.cli.test.ts › TUDO_CLAUDE_SUGGEST_READY invalid or empty -> exit 2, stderr names the variable, never the value` |
| 5 | Start-up logs one line when Claude suggestions are off; no key or env value in it | `config.test.ts › initAi: AI on, not ready -> lines include the fixed off line; ready -> not`; `index.cli.test.ts › valid AI_KEK, ready unset: logs 'claude suggestions off (TUDO_CLAUDE_SUGGEST_READY not set)', not the KEK`; and with `=1` that line is absent |
| 6 | Checks green including DB tests; harness sets what it needs explicitly | `pnpm typecheck`, `pnpm format:check`, `pnpm test` (incl. `isolation.db.test.ts` with `claudeSuggestReady: false` set explicitly), `pnpm build`; reviewer greps `kindTargets(` and `suggestProvider:` to confirm every caller passes the flag |

## Ming verification after merge
- After deploy with the variable unset: the home-server start log shows `claude suggestions off (TUDO_CLAUDE_SUGGEST_READY not set)`, and one real suggestion logs `ai_suggest` with `provider:"gemini", fallback:false` (production runs on Gemini 3.8 Flash until M-69 ends).
- M-69 last step: after setting `TUDO_CLAUDE_SUGGEST_READY=1` and restarting, the off line is gone and a suggestion logs `provider:"claude"` (when `TUDO_SUGGEST_PROVIDER` is `claude` or unset).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/config.js` (:1-4 header, :22-54) | Add `loadClaudeSuggestReady(env)`: `undefined` → `false`, exactly `"1"` → `true`, anything else → `AiConfigError("TUDO_CLAUDE_SUGGEST_READY must be unset or 1")`. Call it in `initAi` right after `loadSuggestProvider` (:44), inside the same `try/finally`. Return `ai: { kek, suggestProvider, claudeSuggestReady }` and `lines: string[]` instead of `line` (A3). Update header comment and JSDoc types | AC4, AC5, D63 | yes (`server/**`) |
| `server/ai/shared.js` (:1-4 header, :24-39) | `kindTargets({ provider, claudeReady })` (A1): not ready → `suggest: [{ provider: "gemini", model: SUGGEST_MODELS.gemini }]` whatever the provider; ready → today's `[p, other]`. Other kinds unchanged. Deeply frozen as today. Comment cites D63 | AC1-3 | yes |
| `server/app.js` (:32 type, :113-114) | Add `claudeSuggestReady?: boolean` to the `ai` type; `targets: kindTargets({ provider: ai.suggestProvider ?? "claude", claudeReady: ai.claudeSuggestReady === true })` (fail closed, A2); update the comment to "resolved once at start from TUDO_SUGGEST_PROVIDER and TUDO_CLAUDE_SUGGEST_READY (D63)" | AC1-3, cached per process | yes |
| `server/index.js` (:52-61) | Type gets `claudeSuggestReady: boolean`; `for (const l of r.lines) console.log(l)` instead of `console.log(r.line)` | AC5 | yes |
| `server/ai/suggestOutfits.js` (:6-7 header comment only) | Mention the D63 gate ("Claude only when TUDO_CLAUDE_SUGGEST_READY=1; otherwise Gemini only, no fallback") | Keeps the module doc true; no logic change | yes |
| `server/ai/config.test.ts` | Parse table for `loadClaudeSuggestReady`; `initAi` cases (see Tests) and update existing `initAi` expectations to the new `ai` / `lines` shape | AC4, AC5 | yes |
| `server/ai/shared.test.ts` | Update calls to the object signature; add provider × ready table; frozen and priced checks loop over all four combinations | AC1-3 | yes |
| `server/ai/paidCall.test.ts` (:159-198, :386-404, :832-838, new test) | `setup()` gets `claudeReady?: boolean` and passes `kindTargets({ provider: o.suggestProvider ?? "claude", claudeReady: o.claudeReady ?? true })` (A6); :834 uses the new signature; one new not-ready test | AC1, AC3, AC6 | yes |
| `server/ai/suggestOutfits.test.ts` (:115-124, :184-198, :979-1140) | `start()` gets `claudeReady?: boolean`, passed as `claudeSuggestReady: opts.claudeReady` (omitted = field absent, exercising the fail-closed default). Every test in the F-712.2 provider block that expects a Claude call or Claude fallback sets `claudeReady: true`. Rewrite :1007 test. Add the not-ready integration tests | AC1-3, AC6 | yes |
| `server/isolation.db.test.ts` (:412-419) | Add `claudeSuggestReady: false` next to `suggestProvider: "gemini"` (explicit harness, no behaviour change) | AC6 | yes |
| `server/index.cli.test.ts` (after :218) | Exit-2 test for invalid values; log-line tests with a valid `AI_KEK` (ready unset vs `1`) | AC4, AC5 | yes |
| `server/README.md` (:15 and a new row after it) | New row `TUDO_CLAUDE_SUGGEST_READY`; amend the `TUDO_SUGGEST_PROVIDER` row ("Claude is used, as primary or fallback, only when `TUDO_CLAUDE_SUGGEST_READY=1`") and note that without it a Gemini outage means a failed suggestion (no fallback) | Ticket docs scope; consult risk 3 | yes |
| `.env.example` (:1) | Add `TUDO_CLAUDE_SUGGEST_READY` to the listed server variable names (no value) | Ticket docs scope | no |
| `work/ming-todo.md` (:368, M-69) | Reword M-69 so setting `TUDO_CLAUDE_SUGGEST_READY=1` (then restart and check the off line is gone) is the last step, after the paid tier / no training, console cap and price checks (A7) | Ticket scope ("setting the variable is the last step") | no |

Not changed, on purpose: `server/ai/paidCall.js` (it opens keys only for targets in the chain, `paidCall.js:129-131`, so a Gemini-only chain never calls `appKeys.open("claude")` and has nothing to fall back to; consult finding 4); `server/test/fake-ai.ts` (it builds no targets; consult finding 5). The ticket's technical notes list both; neither needs a change.

## Data model / migration
None.

## API contract
None. Route shapes and error codes are unchanged. When not ready, a Gemini failure answers Gemini's own error code (as a primary-only failure does today) instead of trying Claude.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `config.test.ts › loadClaudeSuggestReady › unset -> false; "1" -> true` | AC4 |
| `config.test.ts › loadClaudeSuggestReady › "", "0", "true", "TRUE", "1 ", " 1", "yes" -> AiConfigError whose message is exactly "TUDO_CLAUDE_SUGGEST_READY must be unset or 1"` (exact equality proves no value is in it) | AC4 |
| `config.test.ts › initAi › AI on, ready unset -> ai.claudeSuggestReady false, lines ["ai configured", "claude suggestions off (TUDO_CLAUDE_SUGGEST_READY not set)"]` | AC5 |
| `config.test.ts › initAi › AI on, ready "1" -> claudeSuggestReady true, lines ["ai configured"]` | AC3, AC5 |
| `config.test.ts › initAi › AI off -> { ai: null, lines: ["ai not configured"] }` (no off line, A4) | AC5 |
| `config.test.ts › initAi › invalid ready value throws AiConfigError even when AI_KEK is unset; AI_KEK removed; importKek not called` | AC4 |
| `shared.test.ts › kindTargets › ready: claude -> [claude, gemini], gemini -> [gemini, claude]` (existing test, new signature) | AC3 |
| `shared.test.ts › kindTargets › not ready: suggest is exactly [gemini 3.8 flash] for provider claude and gemini; no target has provider "claude"; photo_fill and outfit_render unchanged` | AC1, AC2 |
| `shared.test.ts › is deeply frozen / every target priced` over all four provider × ready combinations | regression |
| `paidCall.test.ts › suggest, claude not ready: appKeys.calls is ["gemini"] only; a gemini provider_unavailable answers that code with one call and one spend reserve` | AC1, AC2 |
| `suggestOutfits.test.ts › ai without suggestProvider and without claudeSuggestReady -> gemini only` (rewrites :1007; both keys stored, fetches equal `[GEMINI_BASE + "gemini-3.8-flash:generateContent"]`) | AC1, fail-closed default |
| `suggestOutfits.test.ts › not ready, provider claude, both keys stored: one gemini fetch, no CLAUDE_MESSAGES_URL, appKeys never opened "claude"` | AC1 |
| `suggestOutfits.test.ts › not ready, provider claude, both keys stored, gemini 503: error answer, exactly one fetch (gemini), no Claude URL, balance unchanged, log provider gemini fallback false` | AC1 (no fallback) |
| `suggestOutfits.test.ts › not ready, provider gemini, both keys stored, gemini 503: one fetch, no Claude URL` | AC2 |
| `index.cli.test.ts › TUDO_CLAUDE_SUGGEST_READY invalid or empty -> exit 2, stderr "config error: TUDO_CLAUDE_SUGGEST_READY must be unset or 1", never the value (also with AI_KEK unset)` (values `"yes-ready-x"`, `"true"`, `""`, `"1 "`; the not-contain check runs for the distinctive values) | AC4 |
| `index.cli.test.ts › valid AI_KEK, ready unset: logs the off line and not the KEK; with ready "1": no off line` | AC5 |

## Approach
1. `config.js`: add `loadClaudeSuggestReady` next to `loadSuggestProvider`, same style (exact match, message names the variable, never the value). In `initAi`, parse it inside the existing `try` (after the provider) so an invalid value fails even when AI is off and `AI_KEK` is still deleted in `finally`. Build `lines`: `["ai not configured"]` when off; `["ai configured"]` plus the fixed off line when on and not ready. The env is read once at start; the chain is built once in `createApp` and cached per process (answers the ticket's open question, ticket.md:45).
2. `shared.js`: change `kindTargets` to take `{ provider, claudeReady }`. The gate lives in this one pure function; `paidCall.js` and `suggestOutfits.js` logic stay generic.
3. `app.js`: pass `claudeReady: ai.claudeSuggestReady === true`, so any caller that omits the field (tests, future wiring) gets Gemini only. Extend the `ai` JSDoc type.
4. `index.js`: widen the type and print each line.
5. Tests as listed; run `rg "kindTargets\(|suggestProvider:"` in `server/` before closing to be sure every caller passes the flag.
6. Docs: README rows, `.env.example` name, M-69 wording, header comments.

Rules: R3/secrets: the variable is not secret and is never printed; messages and log line hold names only. R7: only the files above. R8: new pure logic (`loadClaudeSuggestReady`, `kindTargets`) has unit tests. R1, R2, R4-R6, R9 not touched (no client, schema or UI change). Every source file is under the High path `server/**`, hence the plan-approval gate.

Estimated diff: about 200-280 lines, mostly tests.

## Specialist input used
- consult-software-architect Rec 1 (parse in `config.js`, inside `initAi`'s try, read once): adopted.
- Rec 2 (gate in `kindTargets`, not in paidCall): adopted, with the object signature from Risk 1 (A1).
- Rec 3 (fail-closed `=== true` in `app.js`): adopted (A2).
- Rec 4 (`lines: string[]`, fixed string naming the variable, only when AI is on): adopted (A3, A4, A5).
- Rec 5 (tests and harness): adopted; `paidCall.test.ts` harness default chosen as `true` (A6), `isolation.db.test.ts` set explicitly to `false`.
- Risk 3 (Gemini outage = failed suggestion when not ready): adopted as a README note.
- Risk 4 / open question 3 (admin UI `hasKey`, `/readyz` showing readiness): not in scope, left as follow-ups.

## Assumptions
Defaults the implementer builds unless Ming overrides them at plan approval:
- **A1 `kindTargets` signature:** `kindTargets({ provider, claudeReady })` (object, not a positional boolean), per the consult's merge-safety note.
- **A2 Fail-closed default in `createApp`:** `ai.claudeSuggestReady === true`; a missing field means not ready (Gemini only). This replaces today's fail-open behaviour that `suggestOutfits.test.ts:1007` checks, and that test is rewritten.
- **A3 Log line wording:** `claude suggestions off (TUDO_CLAUDE_SUGGEST_READY not set)`. It names the variable (a name, not a value; consistent with the existing `config error: TUDO_SUGGEST_PROVIDER ...` messages) and contains no value or key. `initAi` returns `lines: string[]` instead of `line`.
- **A4 AI off:** the off line is printed only when AI is configured (`AI_KEK` set). With AI off, `ai not configured` already covers it. The variable is still validated (exit 2 on a bad value) when AI is off.
- **A5 Error message:** `TUDO_CLAUDE_SUGGEST_READY must be unset or 1`, printed as `config error: ...` by `index.js`, exit 2. Exact `"1"` only: `"1 "`, `" 1"`, `true`, `0`, empty all fail (no trimming).
- **A6 Harness:** `paidCall.test.ts` `setup()` defaults `claudeReady` to `true`, because paidCall is generic and its existing suggest tests (:620-830) test the F-712.2 two-target chain; the gate itself is covered in `shared.test.ts` and by one new not-ready paidCall test. `suggestOutfits.test.ts` `start()` leaves the field out unless a test sets it, so the fail-closed path is the default there and Claude-path tests opt in with `claudeReady: true`. The CLI test env is built from scratch (`index.cli.test.ts:13-23`), so the host env cannot leak the variable in.
- **A7 M-69 wording:** the "do not store (or delete) the Claude shared key" instruction and the pre-deploy `ai_app_keys` check are replaced by "leave `TUDO_CLAUDE_SUGGEST_READY` unset until the steps below are done; Claude is then not used for suggestions (primary or fallback), whatever `TUDO_SUGGEST_PROVIDER` says". The Claude key is used only for suggestions today (photo fill is Gemini, try-on OpenAI, `shared.js:7-16`), so storing it early sends nothing to Claude. Last step: set `TUDO_CLAUDE_SUGGEST_READY=1` in the release env, restart, and check the off line is gone. If Ming prefers belt and braces, the "do not store the key" line stays as well.
- **A8 Scope:** `docs/feature-list.md:382` (F-712.2 text) is not edited. D63 already records the amendment, and the ticket's docs scope lists only README, `.env.example` and M-69. A one-line note there is a follow-up if Ming wants it.
- **Hotspots:** no ticket is in `IN_PROGRESS`, `REVIEW` or `DONE` on `work/backlog.md`. In the same batch (2026-12-16-1), T-037 edits `server/ai/paidCall.js` (`FALLBACK_CODES`) and probably `paidCall.test.ts` / `suggestOutfits.test.ts` Claude-fallback tests. Expect a rebase on those test files, and T-037's new Claude-fallback tests will need `claudeReady: true` if T-039 merges first. The ticket also names F-1201.x as possible editors of `config.js` / `app.js`; none is open now.

## Blocking questions
None.

## Split proposal
None.
