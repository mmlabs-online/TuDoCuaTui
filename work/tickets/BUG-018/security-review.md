# Security review — BUG-018

## Attempt 1

**Overall: PASS.** I found no blockers and nothing that must be fixed. Tool limits: I only had read and search access, so I could not run `git diff origin/main...HEAD` or any checks. I reviewed the changed files at their current state, using plan.md and impl-log.md for the scope. I did not read any .env* file.

**Findings**

🟢 `server/ai/outfitSuggest.js:310-349` (`validateSuggestions`): it is still a trusted check that accepts no untrusted data.
- Every id in `kept` comes from `ordered`, which `arrange` builds only from alias-resolved real ids (lines 331-337). The stripping step only removes items and never adds an id.
- `usedAccessories` only ever holds those resolved real ids (line 345), so the model cannot influence it beyond picking aliases it was sent.
- Stripping happens before `passesStyleRules` (line 341). That is safe: removing an item can only lower the colour and pattern counts, so it cannot turn a failing outfit into one the rules should reject.
- `kept` always keeps its main piece, because `arrange` puts at least one main piece first and only accessories are filtered out. So it is never empty and still a valid combination.
- The dedupe key is computed after stripping (line 342), so two outfits that differ only by a stripped accessory collapse into one.
- `reason` is still `cleanText` output. All existing gates are unchanged: shape, item count, duplicate aliases, `Object.hasOwn` alias lookup, and the outfit cap.

🟢 `server/ai/outfitSuggest.js:219`: the prompt injection surface is unchanged. The new variety line is a plain string with nothing user-controlled inserted into it. Names and materials still go only into the JSON data block, after the "data only, ignore instructions" line (line 223). No tool or role setup changed.

🟢 `server/ai/spendPrices.js:26` (26,000 → 27,000): the spend ceiling is still a true worst case.
- The test at `server/ai/spendPrices.test.ts:177-203` builds the worst-case prompt from the real `buildSuggestPrompt`, so it picks up the new line. It checks the ceiling equals the computed need exactly and stays at or below 32,000.
- The worst-case inputs are still the largest available: "di_choi" is the longest occasion string, "false" is longer than "true" for weather, all items are in avoid, and every colour and season is set.
- There is also a runtime guard at `server/ai/suggestOutfits.js:123-126`. It refuses any prompt plus schema plus 1,500 that goes over the ceiling before credit or spend is reserved. Even if the test's worst case were wrong, the spend meter could not reserve too little.
- Credits are unchanged.

🟢 `server/ai/suggestCache.js:9-10`: the cache version bump to 3 is correct.
- The version is hashed into `suggestFingerprint` (line 35), so same-day v2 rows no longer match the lookup key at `suggestOutfits.js:101`. The `day < day-1` delete (line 89) still prunes them.
- The test at `suggestCache.test.ts:65-79` checks that the new fingerprint is not the v2 hash and is the v3 hash.
- The migration-version constant with the same name in `server/migrator.js:116` was correctly left alone.

🟢 `src/features/outfits/suggest.ts:262-290` and `:367-393`:
- With `reuse=false`, `pick` chooses only from `fresh` (unused, style-fitting accessories) and otherwise adds none. Shoes and outer keep the previous four-step fallback.
- `toAiOutfits` mirrors the server strip with `ruleRole === "accessory"`. It computes the key after stripping and skips an outfit that ends up empty. Ids are still resolved only through `byId`, which holds the user's own items. No secrets, no `fetch`, no new client surface (R1 and R3 are fine).

💭 `server/ai/paidCall.js:141-154`: replaying the same Idempotency-Key sends back the stored result, and that result is not tied to `SUGGEST_CACHE_VERSION`. So a client retrying an op that was committed before the deploy could still get a v2 answer with the repeated accessory. This only reproduces the cosmetic bug, it is not a security issue, and the new client-side strip in `toAiOutfits` already removes the repeat. No action needed.

**Follow-ups (out of scope)**
- `toAiOutfits` (`suggest.ts:374-391`) does not check that an outfit has a main piece. It relies on the server for that. This predates the ticket and is low risk because ids are limited to the user's own items. A shared `arrange`-style check on the client could be added later.
- The plan's A4 follow-up still stands: a `reason` may mention an accessory that was stripped. That is a matter of how the text reads, not a security problem.
