# Consult — software-architect — T-037

## Findings
- `server/ai/providerErrors.js:5-18` `mapClaudeError` maps 400, 413, 529 and any unknown status to `provider_unavailable`. The test locks this in at `providerErrors.test.ts:22-23`.
- `paidCall.js:28-30` FALLBACK_CODES = unavailable / rate_limited / bad_response. `paidCall.js:220-231`: any code outside that set goes to `abandon(code)`, which refunds credits, and then `s.fail(AI_ERROR_STATUS[code])`. So any non-fallback code already gives "no Gemini call + refund". No change to paidCall is needed.
- Spend: `spendPrices.js:146-152` releases the estimate only for the NO_CHARGE outcomes (invalid_key, key_forbidden, model_unavailable, provider_rate_limited, not_sent). Every other code stays charged.
- Other code that depends on `mapClaudeError`:
  - `mapOpenAiError` (`providerErrors.js:94`) delegates to it, so changing 400 there also changes OpenAI render errors. The test at `providerErrors.test.ts:139-140` covers 400 `moderation_blocked`.
  - `checkClaudeKey` (`claude.js:24`) uses it too.
- Gemini has the same gap. `mapGeminiError` maps 400 + "other" (INVALID_ARGUMENT) to `provider_unavailable` (`providerErrors.js:61`). When Gemini is primary, that 400 falls back to Claude. Gemini has no 529; its overload is 503, which already maps to unavailable.
- Client: the outfits note (`src/features/outfits/copy.ts:55-66`) shows the generic "AI không khả dụng, đang dùng gợi ý thường." for `bad_request` and `internal`. After a fallback the user sees the last provider's code (`paidCall.js:227`), so the primary's 529 code rarely reaches the UI.

## Recommendations
1. **Claude 400 maps to `internal` (500).** A 400 means our server built a bad request, which is a server bug.
   - `internal` is in `AI_ERROR_STATUS` and not in FALLBACK_CODES, so the call refunds and does not fall back (AC1).
   - It gets a requestId (`suggestOutfits.js:174`) and the existing copy "Lỗi máy chủ (mã …)".
   - Reject `bad_request`: it answers HTTP 400, which blames the client. Its settings copy "Dữ liệu không hợp lệ" (`settings/copy.ts:53`) misleads the user, and it gets mixed up with real validation errors.
   - The estimate stays in the meter (conservative, D53).
   - For "logs the code": `internal` alone is ambiguous with crashes (`paidCall.js:262`), so the log should also record that a provider sent 400, e.g. provider + status. The plan must check what `s.fail` logs today.
2. **529 maps to `provider_rate_limited`.** It is still in FALLBACK_CODES, so it falls back once (AC2).
   - The spend estimate is released, which matches the fact that Anthropic does not bill overloaded requests.
   - It returns 429 and the "thử lại sau ít phút" copy, which fit a transient overload.
   - Add 529 explicitly. The default stays `provider_unavailable` for unknown 5xx (AC3).
3. **Gemini:** map 400 + "other" to `internal` too. Keep the key-reason branches as they are.
4. **OpenAI: no change.** Pin `mapOpenAiError` to its current 400 behaviour with an explicit branch, or the change leaks into renders (R7). Keep the test rows at `:139-140`.
5. **Tests:**
   - Update the `mapClaudeError` table (400 → internal, 529 → provider_rate_limited, 413/408/418/0 still unavailable) and the `mapGeminiError` table.
   - Add `runPaidCall` cases: a primary 400 means the second provider is never called, credits are refunded and the spend is charged; a primary 529 means exactly one Gemini call.
   - Check `claude.test.ts:66-68` and `:294`.

## Risks
- **Anthropic returns 400 when the account's credit balance is too low** (an `invalid_request_error`). Under rec 1 a billing problem on the Claude account stops suggestions with "Lỗi máy chủ" when Gemini could have served them. The safe mapper reads only the status, so it cannot tell this case apart. This needs Ming's call, or the mapper must read an allowlisted `error.type`, the way Gemini reads its reason.
- `provider_rate_limited` is in `AI_BATCH_OFF` (`src/data/photoImport.ts:38`). If Claude is ever used for photo fill, one 529 turns off AI for the rest of the import batch. Today photo fill runs on Gemini (D62(3)), so the impact is low.
- A 400 from `checkClaudeKey` would show the admin "Lỗi máy chủ" instead of a provider error. This is cosmetic.

## Open questions
- Should Claude 400 stop the suggestion (as the ticket says) even though one cause is a low account balance? Or should a status-only 400 keep falling back, with only a body-typed `invalid_request_error` stopping it?
- Should 413 (`request_too_large`) be treated as app-side like 400?
- Is the requestId enough for "logs the code", or should the provider and status be logged too?
