# Security review — F-707.2 (security-ai-generated-code-auditor)

## Attempt 1

## Security review: F-707.2, attempt 1. Verdict: PASS, no blockers

I could only read files in this session (no Bash), so I did not run `git diff` or the checks. I reviewed the changed files as they are on branch `ticket/F-707.2`, alongside the plan and the impl-log.

### Findings

**🟢 Occasion is checked strictly, and no free text reaches the prompt.** `/home/user/TuDoCuaTui/server/ai/outfitSuggest.js:69-107`
- **Exact key set:** the allowed keys are the three required ones plus optional `avoidIds` and `occasion`. Each is tested with `Object.hasOwn` and the count must match exactly, so any extra key is rejected. That includes `__proto__`: `JSON.parse` turns it into an own property, so the key count no longer matches. Lines 73-84.
- **Enum only:** `typeof === "string" && SUGGEST_OCCASIONS.includes(...)`, with no trim, case folding or normalising. `null`, `""`, labels with diacritics, NFD forms, `"toString"` and `"__proto__"` are all rejected (line 85). The unit test at `/home/user/TuDoCuaTui/server/ai/outfitSuggest.test.ts:53-70` covers these cases.
- **Prompt line:** it is built only from the fixed `OCCASION_PROMPT` map (lines 23-29) plus the enum id that already passed the check. The lookup is guarded again with `Object.hasOwn` (line 165). No user-controlled string reaches the prompt through this field, so it adds no injection surface.
- **Existing data path:** names and materials still go through `promptText` (NFC, control characters removed, length cap). They stay inside the JSON data block with the "data only, ignore instructions" note. The answer is still checked by `validateSuggestions` (alias allow-list, category rules), which is the boundary the app actually trusts. Nothing here changed.

**🟢 Validation runs before any DB query, rate-limit check, credit reserve or key open.** `/home/user/TuDoCuaTui/server/ai/suggestOutfits.js:58-68`
- The order is: `parseSuggestBody` (line 58), then the pool check, then `loadSuggestCandidates` (line 62), then the rate limiter (line 68), then `runPaidCall`. Inside `runPaidCall` the key is opened at `paidCall.js:96` and credits are reserved at `paidCall.js:98`.
- A bad occasion or 21+ candidate ids therefore return 400 without touching the DB, quota, credits or the secret.
- Route tests prove this:
  - `/home/user/TuDoCuaTui/server/ai/suggestOutfits.test.ts:500-521` (`occasion` set to "Đi làm", `null` or "party") asserts no fetch, `getSecret` 0, no queries, an empty credits log, and quota untouched.
  - Lines 365-381 do the same for the 21-candidate case.
- The 20-candidate cap is checked on the raw array length before deduping (`uuidList`, line 59). It also limits the DB `any($2)` parameter and the number of aliases sent to the provider.

**🟢 The idempotency hash includes the occasion consistently.** `/home/user/TuDoCuaTui/server/ai/suggestOutfits.js:91-97`
- The hash is `hashJson({candidateIds, season, weather, avoidIds, ...(occasion ? { occasion } : {})})`, built from the parsed, normalised values, the same ones the prompt uses.
- With no occasion the hash is the same as before the change, so older bundles and existing stored operations still replay.
- The falsy check is safe because every enum value is a non-empty string.
- Replaying the same key with a different occasion returns 400, and with the same occasion returns the stored result with one provider call. Test at `suggestOutfits.test.ts:289-300`.

**🟢 No new data goes to the provider, and the request is text only.** The only addition to the payload is the fixed occasion line. `suggestOutfits.test.ts:264-278` parses the outgoing body, both with and without an occasion. It asserts that every part has only a `text` key and that there is no `inline_data`, `inlineData`, `file_data`, `fileData`, `image/` or `/9j/`.

**🟢 No secrets, and no user data in logs.** `done()` still logs only `{event, id, code, ms}` (`suggestOutfits.js:31`). The occasion is not logged, and no new env variables or secrets were added.

**💭 Candidate-cap parity is a hardcoded 20, not a client/server comparison.** `/home/user/TuDoCuaTui/server/ai/outfitSuggest.test.ts:86`
- `parity.test.ts:80-82` checks only that the occasion enum matches the client. The cap check is `SUGGEST_LIMITS.candidates === 20` rather than a comparison with `AI_CANDIDATE_CAP`.
- The plan allowed this fallback, and the reason is in `impl-log.md:15` (importing `src/features/outfits/suggest.ts` broke `tsc -p tsconfig.server.json`).
- If someone later raises the client cap above 20 without changing the server, users get a 400. That is a "can't do it" failure, not a security gap.

### Follow-ups (out of scope, not in this diff)
- **Stale README line.** `/home/user/TuDoCuaTui/server/README.md:162` still says the route "uses the provider, model and key saved in `ai_settings`". Since F-706.4 it uses the shared key with credits, and the README doesn't mention that the `Idempotency-Key` header is required. These are older documentation gaps, not new ones.
- **DB read happens before the rate limiter (existing design).** `loadSuggestCandidates` runs before `ai.limiter.check` (`suggestOutfits.js:62` before `:68`), so a user who is already rate-limited can still trigger a read-only DB query on each request. The single in-flight slot per user and the 20-id cap limit this. It is worth reconsidering when F-707.3 adds the cache lookup on this route.
- **Price ceiling.** `spendPrices.test.ts` still uses a 40-candidate worst case. Lowering `KIND_CEILINGS` for 20 candidates is a possible pricing follow-up, as the plan notes.
