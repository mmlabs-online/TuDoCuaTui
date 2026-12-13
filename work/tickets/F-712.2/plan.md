Status: READY

# Plan — F-712.2: Suggestion provider switch (Claude Sonnet 5.5 / Gemini 3.8 Flash) with automatic fallback

Gate: plan-approval (touches `server/**`, a High path). Security review runs (`server/`, `.env.example`).
Base: `main` with F-712.1 merged (style-first prompt, `passesStyleRules`). F-1201.1 is not merged, so `CREDIT_PRICES` is still a constant.

## Scope summary
- `docs/feature-list.md:382`: "**F-712.2 Provider switch:** `TUDO_SUGGEST_PROVIDER` picks Claude Sonnet 5.5 (default) or Gemini 3.8 Flash; one automatic fallback to the other on provider errors or a missing key; suggestion price 3 credits; candidate cap 30."
- `work/decisions.md` D62:
  - (3) "Suggestions run on `claude-sonnet-5-5` or `gemini-3.8-flash` (thinking low), chosen by the env var `TUDO_SUGGEST_PROVIDER` (`claude` default, `gemini`); an invalid value stops the server. No admin UI for now. Photo fill stays on Gemini 3.5 Flash-Lite."
  - (4) "The other provider is called once when the primary has no shared key or answers `provider_unavailable`, `provider_rate_limited` or `provider_bad_response`; app-side errors never fall back."
  - (5) "A new suggestion (incl. shuffle) costs **3 credits** (was 1 under D53), charged once per tap even with a fallback; each provider call reserves its own estimate in the spend meter and a failed call's estimate stays (D53)."
  - (6) "At most 30 candidates per call (was 20, F-707)."
  - (8) Precondition before the release that routes suggestions to Claude (M-69): paid tier with no training, Anthropic console cap, live Sonnet 5.5 price confirmed.
