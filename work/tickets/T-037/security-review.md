# Security review — T-037 attempt 1

Agent: security-ai-generated-code-auditor (read-only). **Verdict: PASS.** No 🔴 and no 🟡 findings.

## 🟢 Notes (checked)
1. **No leaks.**
   - The mappers read only the HTTP status, or a reason taken from a fixed list (`server/ai/providerErrors.js:5-24`, `:41-79`).
   - Logs carry only code, provider, fallback and primaryCode (`server/ai/suggestOutfits.js:52-53`).
   - The client gets only `sendError(res, status, code)`.
2. **Exactly one refund on each failure that does not fall back.**
   - `abandon` runs once (`server/ai/paidCall.js:164-171`, `:219-231`).
   - The outer catch refunds only `if (!settled)` (`:260-266`).
   - Test: `suggestOutfits.test.ts:1082-1100`.
3. **A 400 no longer sends user data to a second provider.** `internal` is not a fallback code (`paidCall.js:28-30`). Test: `suggestOutfits.test.ts:1090`.
4. **No fallback loop.** A 529 falls back at most once (`paidCall.js:220`). Test: `suggestOutfits.test.ts:1102-1119`.
5. **Client messages stay generic.**
   - `internal` → 500 with the default "AI không khả dụng" note.
   - `provider_rate_limited` → 429 with its existing message.
6. **Spend.** `internal` keeps its estimated cost (cautious, as D53 asks). A 529 releases its estimate.
7. **OpenAI is unchanged.** `providerErrors.js:99-106`.
8. **Key check (A8).** A 400 now shows as `internal`. It still fails closed.
9. **Availability.** A 400 from a low Anthropic balance no longer falls back to Gemini. Ming accepted this (Q1 = A). The workaround is `TUDO_SUGGEST_PROVIDER=gemini` or unsetting D63.

## Follow-ups (out of scope)
- Add a `requestId` to `internal` errors on the non-exception path (`suggestOutfits.js:60-62`, `tagPhoto.js`).
- Log a `providerStatus` field (A4).
- Decide the mapping for 402 and 413 (A3, A9).
