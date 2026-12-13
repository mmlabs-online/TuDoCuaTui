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

## Attempt 2

**Verdict: PASS** — no 🔴, 2 🟡 (non-blocking), rest 🟢. B1 fixed, S1 closed, S2 closed by the M-69 rewording, S3 stays a follow-up. Read-only review, no shell; DB tests not run by this reviewer.

### 🟢 B1 fixed
- Only `COLOR_IDS` colours and `SEASONS` seasons, deduped, reach the prompt (`server/ai/outfitSuggest.js:158-160,164,170`); free-text colours no longer an injection channel (`spendPrices.test.ts:199-218`).
- `colorsById` built from the filtered list (`outfitSuggest.js:165`), passed at `suggestOutfits.js:112,163`, used at `outfitSuggest.js:311`.
- Runtime guard `suggestOutfits.js:120-125` before `runPaidCall` (`:126`): no credit/spend reserve, no provider call; missing ceiling treated as 0 (`:122`, fails closed); reads the same frozen constant `estimateMicroUsd` uses (`spendPrices.js:24-26,124-135`); proven by `suggestOutfits.test.ts:284-295`.
- Bytes-as-tokens bound holds (valid UTF-8 from Postgres, control characters stripped at `outfitSuggest.js:136`, ≤4 bytes/code point, ≤1 token/byte; provider overhead covered by the 1,500 margin, `claude.js:148-151`, `gemini.js:216`).
- Ceiling 25,000 < 32,000; Sonnet / 3.8 Flash estimates follow the formula (`spendPrices.test.ts:220-226`).

### 🟡 S4: the "true worst case" test is ~490 bytes short of the real maximum (test accuracy only; the guard still prevents overspend)
- `server/ai/spendPrices.test.ts:174,184-187`: names/materials are 56 four-byte chars + 4 `"` (232 B) instead of 60 four-byte chars (240 B) → 480 B over 30 items; occasion `du_lich` instead of the longer `di_choi`/`di_lam` (~7 B); weather all `true` instead of `false` (3 B).
- Risk: a deliberately crafted wardrobe could get 503 on its own request. Cap cannot be exceeded.
- Fix: `"\u{1F455}".repeat(n)`, `occasion: "di_choi"`, `weather: { cold: false, hot: false, rain: false }`; re-derive; if over 25,000 raise to 26,000 and update A6.

### 🟢 S1 closed: price migration does not widen access
- `db/migrations/20261213170000_ai_config_suggest_price.sql:6-8` only updates `price_suggest` where 1 (and `updated_at`); no create/alter/grant/policy/role; column check `between 0 and 100` (`20261213160000_ai_config.sql:15`).
- `set_config(..., true)` is transaction-local; migrator wraps each file in a transaction (`server/migrator.js:239-258`); file resets the setting (`:8`); `tudo.migrating = 'on'` check (`migrator.js:247-250`); dedicated `pg.Client`.
- `'ai-config-admin'` appears only in the `ai_config` select/update policies (`20261213160000_ai_config.sql:26-29`); `assertRlsForced` still runs (`migrator.js:251`, `RLS_TABLES` `:137`); `rls.db.test.ts:466-474` snapshot unaffected.
- No applied migration edited; checksum check would reject it (`migrator.js:59-61`). Idempotent; leaves a non-1 price alone.

### 🟡 S5: version `20261213170000` is already planned for F-1201.4, and the migrator does not detect duplicate versions
- `work/tickets/F-1201.1/plan.md:296` plans `db/migrations/20261213170000_ai_config_audit.sql` for slice b (F-1201.4, BACKLOG); `readMigrationFiles` / `planMigrations` (`server/migrator.js:44-90`) have no duplicate check.
- Risk: fails closed but blocks the deploy if reused.
- Fix (paperwork): note on F-1201.4 / the F-1201.1 plan that `20261213170000` is taken. Follow-up: duplicate-version check in `readMigrationFiles`.

### 🟢 spend.test.ts import allow-list
- `server/ai/spend.test.ts:132-136` lists exactly `["spend.js", "suggestOutfits.js"]`; `suggestOutfits.js:29` imports only the frozen `KIND_CEILINGS`. 💭 Optional static check that nothing else is imported.

