# Consult: software-architect, F-712.2 (provider switch with fallback)

## Findings
F1. **Single-target runner.** `runPaidCall` (`server/ai/paidCall.js:101-214`) is built around one target: `KIND_TARGET[kind]` (`server/ai/shared.js:18-22`, a frozen import-time constant). Order: one `appKeys.open(target.provider)` before the credit reserve (missing key → `stop(409, not_configured)`, nothing reserved); one `spend.reserve`, one `s.call`, one `spendId` captured by `abandon()`. A fallback needs per-attempt spend handling inside this function; it cannot live in the route's `call` callback, which has no access to the spend meter, so "a reservation per provider call" could not be met there.

F2. **Ledger and meter semantics already fit.** `credits.reserve` happens once per op key; `credits.refund` stores `errorCode`, which a replay answers (`replayAnswer`, l.56-70). A replay of a committed op returns `op.result` whichever provider produced it, so idempotency needs no change. `settleOutcome` / `isConfirmedNoCharge`: `provider_rate_limited` releases its estimate; `provider_unavailable` and `provider_bad_response` keep theirs (charged), matching D53, including a `validateSuggestions` failure after the provider answered.

F3. **Adapters.** `suggestWithClaude` and `suggestWithGemini` take the same `{fetch,key,model,prompt,schema,signal,timeoutMs}` and return the same `{ok,input}|{ok:false,code}`. Claude `max_tokens: 1024` is hard-coded in the shared `claudeToolCall` (`server/ai/claude.js:55`), also used by tag-photo. `mapClaudeError` maps every non-401/403/404/429 status, including 400 and 529, to `provider_unavailable`: a request bug on our side would silently fall back to Gemini on every tap and cost two calls. `gemini-3.8-flash` is already in `GEMINI_PARAMS` (`thinkingLevel: "low"`, `maxThinkingTokens: 2048`); both models are in `PRICES` and `AI_MODELS`.

F4. **Config.** `initAi` (`server/ai/config.js:26`) returns early when `AI_KEK` is unset. Pattern to copy: `TUDO_AUTH_MODE` (`server/auth.js:20-21`): `?? default`, exact match, empty is an error, message never contains the value. `index.js:53-60` already exits 2 on `AiConfigError`. `createApp` builds `aiContext` from `ai` (`server/app.js:85-105`), the natural place to inject resolved targets.

F5. **Spend numbers.** `KIND_CEILINGS.suggest` = `{inputTokens: 32_000, outputTokens: 4_096}` (comment still says 40 candidates). Pessimistic estimate: Sonnet 5.5 64,000 + 40,960 = **104,960 µUSD (~$0.105)**; Gemini 3.8 Flash 48,000 + 30,720 = **78,720 µUSD**; old Flash-Lite ~19,840 µUSD. The meter sums estimates for every non-released row (`SPENT_SQL`), so under $20 Claude-primary suggestions fit ~190/month app-wide (was ~1,000); a fallback tap holds ~$0.18. Worst-case input at 30 candidates ≈ 800 B/item → ~24 KB + ~2.3 KB instructions + ~0.7 KB schema + Claude tool overhead ≈ 28k tokens (≤1 token/byte). "Lowering" means roughly 32k → 28k.

F6. **Candidate cap.** Server `SUGGEST_LIMITS.candidates: 20`, `avoid: 40`, `bodyBytes: 8192` (`server/ai/outfitSuggest.js:8-17`); client `AI_CANDIDATE_CAP = 20` (`src/features/outfits/suggest.ts:237`), asserted in `suggest.test.ts:495`. Largest body at 30 candidates ≈ 2.9 KB, so 8192 is enough even with F-712.3 colours. Comments at `suggestOutfits.js:5` and `docs/feature-list.md:332` say 20.

