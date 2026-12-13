# F-712.2: Suggestion provider switch (Claude Sonnet 5.5 / Gemini 3.8 Flash) with automatic fallback

| Field | Value |
|---|---|
| State | DONE |
| Priority | P1 |
| Size | M |
| Areas | architecture, security, data |
| Gate | plan-approval |
| Depends on | F-712.1 |
| Needs Ming | — |
| Attempts | 2 |
| Created | 2026-12-13 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/152 |

## Goal
Outfit suggestions run on a stronger model chosen by the owner (Claude Sonnet 5.5 or Gemini 3.8 Flash), and keep
working when that provider fails by falling back to the other one.

## Scope reference
- `docs/feature-list.md` F-712 (F-712.2).
- `work/decisions.md` D62 (3)–(6); amends D52 ("Gemini for text by default") for suggestions only; credit price under D53.

## Scope
- Env var `TUDO_SUGGEST_PROVIDER` = `claude` | `gemini` (default `claude`). The other provider is the fallback.
  An invalid value stops the server at startup with a config error. Name added to `.env.example` (no value).
- Models fixed in code (`server/ai/shared.js`): `claude-sonnet-5-5`; `gemini-3.8-flash` (thinking `low`).
  Photo fill is unchanged (Gemini 3.5 Flash-Lite).
- `server/ai/suggestOutfits.js` calls `suggestWithClaude` or `suggestWithGemini` with the same prompt, schema and
  `validateSuggestions`.
- Fallback, one attempt only: primary has no shared key → go straight to the fallback; primary answers
  `provider_unavailable`, `provider_rate_limited` or `provider_bad_response` (including a result that fails
  validation) → call the fallback once. App-side errors (credits, cap, bad request) never fall back.
- Credits: suggestion price 1 → 3 (`server/ai/creditMath.js` and any copy that shows it). One charge per tap even
  with a fallback; both failing refunds.
- Spend meter: the fallback call reserves its own pessimistic estimate; a failed call's estimate stays (D53).
  `KIND_CEILINGS.suggest` lowered to the real prompt size for about 30 candidates.
- Claude `max_tokens` for suggest raised to about 2048.
- Candidate cap 20 → 30 on client (`AI_CANDIDATE_CAP`) and server (`SUGGEST_LIMITS.candidates`), kept equal by tests.
- Logs add `provider` and `fallback` (fixed fields only).

## Out of scope
- Admin UI for the provider choice (env var only, D62).
- Per-user model choice.
- Changing the photo-fill provider.

## Acceptance criteria
- [ ] With `TUDO_SUGGEST_PROVIDER=claude` the suggest route calls Anthropic with `claude-sonnet-5-5`; with `gemini` it calls Gemini with `gemini-3.8-flash`; unset means claude; an invalid value fails startup.
- [ ] Primary errors `provider_unavailable` / `provider_rate_limited` / `provider_bad_response` and a missing primary key trigger exactly one fallback call; credit, cap and validation-of-request errors do not.
- [ ] A suggestion costs 3 credits, charged once per tap whether or not the fallback ran; both providers failing refunds the credits.
- [ ] The spend meter holds a reservation for each provider call made, priced by that call's model.
- [ ] Up to 30 candidates are accepted end to end; 31 is rejected with 400.
- [ ] Logs carry `provider` and `fallback` and never the key, names, reasons or the result.
- [ ] Checks green.

## Technical notes
- Files: `server/ai/shared.js`, `server/ai/suggestOutfits.js`, `server/ai/claude.js`, `server/ai/paidCall.js` (if the
  fallback needs a second reservation), `server/ai/spendPrices.js`, `server/ai/creditMath.js`, `server/ai/outfitSuggest.js`,
  server config, `src/features/outfits/suggest.ts`, `.env.example`, tests.
- `KIND_TARGET.suggest` is a single target today; the plan decides how `runPaidCall` handles a second provider call
  inside one credit op (idempotency replay must still return the stored result).