### 🟢 S2 closed
- M-69 (`work/ming-todo.md:368`) keeps the Claude key unstored whatever `TUDO_SUGGEST_PROVIDER` says, names the fallback, adds the pre-deploy `ai_app_keys` check.

### 💭 Notes
- Guard runs after `ai.limiter.check` (`suggestOutfits.js:111` vs `:123`): a refused prompt uses a rate-limit slot, no credits. Acceptable.
- The migration writes no `admin_audit` row; recorded in `db/migrations/README.md:35` and history. Acceptable.
- Ming should apply the migration before deploying F-712.2; add a ming-todo item naming `20261213170000`.

### Follow-ups (out of scope)
- Duplicate-version check in `server/migrator.js` (S5).
- From attempt 1: code gate for D62(8); validate stored `colors` on write and restore; A12; A1.

## Attempt 3

**Verdict: PASS.** No 🔴. S4 resolved. S5 unchanged, non-blocking 🟡. Nothing new weakens the spend guard, RLS or key handling. Read-only review, no shell; check results quoted from `impl-log.md:102-106`.

### 🟢 S4 resolved
- `server/ai/spendPrices.test.ts:174,177,179`: name and material `"\u{1F455}".repeat(SUGGEST_LIMITS.*)` (60 four-byte code points); `:193` checks all 60 survive.
- Longest value for every other input: occasion `di_choi` (`:187`, longest in `OCCASION_PROMPT`, `outfitSuggest.js:23-29`); weather all `false` (`:185`); category `accessory` (`outfitSuggest.js:32-41`); all colours and seasons (`:180-181`, allow-listed at `outfitSuggest.js:159-160,164,170`); all candidates avoided (`:186`).
- No user text yields more bytes: `promptText` (`outfitSuggest.js:131-140`) strips C0/DEL; `"`/`\` escape to 2 bytes; U+2028 not escaped; valid UTF-8 from Postgres; cut after NFC.
- `:196` asserts `inputTokens === needed`, `:195` ≤ 32,000.

### 🟢 Ceiling 25,000 → 26,000 only makes the guard safer
- `server/ai/spendPrices.js:26`; `estimateMicroUsd` (`:124-135`) reserves slightly more (pessimistic). Formula checked (`spendPrices.test.ts:220-232`). Guard `suggestOutfits.js:122-125` reads the same frozen constant, refuses before any reserve; missing ceiling = 0. No other hardcoded 25,000. Comment `spendPrices.js:18-19` matches.

### 🟢 Test-only fixes weaken no security assertion
- `server/migrator.db.test.ts:770` copies `AI_CONFIG_SUGGEST` back like `:756-769`; still asserts the `credit_ops` RLS error, rollback and `credit_ops:true:true` (`:771-775`).
- `server/ai/creditsRoute.db.test.ts:150` expects `suggest: 3` (matches `creditMath.js:8`, AC3).
- `server/isolation.db.test.ts:415` adds `suggestProvider: "gemini"` only; key header recording (`:402`) and isolation assertions (`:438-454`) unchanged.
- None touch migrations, policies, grants, `appKeys`, `paidCall.js`, `claude.js`, `gemini.js`.

### 🟢 Key handling unchanged (N1, N2 hold; R3 holds).

### 🟡 S5 partly addressed (non-blocking)
- Recorded in `work/tickets/F-712.2/plan.md:178`, but `work/tickets/F-1201.1/plan.md:296` still plans `20261213170000_ai_config_audit.sql` and `work/tickets/F-1201.4/ticket.md` does not mention it; migrator has no duplicate-version check (`server/migrator.js:44-90`).
- Fix (paperwork on `main`): note on F-1201.4 that `20261213170000` is taken. Follow-up: duplicate-version check in `readMigrationFiles`.

### 💭 Notes
- M-75 (`work/ming-todo.md:371`) names `20261213170000` as a pre-deploy step.
- A6 now ~26,000 in / 4,096 out per suggest call (`impl-log.md:96-97`).

### Follow-ups (out of scope)
- Duplicate-version check in `server/migrator.js` (S5).
- From attempts 1–2: code gate for D62(8); validate stored `colors` on write and restore; A12; A1.