- D53: "App-wide cap $20/month counted with pessimistic per-model estimates (reservations count before the provider call; a failed call refunds the user but its estimate stays in the meter unless the provider confirms no charge); unpriced models are refused".
- D52 ("Gemini for text by default") is amended by D62 for suggestions only. D61 OQ-24: "no provider/model switch from the screen in v1". The env var is the only switch.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | `TUDO_SUGGEST_PROVIDER=claude` → Anthropic with `claude-sonnet-5-5`; `gemini` → Gemini with `gemini-3.8-flash`; unset → claude; invalid → startup fails | `config.test.ts › loadSuggestProvider …` (unset, `claude`, `gemini`, `""`, `"Claude"`, `" claude"`, `"openai"`); `index.cli.test.ts › TUDO_SUGGEST_PROVIDER invalid -> exit 2, value never printed`; `suggestOutfits.test.ts › provider claude: one fetch to CLAUDE_MESSAGES_URL with model claude-sonnet-5-5, max_tokens 2048` and `› provider gemini: one fetch to GEMINI_BASE + gemini-3.8-flash`; `app` default test `› ai without suggestProvider -> claude` |
| 2 | Primary `provider_unavailable` / `provider_rate_limited` / `provider_bad_response` (incl. failed validation) and a missing primary key trigger exactly one fallback; credit, cap and bad-request errors do not | `paidCall.test.ts › fallback matrix` (table-driven, one row per code: count of `s.call` invocations and providers called) and `suggestOutfits.test.ts › fallback …` route tests listed below |
| 3 | 3 credits, charged once per tap with or without fallback; both failing refunds | `creditMath.test.ts › CREDIT_PRICES … suggest 3`; `suggestOutfits.test.ts › fallback ok: one reserve, one commit at 3 credits, balance 997` and `› both providers fail: refunded, balance unchanged, replay answers the last code` |
| 4 | Spend meter holds a reservation per provider call, priced by that call's model | `paidCall.test.ts › fallback: two spend reserves (claude sonnet, gemini 3.8 flash), first settled with its code, second ok`; `spendPrices.test.ts › suggest estimates: sonnet and 3.8 flash exact µUSD`; `shared.test.ts › every suggest target is priced` |
| 5 | Up to 30 candidates accepted end to end; 31 → 400 | `suggestOutfits.test.ts › 31 candidate ids -> 400 …; 30 -> 200 with aliases i1..i30`; `suggest.test.ts` cap = 30; `parity.test.ts › AI_CANDIDATE_CAP === SUGGEST_LIMITS.candidates` |
| 6 | Logs carry `provider` and `fallback`, never key, names, reasons or result | `suggestOutfits.test.ts › ai_suggest log keys per path` (primary ok, fallback ok, both fail, missing primary key, replay, cache hit): exact key sets; serialized logs contain no key, name or reason strings |
| 7 | Checks green | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` |

## Ming verification after merge
- M-69 before any release that can reach Claude (D62(8)): Claude shared key on a paid tier with no training (D54), Anthropic console spend cap, live Sonnet 5.5 price confirmed in `server/ai/spendPrices.js` (the row is still the 2026-12-08 snapshot), `TUDO_SUGGEST_PROVIDER` set on the home server. See A11: Claude is also the *fallback* when the env var is `gemini`.
- Manual on the home server, once per env value: "Hôm nay mặc gì?" AI suggestion returns 3 outfits and the credit balance drops by 3; the `ai_suggest` log line shows the expected `provider` and `fallback:false`.
- Fallback live check (optional): with only the Gemini shared key stored and `TUDO_SUGGEST_PROVIDER=claude`, a suggestion still works and logs `provider:"gemini", fallback:true`.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/config.js` | Add `loadSuggestProvider(env)` (exact `claude`/`gemini`, `?? "claude"`, empty/other → `AiConfigError("TUDO_SUGGEST_PROVIDER must be claude or gemini")`, never the value). `initAi` calls it first (before the `AI_KEK` off-check, inside the existing try/finally order so `AI_KEK` is still deleted) and returns `ai: { kek, suggestProvider }` | AC1, startup failure | yes |
| `server/index.js:51` | Widen the `ai` JSDoc type with `suggestProvider` (exit-2 path at :57-60 already handles `AiConfigError`) | AC1 | yes |
| `server/ai/shared.js` | Add `SUGGEST_MODELS = { claude: "claude-sonnet-5-5", gemini: "gemini-3.8-flash" }` and pure `kindTargets(suggestProvider)` → `{ photo_fill: [SHARED_TEXT], suggest: [primary, other], outfit_render: [SHARED_IMAGE] }` (frozen). Remove `suggest` from `KIND_TARGET` (only `paidCall.js` read it; `renderLookup.js:32` reads `outfit_render`, kept). Update header comment (D62 amends D52 for suggestions) | AC1, AC4 | yes |
| `server/app.js:85-105` | `aiContext.targets = kindTargets(ai.suggestProvider ?? "claude")` | AC1 (resolve once, no module state) | yes |
| `server/ai/routes.js:18` | Add `targets` to the `AiContext` typedef | typecheck | yes |
| `server/ai/paidCall.js:101-214` | Generalise `runPaidCall` to an ordered target chain inside one credit op (see Approach §3); export frozen `FALLBACK_CODES`; `call` receives `provider`; optional `s.onAttempt({ provider, fallback, primaryCode })` hook | AC2–AC4, AC6 | yes |
| `server/ai/suggestOutfits.js` | Header comment (max 30, provider switch, logs). `call` dispatches `provider === "claude" ? suggestWithClaude : suggestWithGemini` with the same prompt, `buildSuggestSchema(aliases)` and `validateSuggestions`. Route keeps a `meta` object updated by `onAttempt`; `done` spreads `{ provider, fallback, primaryCode }` into every `ai_suggest` line. Cache key unchanged | AC1, AC2, AC6 | yes |
| `server/ai/claude.js:42-85,121-143` | `claudeToolCall` takes `maxTokens` (default 1024, used by tag-photo); `suggestWithClaude` passes 2048 | ticket: "Claude `max_tokens` for suggest raised to about 2048" | yes |
| `server/ai/spendPrices.js:17-27` | `KIND_CEILINGS.suggest.inputTokens` lowered to the measured 30-candidate worst case (expected ~28,000; see Approach §6); `outputTokens: 4_096` kept; fix comment (30 candidates; Claude max_tokens 2048) | ticket Spend meter bullet | yes |
| `server/ai/creditMath.js:6-11` | `suggest: 3` with comment `D62(5): 3 credits` | AC3 | yes |
| `server/ai/outfitSuggest.js:8-9` | `SUGGEST_LIMITS.candidates: 30` (`bodyBytes: 8192` kept) | AC5 | yes |
| `src/features/outfits/suggest.ts:237` | `AI_CANDIDATE_CAP = 30` | AC5 | no |
| `.env.example:1` | Add `TUDO_SUGGEST_PROVIDER` to the listed server variable names (no value) | ticket | no (security-review trigger) |
| `server/README.md:8` (env table) | Row for `TUDO_SUGGEST_PROVIDER`: optional, `claude` (default) or `gemini`, anything else including empty exits 2, value never printed | ticket "server config" | yes |
| `docs/feature-list.md:287,332,336,498` | Price 1 → 3 (table, shuffle line, admin-prices row), "At most 20" → 30 with "(F-712.2: 30)" note | "any copy that shows it" (ticket) | no |
| `server/test/fake-ai.ts` | `fakeAppKeys`: optional per-provider `keys: Record<string, string \| null \| "unreadable">`; `fakeSpend`: optional `capOn?: number` (cap answer on the Nth reserve) | fallback tests | yes (test helper) |
| `server/ai/config.test.ts` | provider config tests | AC1 | yes |
| `server/index.cli.test.ts` | invalid env → exit 2, value not printed; also with `AI_KEK` unset | AC1 | yes |
| `server/ai/shared.test.ts` (new) | `kindTargets` and pricing tests | AC1, AC4 | yes |
| `server/ai/paidCall.test.ts` | fixture adds `targets`; update `:113-117` (suggest 3, SHARED_TEXT still photo fill) and `:353-366` (suggest now on its chain); fallback matrix | AC2–AC4 | yes |
| `server/ai/suggestOutfits.test.ts` | harness option `suggestProvider` (default `"gemini"` so existing Gemini-shaped fixtures keep passing) and per-provider keys; update `:219`, `:315`, `:726` "1 credit" titles/asserts → 3; `:400` → 30/31; new provider, fallback, log tests | AC1–AC3, AC5, AC6 | yes |
| `server/ai/claude.test.ts` | request body `max_tokens` 1024 for tag, 2048 for suggest | ticket | yes |
| `server/ai/spendPrices.test.ts:171-193` | 30-candidate worst-case ceiling test; exact estimates | ticket | yes |
| `server/ai/creditMath.test.ts:14-21` | suggest 3 | AC3 | yes |
| `server/ai/parity.test.ts` | cap parity (imports `../../src/features/outfits/suggest.ts`, as it already imports `src/shared/**`) | AC5 | yes |
| `src/features/outfits/suggest.test.ts:495` | `toBe(30)` | AC5 | no |