F7. **Price 1 → 3.** Only source: `CREDIT_PRICES.suggest` (`server/ai/creditMath.js:8`). The client reads `costs.suggest` from `GET /api/ai/credits` (`creditsRoute.js:41`) via `aiAvailability` / `AiCreditsPanel`; no hard-coded client copy (only fixtures with `suggest: 1`, which can stay). Asserts to update: `creditMath.test.ts:14-21`, `paidCall.test.ts:113-115`, any "1 credit" test title in `suggestOutfits.test.ts`. Docs: `docs/feature-list.md:336`, `:498`.

F8. **F-1201.1 is not on main.** It is BLOCKED (deps F-1200, F-1202); no settings table; `CREDIT_PRICES` is still a constant. F-1201.1's scope says "defaults equal today's constants", so setting the constant to 3 is the whole overlap.

F9. **Credits route mismatch (not in the ticket).** `creditsRoute.js:25-26,44` computes `provider` and `capReached` from `SHARED_TEXT` (Gemini Flash-Lite). `OutfitsModal.tsx:126` gates suggest on `aiAvailability(load, true, "suggest")`, which returns `misconfigured` when `view.provider === null`. With only a Claude key, the server would serve suggestions but the client blocks them; near the cap, `capReached` can be false while suggest (~$0.10) is refused (server still decides; hint only). `AiCreditsPanel` labels the text provider as Gemini.

F10. **appKeys.** `open(provider)` returns `not_configured` or `key_unreadable`; neither sends anything to a provider. `isAppKeyProvider` accepts `claude`.

F11. F-712.1 is DONE but PR #147 was not merged at consult time; this ticket stacks on it.

## Recommendations
R-a. **Provider config (AC1).** `loadSuggestProvider(env)` in `server/ai/config.js`: `env.TUDO_SUGGEST_PROVIDER ?? "claude"`, exactly `claude|gemini`, else `AiConfigError("TUDO_SUGGEST_PROVIDER must be claude or gemini")` without the value; empty is invalid. Call it in `initAi` before the `AI_KEK` off-check. Return it on `ai`, resolve targets once in `createApp` (`aiContext.targets`). Add to `.env.example` and `server/README.md`. Tests: unset → claude, `gemini`, `""`, `"Claude"`, `" claude"` → error; message has no value.

R-b. **Targets in shared.js.** Keep `SHARED_TEXT` for photo fill. Add `SUGGEST_MODELS = { claude: "claude-sonnet-5-5", gemini: "gemini-3.8-flash" }` and pure `kindTargets(suggestProvider)` → `{ photo_fill: [SHARED_TEXT], suggest: [primary, other], outfit_render: [SHARED_IMAGE] }`. Prefer `runPaidCall` reading `ai.targets` (no module-level mutable state). Test every target is priced for its kind.

