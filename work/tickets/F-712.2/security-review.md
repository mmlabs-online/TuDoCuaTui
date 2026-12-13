# Security review — F-712.2

## Attempt 1

Verdict: **REWORK** — 1 🔴, 3 🟡, 5 💭. Read-only review; no shell, so `git diff` and the checks were not run. Read every changed file plus `appKeys.js`, `gemini.js`, `providerErrors.js`, `items.js`, `validate.js`, `index.js`, the `ai_config` migration, `spendPrices.test.ts`, `impl-log.md`, `plan.md`.

### 🔴 B1: the lowered suggest input ceiling is not a worst case, so the $20 spend cap can be bypassed (CWE-770, D53)
- Where: `server/ai/spendPrices.js:25` (`suggest.inputTokens` 32,000 → 15,000), checked by `server/ai/spendPrices.test.ts:171-199`; cause in `server/ai/outfitSuggest.js:158-165` and `server/validate.js:159-161`.
- The test measures 30 candidates with typical strings, not the largest prompt the API can produce:
  - `colors` reach the prompt as stored (`outfitSuggest.js:161`), checked only by `stringArray(b.colors, "colors", 50, null)` (`validate.js:159`): free text, up to 50 × 50 code points; no DB check (`db/migrations/20261110120000_init.sql:53`).
  - `seasons` accepts up to 50 duplicate allowed values (`validate.js:161`; DB `<@` allows duplicates).
  - Names and materials are cut to 60 code points; 4-byte characters make them 240 bytes each (test uses ~85).
- Exploit: 30 active items × 50 colours × 50 four-byte characters (~10 KB/item) → ~300 KB prompt (up to ~300k tokens) while the meter reserves the 15,000-token estimate (~70,960 µUSD Sonnet, ~53,000 µUSD 3.8 Flash). Real charge can be ~10× the estimate; a Claude 400 on an oversized request maps to `provider_unavailable` (A12) and falls back to Gemini's large context. The cap counts estimates only.
- Pre-existing free-form `colors`, but this ticket roughly doubles the exposure (ceiling halved, 30 candidates) and bases the bound on a non-worst-case measurement (`impl-log.md:45`).
- Fix (inside this ticket's files):
  1. `buildSuggestPrompt`: `colors: [...new Set(c.colors)].filter((x) => COLOR_IDS.includes(x))`, `seasons: [...new Set(c.seasons)].filter((x) => SEASONS.includes(x))` (import from `../validate.js`). Also closes free-text colours as an injection channel.
  2. Rewrite the ceiling test as a true worst case: name/material = limit × a 4-byte character plus some `"` for escaping, every `COLOR_IDS` entry, all 4 seasons, longest category, all candidates in avoid, an occasion, + schema + 1,000 + 500; `inputTokens` = that rounded up to the next 1,000 (expect ~28,000; cap at 32,000).
  3. Runtime guard in `suggestOutfits.js` before `runPaidCall`: refuse with `server_misconfigured`, reserving nothing, when `Buffer.byteLength(prompt) + Buffer.byteLength(JSON.stringify(schema)) + 1500 > KIND_CEILINGS.suggest.inputTokens`; add a test.
  4. Update the A6 capacity figures in impl-log.

### 🟡 S1: suggestion still charged 1 credit in production (AC3 not met at runtime)
- `server/ai/creditMath.js:8` is only the default; the charged price comes from `ai_config.price_suggest` (`server/ai/paidCall.js:124`, `creditPrice(kind, cfg.prices)`), default `1` (`db/migrations/20261213160000_ai_config.sql:15`).
- Risk: Sonnet / 3.8 Flash calls (~4–7× the Flash-Lite estimate) at 1 credit; per-user credits no longer reflect cost.
- Fix: (a) new migration `update ai_config set price_suggest = 3 where price_suggest = 1` (High path, Ming applies), or (b) a blocking ming-todo item to set `price_suggest = 3` before deploying, linked from M-69, with AC3 satisfied by that step.

### 🟡 S2: nothing in code enforces "no data to Claude before M-69"; M-69 omits the fallback case
- `server/ai/shared.js:30-36`, `server/ai/config.js:27` (default `claude`), `server/ai/paidCall.js:130`: any stored Claude shared key is used immediately, as primary or as fallback with `gemini`.
- Risk: a Claude app key stored earlier (e.g. from an admin key test; `APP_KEY_PROVIDERS` includes `claude`) would send item names and materials to Anthropic on first deploy, before D62(8)/D54 checks. Plan A11 says the key must stay unstored, but M-69 (`work/ming-todo.md:368`) does not.
- Fix: reword M-69: "Until M-69 is done, delete or do not store the Claude shared key, whatever `TUDO_SUGGEST_PROVIDER` says; Claude is also the fallback." Add a pre-deploy check that no `ai_app_keys` row for `claude` exists. A code gate is a follow-up for Ming.

### 🟡 S3: Claude 400 → fallback doubles the reserved spend on our own request bugs and oversized prompts
- `server/ai/providerErrors.js:15-16` maps 400 to `provider_unavailable`; `paidCall.js:220-225` falls back on it. With B1, an oversized prompt always goes to Gemini, keeping both estimates. After B1 is fixed this is operational; keep the A12 follow-up with priority. `primaryCode` makes it visible.

### 💭 Notes (verified OK)
- N1 env validation fails closed, never prints the value: `config.js:26-31`, validated before the AI-off return; `finally` still deletes `AI_KEK` (`:43-48`); `index.js:58` fixed message, exit 2; `.env.example:1` name only.
- N2 keys only for their own provider and pinned host: opened per `t.provider` (`paidCall.js:130`, `:212-214`); Claude `x-api-key` to fixed `CLAUDE_MESSAGES_URL`, `redirect: "error"` (`claude.js:55-69`); Gemini `x-goog-api-key` header to fixed `GEMINI_BASE`, `redirect: "error"` (`gemini.js:130-143`); no key in logs or responses. Optional: make `suggestOutfits.js:148` dispatch explicit for `gemini` and `server_misconfigured` otherwise.
- N3 fallback chain: credits reserved once / committed at most once (`paidCall.js:137`, `:237`); replay returns stored result (`:141-155`); one spend reservation per call priced by its model (`:189`); no double settle (`:165-167`, `:221-223`, `:233-235`, `settled` flag); DB error between attempts refunded once as `internal` (`:259-267`); no fallback after disconnect (`:181-188`); cap/unpriced on fallback → refund, no call (`:190-194`); app-side and non-`FALLBACK_CODES` errors never fall back (`:220`); no usable key → nothing sent or reserved (`:131-135`).
- N4 log fields fixed: `{provider, fallback, primaryCode}` via `onAttempt` (`suggestOutfits.js:44-51,131-133`); `primaryCode` only key codes or `FALLBACK_CODES`.
- N5 `ABORT_ON_CLIENT_CLOSE.suggest = true` (`paidCall.js:23`) adds a listener but suggest ignores `signal` (intended, F-707.3); comment at `paidCall.js:17-19` is wrong (pre-existing).

### Follow-ups (out of scope)
- Code gate for D62(8), e.g. `TUDO_CLAUDE_ALLOWED=1` required before `claude` enters the chain (Ming decision).
- Validate stored `colors` against `COLOR_IDS` on write (`validate.js:159`) and in backup restore (`backup.js`); needs a data migration/decision.
- A12: map Claude 400 to a distinct non-fallback code.
- A1: per-kind `provider` / `capReached` for suggest in `GET /api/ai/credits`.
