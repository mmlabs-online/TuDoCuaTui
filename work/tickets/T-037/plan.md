Status: READY (Q1 = A, Ming 2026-12-16)

# Plan — T-037: Map Claude 400 and 529 to their own error codes

## Scope summary
- D62(4), `work/decisions.md:71`: "**Fallback.** The other provider is called once when the primary has no shared key or answers `provider_unavailable`, `provider_rate_limited` or `provider_bad_response`; app-side errors never fall back."
- D62(5): "each provider call reserves its own estimate in the spend meter and a failed call's estimate stays (D53)."
- Ticket scope: "`mapClaudeError`: 400 maps to an app-side code that is **not** in `FALLBACK_CODES`. 529 maps to `provider_rate_limited` (or `provider_unavailable`, as the plan decides with reasons)." "If the Gemini mapper has the same gap, apply the same rule there." "The new code reaches the client as an existing user-facing message (no new copy unless the plan needs it)."
- Out of scope (ticket): changing which codes fall back beyond keeping a 400 from falling back; retries.

Current behaviour (verified):
- `server/ai/providerErrors.js:5-18` `mapClaudeError` sends 400, 529 and every unknown status to `provider_unavailable`.
- `server/ai/providerErrors.js:55-73` `mapGeminiError` sends 400 + reason `other` to `provider_unavailable` (line 61).
- `server/ai/providerErrors.js:92-95` `mapOpenAiError` delegates to `mapClaudeError`, so a change there would leak into OpenAI renders and the OpenAI key check.
- `server/ai/paidCall.js:28-30` `FALLBACK_CODES` = unavailable / rate_limited / bad_response. `paidCall.js:219-231`: any other code goes to `abandon(code)`, which settles the spend and refunds credits with that code, and then answers `AI_ERROR_STATUS[code]`. So no change to `paidCall.js` is needed: a non-fallback code already means "no second call + refund".
- `server/ai/catalog.js:55,59`: `provider_rate_limited: 429`, `internal: 500`, both already declared.
- `server/ai/spendPrices.js:146-152`: `provider_rate_limited` is a no-charge outcome (estimate released). `internal` is not, so its estimate stays charged (conservative, D53/D62(5)).
- `server/ai/suggestOutfits.js:51-62`: `fail` logs `{ event: "ai_suggest", id, code, ms, provider, fallback, primaryCode }` and sends the error with **no** requestId. The requestId is added only in the route's catch (`:174`), so the consult's "it gets a requestId" holds only for thrown errors, not for this path.
- `src/features/outfits/copy.ts:55-66`: `internal` falls to the default note "AI không khả dụng, đang dùng gợi ý thường."; `provider_rate_limited` has "Nhà cung cấp AI đang giới hạn lượt gọi, thử lại sau ít phút." No copy change is needed.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | A Claude 400 on a suggestion does not call Gemini, refunds the credits as for any failed call, and logs the code. | `server/ai/suggestOutfits.test.ts` › "claude 400 -> no gemini call: 500 internal, refunded, spend charged, logged": one fetch (Claude only), response `[500, "internal"]`, `credits.log` = `["reserve:suggest", "refund"]`, balance 1000, `spend.settles` outcomes `["internal"]`, last `ai_suggest` log `{ code: "internal", provider: "claude", fallback: false, primaryCode: null }`. Plus `paidCall.test.ts` › "a Claude 400 (mapClaudeError) never falls back". |
| 2 | A Claude 529 maps to `provider_rate_limited` and falls back once to Gemini (D62(4)). | `providerErrors.test.ts` › "maps Claude statuses" row `[529, "provider_rate_limited"]`; `suggestOutfits.test.ts` › "claude 529 -> gemini answers once": two fetches (Claude, then Gemini), 200, `spend.settles` outcomes `["provider_rate_limited", "ok"]`, log `primaryCode: "provider_rate_limited", fallback: true`; `paidCall.test.ts` › "a Claude 529 (mapClaudeError) falls back exactly once". |
| 3 | Unknown 5xx statuses still map to `provider_unavailable`. | `providerErrors.test.ts` › "maps Claude statuses" rows 500, 502, 503, 504, 599 → `provider_unavailable`; existing `suggestOutfits.test.ts` › "claude 503 -> gemini answers" stays green unchanged. |
| 4 | Tests cover each status in `mapClaudeError` and the fallback decision in `paidCall`. | The tables and cases listed under **Tests to write** exist and pass (`pnpm test`). |
| 5 | Checks green. | `pnpm typecheck`, `pnpm format:check`, `pnpm test`, `pnpm build` all pass. |