Not touched (fixtures with `suggest: 1` in `src/**` tests stay; the client reads `costs.suggest` from `GET /api/ai/credits`, F7).

## Data model / migration
None. `ai_spend_ops` already stores provider/model per row; a fallback simply writes two rows. `credit_ops` unchanged.

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| POST | `/api/ai/suggest-outfits` | unchanged shape; `candidateIds` max **30** (was 20) | unchanged `{ outfits }` | unchanged set; 400 for 31 candidates; the error code after a failed fallback is the last attempt's code | signed-in user |
| GET | `/api/ai/credits` | — | `costs.suggest` becomes 3 (value change only) | unchanged | signed-in user |

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `config.test.ts › loadSuggestProvider: unset -> claude; "claude"; "gemini"` | AC1 |
| `config.test.ts › loadSuggestProvider: "", "Claude", " claude", "openai" -> AiConfigError naming the variable, never the value` | AC1 |
| `config.test.ts › initAi: invalid provider throws even when AI_KEK is unset, and AI_KEK is still removed`; `initAi returns suggestProvider` (update `:44` expectation) | AC1 |
| `index.cli.test.ts › TUDO_SUGGEST_PROVIDER=bogus / empty -> exit 2, stderr names the variable, not the value` | AC1 |
| `shared.test.ts › kindTargets(claude) = suggest [claude sonnet, gemini 3.8 flash]; kindTargets(gemini) reversed; photo_fill [SHARED_TEXT]; outfit_render [SHARED_IMAGE]; frozen` | AC1 |
| `shared.test.ts › every target of every kind is priced for that kind (estimateMicroUsd != null)` | AC4, D53 |
| `paidCall.test.ts › fallback matrix: primary {provider_unavailable, provider_rate_limited, provider_bad_response} -> exactly one fallback call; {invalid_key, key_forbidden, model_unavailable} -> none` | AC2 |
| `paidCall.test.ts › primary key not_configured or key_unreadable -> no primary reserve/call, fallback called once` ; `both keys missing -> stop with the primary's code, nothing reserved` | AC2, A2 |
| `paidCall.test.ts › credits_exhausted / welcome_pending / cap_reached on the primary reserve -> no provider call at all` | AC2 |
| `paidCall.test.ts › fallback reserve cap_reached -> ai_cap_reached, refunded, no second call; unpriced -> server_misconfigured` | A5 |
| `paidCall.test.ts › fallback: two spend reserves with their own provider/model; first settled with its code (rate_limited released, others charged), second ok; one credits.commit` | AC3, AC4 |
| `paidCall.test.ts › both fail: two settles, credits.refund once with the last code` | AC3 |
| `paidCall.test.ts › res destroyed after primary failure -> no fallback call, refund with the primary's code` | A7 |
| `paidCall.test.ts › DB error between attempts -> refund internal once, rethrow` | no double-settle |
| `paidCall.test.ts › single-target kinds (photo_fill, outfit_render) unchanged: one open, one reserve, call gets provider` | regression |
| `suggestOutfits.test.ts › provider claude: one fetch to CLAUDE_MESSAGES_URL, model claude-sonnet-5-5, max_tokens 2048, x-api-key only` | AC1 |
| `suggestOutfits.test.ts › provider gemini: one fetch to GEMINI_BASE + gemini-3.8-flash, thinkingLevel low` | AC1 |
| `suggestOutfits.test.ts › claude 503 -> gemini answers: 200, two fetches, balance 997, one commit` | AC2, AC3 |
| `suggestOutfits.test.ts › claude answer fails validateSuggestions -> gemini called once` | AC2 |
| `suggestOutfits.test.ts › both fail: 502, balance unchanged, same-key replay answers the last code with no fetch` | AC3 |
| `suggestOutfits.test.ts › claude 401 (invalid_key) -> no gemini call, refund` | AC2, A3 |
| `suggestOutfits.test.ts › no claude key, gemini key -> one gemini fetch, fallback:true` | AC2 |
| `suggestOutfits.test.ts › replay of a committed fallback op returns the stored outfits, no fetch` | idempotency |
| `suggestOutfits.test.ts › 31 candidate ids -> 400 before any DB query or reserve; 30 -> 200 with aliases i1..i30 and no i31` (replaces `:400`) | AC5 |
| `suggestOutfits.test.ts › 30 candidates + 40 avoid ids fit in 8192 bytes` | AC5 |
| `suggestOutfits.test.ts › ai_suggest log keys per path: exactly {event,id,code,ms,provider,fallback,primaryCode} (+cache on hit); no key, names, reasons` | AC6 |
| `claude.test.ts › tag request max_tokens 1024; suggest request max_tokens 2048` | ticket |
| `spendPrices.test.ts › KIND_CEILINGS.suggest.inputTokens >= bytes of worst-case 30-candidate prompt + schema + 1000 margin + Claude tool overhead` (replaces the 40-candidate test at `:171`) | ticket |
| `spendPrices.test.ts › suggest estimate for claude-sonnet-5-5 and gemini-3.8-flash equals the formula with the new ceiling (exact numbers)` | AC4 |
| `creditMath.test.ts › CREDIT_PRICES … suggest 3` | AC3 |
| `parity.test.ts › AI_CANDIDATE_CAP equals SUGGEST_LIMITS.candidates (30)` | AC5 |
| `suggest.test.ts:495 › AI_CANDIDATE_CAP is 30` | AC5 |

