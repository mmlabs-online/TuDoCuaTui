# Consult — software-architect — T-039

## Findings
- `server/ai/config.js:26-32` `loadSuggestProvider` parses `TUDO_SUGGEST_PROVIDER` with exact matching and an `AiConfigError` that names the variable but never its value. It runs even when AI is off (`initAi` :44). `initAi` returns `{kek, suggestProvider}` and one `line` (:49-53). `index.js:54-61` logs that line and exits 2 on `AiConfigError`. The new variable fits this same path.
- `server/ai/shared.js:29-39` `kindTargets(p)` always returns a 2-entry `suggest` chain `[p, other]`, so Claude is always in the chain as primary or fallback.
- `server/app.js:114` `targets: kindTargets(ai.suggestProvider ?? "claude")`: a missing field defaults to Claude. This fails open, and `suggestOutfits.test.ts:1007` tests that default on purpose.
- `server/ai/paidCall.js:129-131` opens the key for every target in the chain before anything is reserved. If the chain has no Claude entry, `appKeys.open("claude")` is never called. That meets AC1 ("never read") without touching paidCall. With a single entry, a failure has nothing to fall back to, and a missing Gemini key returns Gemini's own error (:132-135).
- `server/test/fake-ai.ts` does not build targets (only fakeAppKeys/credits/spend/cache), so it needs no change. The harness choices are made in `suggestOutfits.test.ts:146-150,190`, `paidCall.test.ts:163,197`, `isolation.db.test.ts:415` and `shared.test.ts:14-18`.

## Recommendations
1. **Parse (AC4):** add `loadClaudeSuggestReady(env)` in `config.js`. Unset returns `false`, exactly `"1"` returns `true`, anything else throws `AiConfigError("TUDO_CLAUDE_SUGGEST_READY must be unset or 1")`. Call it in `initAi` next to :44, inside the same try, so it is checked even when AI is off, the same as the provider variable. Return `ai: { kek, suggestProvider, claudeSuggestReady }` and update the type at `index.js:52`. The env is read once at start and the chain is cached per process, which answers the ticket's open question.
2. **Chain (AC1-3):** change to `kindTargets(suggestProvider, claudeReady)`. When `!claudeReady`, return `suggest: [{gemini, SUGGEST_MODELS.gemini}]` whatever the provider. When ready, keep today's `[p, other]`. Put the decision here, in one pure function, not in paidCall or suggestOutfits. paidCall stays generic, and the unit table (provider × ready) covers it.
3. **Fail-closed default:** `app.js:114` → `kindTargets(ai.suggestProvider ?? "claude", ai.claudeSuggestReady === true)`. Any `createApp` caller that leaves the flag out then gets Gemini only. Update the comment at :113.
4. **Log line (AC5):** have `initAi` return `lines: string[]` (or a second `suggestLine`). When AI is on and not ready, add the fixed string `"claude suggestions off (TUDO_CLAUDE_SUGGEST_READY not set)"`. It must contain no values, and `index.js:57` prints each line.
5. **Tests/harness (AC6):**
   - `shared.test.ts`: the 4-case table, plus a check that `suggest` contains no `provider === "claude"` when not ready.
   - `config.test.ts`: parse table (unset, `1`, `0`, `""`, `true`, `"1 "`, `" 1"`), and assert the error message does not contain the value.
   - `suggestOutfits.test.ts`: add a `claudeReady` option to `start()`, passed explicitly. Existing Claude-path tests (:980-1128) set `claudeReady: true`. Rewrite :1007 to "omitted provider + omitted ready → Gemini only". Add the integration case for not ready with both keys stored, Gemini 503 and provider `claude`: one Gemini fetch, no `CLAUDE_MESSAGES_URL`, and `appKeys.open` never called with `"claude"`.
   - `paidCall.test.ts:197`: pass the flag.
   - `isolation.db.test.ts:415`: optionally set `claudeSuggestReady: false` to make it explicit.

## Risks
- The `kindTargets` signature change touches `app.js`, which F-1201.x tickets also edit (merge hotspot). A positional boolean is easy to get wrong. Consider `kindTargets({ provider, claudeReady })`.
- Test suites that relied on the Claude default (:1007) fail until they opt in. That is intended, but rework will grow if a suite is missed. Grep for `kindTargets(` and `suggestProvider:` before closing.
- Not ready plus `TUDO_SUGGEST_PROVIDER=gemini` removes today's Claude fallback, so a Gemini outage now means a 502 for suggestions. That is accepted by D63, but say so in the README.
- The admin can still store the Claude key and see `hasKey`. That is out of scope, but the UI may suggest Claude is in use.

## Open questions
- Should the "off" line also print when AI is off (no KEK)? I recommend no, because "ai not configured" already covers it.
- Should the log name the variable? It is a name, not a value, so I believe it is allowed. Ming to confirm.
- `/readyz` and the admin view: should they show the readiness state? Not in scope, so leave it as a follow-up.