R-c. **runPaidCall: ordered chain, one credit op (AC2–AC4).** Generalise to a target list (length 1 for other kinds).
1. Resolve keys before the credit reserve; keep `ok` ones; empty chain → `stop` with the primary's code; `fallback = true` when the primary was skipped. Treat `not_configured` and `key_unreadable` as "no shared key" (OQ-2).
2. `credits.reserve` once; replay unchanged.
3. `getInput` once; reuse `input`; hash once.
4. Per attempt: `spend.reserve({provider, model, kind})`; on `cap_reached` / `unpriced` abandon with `ai_cap_reached` / `server_misconfigured` and do not try the next target. Check `res.destroyed`: before the first attempt keep `not_sent` / 408; before the fallback, refund rather than dispatch a second paid call nobody waits for. Call `s.call({provider, key, model, input, signal})`. On failure `spend.settle(thisSpendId, code)`; if `code ∈ FALLBACK_CODES = {provider_unavailable, provider_rate_limited, provider_bad_response}` and a next target exists, continue; otherwise refund with that code.
5. On success settle that row, commit once, then `onCommitted`.
6. Track `currentSpendId` so `abandon` / `catch` never double-settle or miss a row.
7. `FALLBACK_CODES` frozen and exported from `paidCall.js`. `invalid_key`, `key_forbidden`, `model_unavailable` do not fall back (OQ-3).
8. `done(code, extra)` receives `{ provider, fallback }` (last attempt's provider, or `null` on replay/early stop). Optional `primaryCode` in OQ-4.
9. The 10-minute reservation TTL covers 2 × 30 s timeouts; Cloudflare's 100 s limit is above 60 s.

R-d. **Route.** In `suggestOutfits.js` `call`, dispatch `provider === "claude" ? suggestWithClaude : suggestWithGemini` with the same prompt, `buildSuggestSchema(aliases)` and `validateSuggestions`. Cache key unchanged. Update the header comment.

R-e. **Claude max_tokens.** Make `maxTokens` a `claudeToolCall` parameter: default 1024 (tag-photo), 2048 from `suggestWithClaude`. Test both request bodies.

R-f. **Spend ceiling.** Set `KIND_CEILINGS.suggest.inputTokens` from a test that builds the worst-case prompt (30 candidates, 60×4-byte names and materials, all colours and seasons, occasion, all avoid) + schema bytes + ~1,000 tokens margin and asserts ≤ `inputTokens` (expect ~28,000). Keep `outputTokens: 4_096`. Fix the stale comment. Tests: exact Sonnet and Flash estimates; a fallback creates two `ai_spend_ops` rows with their models.

R-g. **Cap 30.** `SUGGEST_LIMITS.candidates = 30`, `AI_CANDIDATE_CAP = 30`, parity assertion. Route test: 30 accepted, 31 → 400. Keep `bodyBytes: 8192`; test a 30 + 40-avoid body fits.

R-h. **Price.** `CREDIT_PRICES.suggest = 3`; update asserts and docs (F7). Route test: successful fallback commits once at 3 credits; both failing refunds (balance unchanged, `errorCode` = last code, replay answers it). Comment `D62(5): 3 credits`.

R-i. **Credits route (F9).** (1) Recommended: leave the contract, record a follow-up (the Gemini key exists for photo fill, so the false "misconfigured" does not show in practice). (2) Add `suggest: { provider, capReached }` like `render` and gate `OutfitsModal` on it: scope growth under R7.

R-j. **Logs.** One test per path (primary ok, fallback ok, both fail, missing primary key, replay): `ai_suggest` keys exactly `{event,id,code,ms,provider,fallback}` (+ `cache` on hit); no key, names or reasons.

## Risks
- **Capacity drop under the cap (high impact, certain):** Claude-primary suggestions ~5× more expensive against $20; a fallback tap holds two estimates. Per-provider output ceilings would cut the Sonnet estimate by ~20k µUSD but need `KIND_CEILINGS` per provider (out of scope).
- **Silent permanent fallback:** a Claude 400 from our own request maps to `provider_unavailable`; fallback becomes the normal path at double cost; hard to spot without the primary's code in logs.
- **Double reservation leaks on DB errors:** an attempt row stays `reserved` if the DB throws between attempts (existing behaviour, now two rows).
- **Paying when the client has left:** avoided by the R-c step 4 check.
- **Stacked PR** on F-712.1 (#147).
- **M-69** still applies; the Sonnet `PRICES` row is from 2026-12-08, unverified.

## Open questions
- OQ-1. Credits-route gating (R-i): follow-up ticket (recommended) or in scope now?
- OQ-2. Does primary `key_unreadable` count as "no shared key" and fall back? Recommendation: yes.
- OQ-3. Should primary `invalid_key`, `key_forbidden`, `model_unavailable` fall back? Recommendation: keep D62 (no).
- OQ-4. May the log carry `primaryCode` (fixed enum) besides `provider` and `fallback`?
- OQ-5. Fallback spend reserve hits the cap after the primary failed: answer `ai_cap_reached` (recommended) or the primary's code?
- OQ-6. Show Ming the ~190 suggestions/month figure before M-69, or make ceilings per provider (decision outside this ticket)?