## Approach
1. **Config (R-a).** `loadSuggestProvider` in `server/ai/config.js`, copying the `TUDO_AUTH_MODE` pattern (`server/auth.js:20-21`). `initAi` validates it before the AI-off return so a typo fails startup even with AI off; the existing `index.js:57-60` prints `config error: <message>` and exits 2. Return `{ ai: { kek, suggestProvider } }` when on.
2. **Targets (R-b).** `SUGGEST_MODELS` + `kindTargets()` in `shared.js`; `createApp` sets `aiContext.targets` once. No module-level mutable state.
3. **runPaidCall chain (R-c).** In `paidCall.js`:
   - `const chain = ai.targets[kind]` (throw `unknown kind` if absent, as today).
   - Before `credits.reserve`: `appKeys.open(t.provider)` for each target in order; keep the ones with `ok`. If none: `stop(primary.status, primary.code)` (today's behaviour for a missing key). `not_configured` and `key_unreadable` both mean "no shared key" (A2). If the primary was skipped, the first live attempt is a fallback (`fallback: true`, `primaryCode` = the key code).
   - `credits.reserve` once; replay branch unchanged (a committed op returns `op.result` whichever provider made it).
   - `getInput` once, after the first spend reserve as today.
   - Per attempt `i`: if `i > 0 && res.destroyed` → refund with the previous code, `s.fail` (A7). `spend.reserve({ provider, model, kind })`; `cap_reached` → `ai_cap_reached`, `unpriced` → `server_misconfigured`, abandon and stop (no next target, A5). Before the first attempt keep the existing `res.destroyed` → `not_sent` / 408. `s.onAttempt?.({ provider, fallback, primaryCode })`, then `s.call({ provider, key, model, input, signal })`. On failure: `spend.settle(spendId, settleOutcome(code).spend)`; if `FALLBACK_CODES.has(code)` and a next target exists, continue (record `primaryCode = code`); else refund with `code` and `s.fail(AI_ERROR_STATUS[code] ?? 502, code)`.
   - Success: settle that row ok, `credits.commit` once, `onCommitted`, `s.done("ok")`, send.
   - Track `currentSpendId` and a `settled` flag so `abandon` / `catch` never settle a row twice or miss the live one.
   - `FALLBACK_CODES = Object.freeze(new Set(["provider_unavailable", "provider_rate_limited", "provider_bad_response"]))`, exported. Reservation TTL (10 min) covers 2 × 30 s.
4. **Route (R-d).** `suggestOutfits.js` `call({ provider, key, model })` picks the adapter; same prompt/schema/validator; validator failure returns `provider_bad_response` (already, `outfitSuggest.js:278`), so it falls back. `done` merges `meta` (initially `{ provider: null, fallback: false, primaryCode: null }`). Cache key and cache flow unchanged.
5. **Claude max_tokens (R-e).** Parameter on `claudeToolCall`, 2048 from `suggestWithClaude`.
6. **Spend ceiling (R-f).** Rewrite the ceiling test for 30 worst-case candidates: names and materials at `SUGGEST_LIMITS.name`/`.material` (60) chars of multi-byte Vietnamese, every colour and season, an occasion, every candidate in avoid, + schema JSON + 1,000 margin + 500 for Claude tool-use overhead. Run it, then set `inputTokens` to that number rounded up to the next 1,000 (expected ~28,000). If it measures above 32,000, keep 32,000 and note it in impl-log. Keep `outputTokens: 4_096` (covers Gemini 2,048 + 2,048 thinking; Claude 2,048).
7. **Price and cap (R-g, R-h).** `CREDIT_PRICES.suggest = 3`; caps to 30 on both sides with the parity test; docs lines.
8. **Config docs.** `.env.example`, `server/README.md`.
9. Run all checks.

Rules: R1 (client unchanged except a constant; data still through the repo), R3 (no secret in client; key only in `x-api-key` / `x-goog-api-key`, tested), R5 (n/a), R6 (no UI copy change), R7 (credits-route gating and Claude error mapping go to follow-ups, A1/A12), R8 (unit tests for config, targets, chain, ceiling, price, cap). R2/R4 reference Supabase and do not apply to this server-only change.

## Specialist input used
`consult-software-architect.md`:
- R-a adopted (validation before the AI-off check; also covers env when AI is off).
- R-b adopted; additionally `suggest` is removed from `KIND_TARGET` so no stale single target remains.
- R-c adopted in full (chain, one credit op, per-attempt spend, destroyed check before the fallback, `FALLBACK_CODES`). Log meta goes through a new optional `onAttempt` hook instead of changing `done`/`fail` signatures shared with tag-photo and render.
- R-d, R-e, R-g, R-h, R-j adopted.
- R-f adopted with an extra 500-token Claude tool overhead in the margin.
- R-i option (1) adopted: credits route unchanged, follow-up (A1).
- Risks: capacity (A6), silent permanent fallback (A4, A12), stacked PR (resolved: F-712.1 merged), M-69 (A11).

## Assumptions
Ming confirms these at the plan-approval gate. Each line gives the default that will be built.

- **A1 (OQ-1) Credits route is unchanged.** `GET /api/ai/credits` keeps computing `provider`/`capReached` from `SHARED_TEXT` (`creditsRoute.js:25-26,44`), so the client can show "misconfigured" for suggest when only a Claude key is stored, and `capReached` is only a hint for suggest. The Gemini key already exists for photo fill, so users will not see this in practice. Follow-up ticket: add `suggest: { provider, capReached }` and gate `OutfitsModal.tsx:126` on it.
- **A2 (OQ-2) An unreadable primary key counts as a missing key**, so the fallback runs. `key_unreadable` sends nothing to a provider.
- **A3 (OQ-3) `invalid_key`, `key_forbidden` and `model_unavailable` do not fall back**, as D62(4) lists only three codes. The user gets the error and the credits are refunded.
- **A4 (OQ-4) The log line adds `primaryCode`**, a fixed enum (the primary's failure or key code, `null` when there was no fallback), next to `provider` and `fallback`. Without it a permanent fallback cannot be diagnosed. It carries no key, names, reasons or result. If Ming says no, it is dropped and the log test asserts exactly `{event,id,code,ms,provider,fallback}`.
- **A5 (OQ-5) The fallback's own spend reserve can hit the cap** after the primary failed. Then the answer is `ai_cap_reached` (503) with credits refunded and no second call. The primary's estimate stays or is released according to its code (D53). An `unpriced` fallback answers `server_misconfigured`.
- **A6 (OQ-6) Capacity notice under the $20 cap.** Pessimistic estimates with the lowered ceiling (~28k input, 4,096 output) are about 97,000 µUSD (~$0.097) per Claude Sonnet call and about 73,000 µUSD per Gemini 3.8 Flash call. The old Flash-Lite figure was ~19,800 µUSD. Claude-primary suggestions therefore fit about **190–205 per month app-wide**, down from ~1,000. The consult's ~190 figure uses the old 32k ceiling. A tap that falls back holds about $0.17. Photo fill and renders share the same $20. Real provider charges are lower than these estimates, but the meter counts the estimates. 3 credits is ~$0.012 at D53's $0.004 per credit. Per-provider ceilings or a different cap need a separate decision and are not built here.
- **A7 The client leaves after the primary failed:** no fallback is dispatched and the credits are refunded with the primary's code (same-key replay answers it). The existing 408 `request_timeout` before the first call is unchanged. Once the fallback is dispatched it is not aborted (F-707.3 behaviour).
- **A8 Both providers' keys are opened before the credit reserve.** This adds one extra key read/decrypt per tap. It keeps "nothing reserved when no key exists" and the stop code is the primary's.
- **A9 Env value matching.** The value is exact and lowercase. Empty is invalid. It is validated even when `AI_KEK` is unset.
- **A10 Tests and default.** `createApp` defaults to `claude` when `ai.suggestProvider` is absent. The route test harness defaults to `gemini` so the existing Gemini-shaped fixtures stay valid. Claude paths are covered by new tests.
- **A11 Release notice (D62(8), M-69).** Claude is reachable as the **fallback** even with `TUDO_SUGGEST_PROVIDER=gemini`. Until M-69 is done, the Claude shared key must stay unstored, whatever the env value. With the default `claude` and no Claude key, every suggestion runs on Gemini 3.8 Flash (`fallback:true`). That costs more than today's Flash-Lite and is allowed by D62.
- **A12 Claude error mapping is unchanged.** `mapClaudeError` maps 400/529 to `provider_unavailable`, so a request bug on our side would fall back on every tap. This is not changed here because it is shared with tag-photo. Follow-up ticket: map 400 to `provider_bad_response` or a distinct code. A4's `primaryCode` makes this visible meanwhile.
- **A13 F-1201.1 overlap.** It is not merged, so the constant is set to 3. If F-1201.1 lands later, its "defaults equal today's constants" picks up 3 (ticket technical note).
- **A14 Hotspots.** F-712.3 (BACKLOG, depends on this) edits `server/ai/outfitSuggest.js`, `server/ai/suggestOutfits.js`, `src/features/outfits/suggest.ts` and their tests. F-1201.1 (BLOCKED) edits `server/ai/creditMath.js`. No `IN_PROGRESS`/`REVIEW`/`DONE` ticket shares these files.
- **A15 The same-day cache key has no provider in it**, as the ticket says. A row written earlier that day by another provider (or by Flash-Lite before deploy) is served at 0 credits.
- **A16 Size.** About 250 non-test lines plus about 350 test lines. That is above the ~400 guide, but this is one cohesive change (chain + config + constants) whose tests cannot be shipped separately, so no split.

## Blocking questions
None. All open questions have defaults (A1–A16) for Ming to confirm at the plan-approval gate.

## Split proposal
None. See A16.

## Amendment 1 (2026-12-13)
Source: ticket.md Notes, "2026-12-13 Ming: 'thêm migration đặt giá 3 credit' → option (a): a new migration sets `ai_config.price_suggest` to 3 (only where it is still 1). Plan amendment approved (High path: `db/migrations/**`)." and review.md Attempt 2, Issue D ("plan and Ming list not amended for the migration"). This amendment supersedes "Data model / migration: None", the "F-1201.1 is not merged" line in the header, and A13, A6 and the ceiling numbers in Approach §6 where they differ.

- **Price source (A13 no longer holds).** F-1201.1 is merged, so the charged price is read from `ai_config.price_suggest` (migration default 1), not from the `CREDIT_PRICES` constant. `CREDIT_PRICES.suggest = 3` stays as the documented default only.
- **New migration (High path, Ming-approved):** `db/migrations/20261213170000_ai_config_suggest_price.sql` sets `price_suggest` to 3 where it is still 1. It runs under forced RLS via the transaction-local setting `tudo.maintenance = 'ai-config-admin'`. The applied F-1201.1 migration is not edited (R2).
- **Files added to the table:** the migration above; `server/ai/aiConfig.db.test.ts` and `server/migrator.db.test.ts` (DB tests); `db/migrations/README.md` (one line); `work/ming-todo.md` (M-75).
- **AC3 verification row added:** `aiConfig.db.test.ts › migration 20261213170000 …` (price 1 becomes 3, an admin-set value other than 1 is untouched), run with `TEST_DATABASE_URL`. `migrator.db.test.ts` is updated for the new version.
- **Ming step (M-75 in `work/ming-todo.md`):** apply `20261213170000_ai_config_suggest_price` with the usual `migrate` step before deploying. Until then suggestions charge 1 credit. Ming verification "balance drops by 3" requires the migration to be applied.
- **Security B1 fixes added (supersede A6 and §6):** prompt colours and seasons are allow-listed (`COLOR_IDS`, `SEASONS`) and deduped in `buildSuggestPrompt`; `KIND_CEILINGS.suggest.inputTokens` is now **25,000** (was ~28,000 planned, 15,000 in attempt 1) with a worst-case suggest ceiling test; a runtime size guard in `suggestOutfits.js` runs before `runPaidCall` (prompt bytes + schema bytes + 1500 above the ceiling gives 503 `server_misconfigured`, no reserve, no spend). `server/ai/spend.test.ts:132-136` was changed out of plan and accepted by the reviewer.
- **Hotspot (security S5):** version `20261213170000` is also planned in `work/tickets/F-1201.1/plan.md` for F-1201.4 slice b. F-1201.4 must use a later version.