- The same-day cache key is unchanged (no provider in the key).
- Overlap with F-1201.1 (admin-editable credit prices, D61): both touch `CREDIT_PRICES` in `server/ai/creditMath.js`. Here 3 is the default suggestion price; if F-1201.1 lands first, set the default there and keep the admin override. Provider switching stays out of the admin screen (OQ-24, D61); the env var is the only switch.
- Release precondition (Ming, M-69): Claude shared key on a paid tier with no training on inputs (D54), Anthropic
  console spend cap, live Sonnet 5.5 price confirmed in `spendPrices.js`, env var set on the home server.
- High path (`server/**`): plan approval; security review runs.

## Test plan
- Unit: provider selection, startup validation, fallback matrix, single charge + refund, spend reservations, cap 30, log fields.
- Manual: with each env value, a suggestion returns 3 outfits; credit balance drops by 3.

## Notes / answers from Ming
Waiting for Ming: plan approval (High tier)
- Plan approved (2026-12-13): Ming "duyệt plan F-712.2"; defaults A1–A16 accepted.
- 2026-12-13 (brainstorm): "flexible giữa Claude sonnet 5.5 và gemini"; "admin chọn + tự động dự phòng, biến môi trường, 3.8 flash"; "tăng 3 credit".

Waiting for Ming: AC3 price decision (review attempt 1): (a) migration setting `ai_config.price_suggest` to 3, or (b) price stays a Ming setting (AC3 reworded, ming-todo SQL step).

- 2026-12-13 Ming: "thêm migration đặt giá 3 credit" → option (a): a new migration sets `ai_config.price_suggest` to 3 (only where it is still 1). Plan amendment approved (High path: `db/migrations/**`).

## Handoff

### 2026-12-13 — claude — BLOCKED
- Agent calls: 2 (software-architect×1 default 90k; planner×1 default; in/out split not reported)
- Done: architecture consult saved; plan.md written, Status READY.
- In progress / next: Ming approves plan.md and confirms A1–A16 (M-74), then `/run F-712.2` resumes at IMPLEMENT.
- Gotchas: capacity under the $20 cap drops to ~190–205 Claude suggestions/month (A6); Claude key must stay unstored until M-69 (A11). Board on `main` not updated (session may push only to its own branch).

### 2026-12-13 — claude — BLOCKED
- Agent calls: 3 this resume (implementer×1 default 145k; reviewer×1 default 91k; security-ai-generated-code-auditor×1 default 93k; in/out split not reported)
- Done: attempt 1 implemented (checks green); review REWORK (AC3: live price comes from `ai_config.price_suggest`, default 1, since F-1201.1 merged); security 🔴 B1 (spend ceiling not a worst case). M-69 reworded per security S2.
- In progress / next: Ming picks (a) or (b) for the price; then REWORK attempt 2 fixes B1, the price per Ming's choice, and the docs lines (review 🟡).
- Gotchas: Ming items collided twice with main (M-72, M-73); approval item is now M-74.

### 2026-12-13 — claude — DONE
- Agent calls this resume: 7 (implementer×2 default 62k+32k; reviewer×2 default 80k+51k; security-ai-generated-code-auditor×2 default 62k+49k; planner×1 sonnet 32k; in/out split not reported). Ticket total: 13 calls, ~1.05M tokens.
- Done: rework 2 (price migration per Ming, B1 allow-lists + worst-case ceiling + runtime guard, docs) and rework 3 (DB test fixes, S4; ceiling 26,000); plan Amendment 1; review PASS attempt 3 with all DB tests green; security PASS; PR #152.
- In progress / next: Ming reviews and merges PR #152; then M-75 (apply migration) and M-69 before storing a Claude key; then F-712.3.
- Gotchas: S5 version clash with F-1201.4's planned migration; flaky timing tests (OutfitsModal, TryOnPanel, renderRoute.db). Board on `main` not updated.