## Ming verification after merge
None required. Optional: when Claude is live (D63 set), an `ai_suggest` log line with `code: "internal", provider: "claude"` and no `db_error` line just before it identifies a Claude 4xx (see Q1).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/providerErrors.js` | `mapClaudeError`: add `case 400: return "internal";` and `case 529: return "provider_rate_limited";`, widen the JSDoc return union with `"internal"`, add a one-line comment (400 = our request was wrong, D62(4) app-side; 529 = Anthropic overloaded, not billed). `mapGeminiError` line 59-61: the non-key 400 branch returns `"internal"` instead of `"provider_unavailable"`. `mapOpenAiError` (92-95): before delegating, `if (status === 400 \|\| status === 529) return "provider_unavailable";` so OpenAI stays exactly as today; update its doc comment. | Core of the ticket; Gemini per "apply the same rule there"; OpenAI pin per R7. | Yes (`server/**`) |
| `server/ai/providerErrors.test.ts` | `mapClaudeError` table (12-31): 400 → internal, 529 → provider_rate_limited; add 504, 599, 413, 402 → provider_unavailable. `mapGeminiError` table (103-123): `[400, "other", "internal"]`. `mapOpenAiError` table (133-143): keep 400 rows as `provider_unavailable`, add `[529, "other", "provider_unavailable"]`. | AC2-4. | Yes |
| `server/ai/claude.test.ts` | "tag: HTTP errors" (207-216): 400 → internal, 529 → provider_rate_limited. "suggest: non-2xx is mapped by mapClaudeError" (294-301): add 400 → internal, 529 → provider_rate_limited, 503 → provider_unavailable. | The existing rows assert the old mapping and would fail. | Yes |
| `server/ai/gemini.test.ts` | `ERROR_CASES` (79-90): `googleError(400)` and `"not json"` 400 → `internal`. | Existing rows assert the old Gemini mapping. | Yes |
| `server/ai/paidCall.test.ts` | Two new cases in `describe("suggest fallback chain (F-712.2, D62(4))")` (after 641): primary `call` returns `{ ok: false, code: mapClaudeError(400) }` / `mapClaudeError(529)`. Add `"internal"` to the "fallback matrix" rows (619-627) with 1 call. | AC1, AC2, AC4 (the fallback decision in `paidCall`). | Yes |
| `server/ai/suggestOutfits.test.ts` | Two route cases in `describe("provider switch and fallback (F-712.2)")` (after 1035), reusing `byUrl`, `status(n)`, `okGemini`, `lastLog`: Claude 400 and Claude 529. Optionally one case with `suggestProvider: "gemini"` and a Gemini 400 `other` → no Claude call. | AC1, AC2 end to end through the real mapper, `runPaidCall` and the log line. | Yes |

Not changed: `server/ai/paidCall.js` (FALLBACK_CODES stays the frozen D62(4) set), `server/ai/claude.js` and `server/ai/gemini.js` (they already call the mappers; their JSDoc types follow `ReturnType<typeof mapClaudeError>`), `server/ai/catalog.js`, `src/features/outfits/copy.ts`.
If another existing test asserts a 400 → `provider_unavailable` for Claude or Gemini (e.g. in `tagPhoto.test.ts`, `routes.test.ts` or `appKeys.test.ts`), the implementer updates that row only and records it in `impl-log.md`.

## Data model / migration
None.

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| POST | `/api/ai/suggest-outfits` | unchanged | unchanged | A provider 400 now answers `500 internal` (was `502 provider_unavailable` after a fallback attempt). A Claude 529 that the fallback cannot rescue now answers `429 provider_rate_limited` (only when Gemini also fails with that code; otherwise the last provider's code). | unchanged |
| POST | `/api/ai/tag-photo` | unchanged | unchanged | Gemini 400 `other` (or Claude 400, if ever configured) → `500 internal` (was `502 provider_unavailable`); Claude 529 → `429 provider_rate_limited`. | unchanged |
| PUT (admin key save, key check) | unchanged paths | unchanged | unchanged | Claude/Gemini key check 400 `other` → `500 internal` (cosmetic, see A8). OpenAI unchanged. | unchanged |

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/providerErrors.test.ts` › "maps Claude statuses" (updated table: 401, 403, 404, 429, 400 → internal, 529 → provider_rate_limited, 500, 502, 503, 504, 599, 402, 408, 413, 418, 0 → provider_unavailable; every code is in `AI_ERROR_STATUS`) | AC2, AC3, AC4 |
| `server/ai/providerErrors.test.ts` › "400 and 529 codes: 400 is not a fallback code, 529 is" (`FALLBACK_CODES.has(mapClaudeError(400)) === false`, `FALLBACK_CODES.has(mapClaudeError(529)) === true`, same for `mapGeminiError(400, "other")` false) | AC1, AC2: ties the mapper to D62(4) |
| `server/ai/providerErrors.test.ts` › "maps Gemini statuses and reasons" (`[400, "other", "internal"]`; key-reason rows unchanged) | Gemini rule |
| `server/ai/providerErrors.test.ts` › "maps statuses like Claude…" (OpenAI: 400 other / moderation_blocked and 529 stay `provider_unavailable`) | OpenAI unchanged |
| `server/ai/claude.test.ts` › "tag: HTTP errors" and "suggest: non-2xx is mapped by mapClaudeError" (updated rows) | The adapters use the new mapping; body still cancelled |
| `server/ai/gemini.test.ts` › `ERROR_CASES` rows for 400 (updated) | Gemini adapter mapping |
| `server/ai/paidCall.test.ts` › "a Claude 400 (mapClaudeError) never falls back: one call, refunded with internal, answered 500, spend settled internal" | AC1, AC4 |
| `server/ai/paidCall.test.ts` › "a Claude 529 (mapClaudeError) falls back exactly once: claude then gemini, settles [provider_rate_limited, ok], one commit" | AC2, AC4 |
| `server/ai/paidCall.test.ts` › "fallback matrix…" (row `["internal", 1]` added) | AC4 |
| `server/ai/suggestOutfits.test.ts` › "claude 400 -> no gemini call: 500 internal, refunded, spend charged, logged" | AC1 end to end |
| `server/ai/suggestOutfits.test.ts` › "claude 529 -> gemini answers once: 200, two fetches, primaryCode provider_rate_limited" | AC2 end to end |
| `server/ai/suggestOutfits.test.ts` › "gemini primary 400 -> no claude call: 500 internal" (if the `start` helper can enable Claude as fallback, which depends on T-039) | Gemini rule, end to end |

## Approach
1. If Ming changes the default of Q1, follow his answer; the steps below are the default (option A).
2. `providerErrors.js`: add the two Claude cases and the comment; change the Gemini non-key 400 branch to `internal`; pin `mapOpenAiError` 400 and 529 to `provider_unavailable`. Keep every mapper status-only (Claude) or allowlist-only (Gemini, OpenAI). Never read `message`.
3. Update the existing test rows that lock in the old mapping (`providerErrors.test.ts`, `claude.test.ts`, `gemini.test.ts`).
4. Add the `paidCall.test.ts` and `suggestOutfits.test.ts` cases above.
5. Run the checks: `pnpm typecheck`, `pnpm format`, `pnpm format:check`, `pnpm test`, `pnpm build`.

Rules: R7 (diff stays in the mappers and tests; OpenAI is explicitly pinned so nothing else moves); R8 (pure mapper logic gets table tests; checks green); R3 (no secret or provider message is logged or returned; the log line gains no new field); R6 (no new copy: `internal` and `provider_rate_limited` already have Vietnamese notes). High path `server/**`, so the gate is plan approval and a security review follows.

## Specialist input used
- consult-software-architect rec 1 (Claude 400 → `internal`, reject `bad_request`): **adopted**. `bad_request` answers HTTP 400 and its settings copy "Dữ liệu không hợp lệ" blames the user; `provider_bad_response` is in FALLBACK_CODES. Correction: on this path `fail` sends no requestId (`suggestOutfits.js:59-62`); only the catch adds one (`:174`).
- rec 2 (529 → `provider_rate_limited`): **adopted**. It stays in FALLBACK_CODES (one fallback, AC2), releases the spend estimate (Anthropic does not bill overloaded requests), and the "thử lại sau ít phút" copy fits a short overload. `provider_unavailable` would keep the estimate charged for a call that is not billed.
- rec 3 (Gemini 400 `other` → `internal`, key branches unchanged): **adopted** (ticket: "apply the same rule there").
- rec 4 (OpenAI unchanged, pinned explicitly): **adopted**, and 529 is pinned too, so OpenAI behaviour is identical.
- rec 5 (tests): **adopted**, plus route-level cases in `suggestOutfits.test.ts`.
- Risk "400 for a low credit balance": raised as **Q1** below. The consult's alternative (read an allowlisted `error.type`) does not separate the cases: Anthropic uses `invalid_request_error` both for a malformed request and for the low-balance case, and only `message` (which we never read) differs. So the choice is status-level: stop or fall back.
- Risk `AI_BATCH_OFF` with Claude photo fill: noted as A7.
- Risk `checkClaudeKey` cosmetic: noted as A8.

## Assumptions
- **A1 (code for a 400): `internal` (500).** Not in FALLBACK_CODES, already in `AI_ERROR_STATUS`, outfits note is the generic "AI không khả dụng, đang dùng gợi ý thường." No new error code (ticket: existing message). The estimate stays charged (D62(5)). Anthropic does not bill a 400, so the meter overstates slightly. That is conservative and accepted.
- **A2 (529): `provider_rate_limited`** (reasons under Specialist input).
- **A3 (413 `request_too_large`): unchanged, stays `provider_unavailable`** (falls back). Default: no change. The ticket names only 400 and 529. A suggestion cannot reach 413 because the input ceiling guard (`suggestOutfits.js:121-126`) stops oversized prompts before any call. Photo-fill images are resized well below Anthropic's limit. Treating 413 as app-side can be a follow-up if Ming wants it.
- **A4 (logging): no new log field.** The existing `ai_suggest` line already logs `code`, `provider`, `fallback`, `primaryCode` and the request `id`. After this change `code: "internal"` with a non-null `provider` and no preceding `db_error` line happens only for a provider 400, so the line identifies it. Default: do not thread the raw provider status through `call` → `runPaidCall` (it would change the `PaidCall` contract in `paidCall.js` and the tag and render routes). If Ming wants `providerStatus` in the log, that is a small follow-up.
- **A5 (Gemini 400 too): yes, `internal`.** Effects: with `TUDO_SUGGEST_PROVIDER=gemini`, a Gemini 400 `other` no longer falls back to Claude. Photo fill (single target, no fallback) answers `500 internal` instead of `502 provider_unavailable`. Neither code is in `AI_BATCH_OFF`, so the photo import flow does not change.
- **A6 (OpenAI): unchanged**, pinned for 400 and 529 in `mapOpenAiError`. The test rows at `providerErrors.test.ts:139-140` stay.
- **A7:** `provider_rate_limited` is in `AI_BATCH_OFF` (`src/data/photoImport.ts:36-51`). If Claude ever serves photo fill, one 529 turns AI off for the rest of that import batch. Photo fill runs on Gemini today (D62(3)), so the impact is none for now. Not changed here.
- **A8:** a Claude/Gemini key check that gets 400 `other` now shows the admin `internal` instead of a provider error (`appKeys.js:224-230`). This is cosmetic and accepted.
- **A9 (402):** unchanged, so it stays `provider_unavailable` and falls back. Mapping 402 `billing_error` is a possible follow-up, not this ticket.
- **A10 (hotspot):** T-039 (same batch 2026-12-16-1, runs first) plans edits in `server/ai/paidCall.js` and `server/ai/suggestOutfits.js` and will likely change the `start` helper in `server/ai/suggestOutfits.test.ts` (the readiness env var gates Claude). Expect a rebase on `suggestOutfits.test.ts`. The new route cases must enable Claude the way T-039's tests do.

## Blocking questions
- **Q1: Should a Claude 400 stop the suggestion, even though Anthropic also sends 400 when the account's credit balance is too low?** Reaching the console spend limit that D62(8) requires may also return a 400. The mapper reads only the status, and the error type is the same (`invalid_request_error`) in every case, so it cannot tell a bad request from a billing problem.
  - **Option A (proposed default, as the ticket says):** a Claude 400 maps to `internal` and stops with no Gemini call. Credits are refunded and the user sees the normal rule-based suggestions with the note "AI không khả dụng, đang dùng gợi ý thường." The cost: while the Claude account is out of balance or over its limit, every AI suggestion fails instead of being served by Gemini. Ming sees `code: "internal", provider: "claude"` in the logs and can switch to Gemini with `TUDO_SUGGEST_PROVIDER=gemini`, or by unsetting `TUDO_CLAUDE_SUGGEST_READY` (D63), then a restart.
  - **Option B:** a Claude 400 keeps falling back to Gemini (unchanged), and only 529 changes. Billing problems stay invisible to the user, but every real bad-request bug costs a second paid call (D53). The plan would then drop the 400 rows and the Gemini change.
  - Gemini 400 (A5) follows the same answer.

## Split proposal
None. The change is about 15 lines of code and about 120 lines of tests.
