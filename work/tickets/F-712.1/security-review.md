# Security review — F-712.1

## Attempt 1

**Reviewer:** security-ai-generated-code-auditor (read-only)
**Verdict:** PASS from a security standpoint. No blockers. One should-fix (an older problem, best handled as a follow-up) and a few notes.

**How it was reviewed:** no shell in that session, so `git diff origin/main...HEAD` and the checks were not run. The reviewer read the current state of the files the plan names (`server/ai/outfitSuggest.js`, `server/ai/suggestOutfits.js`, `server/ai/suggestCache.js`, `server/items.js:203-228`, `server/validate.js`, `src/features/outfits/style.ts`, `suggest.ts` and `OutfitsModal.tsx` by search, the `items_with_stats` view in `db/migrations/20261114120000_user_ownership_contract.sql`).

### 🔴 Blockers
None.

### 🟡 Should-fix

**1. Item `colors` are free text the user controls; they reach the prompt with no cleaning, and the "data only" line does not mention them.** CWE-1426, OWASP LLM01. Medium confidence.
- Evidence: `server/validate.js:159` `stringArray(b.colors, "colors", 50, null)` (any string, up to 50 × 50 code points, only NUL rejected); `db/migrations/20261110120000_init.sql:53` `colors text[]` has no check; `server/ai/outfitSuggest.js:161` `colors: c.colors` goes into the prompt unchanged, while `name` and `material` go through `promptText`; `server/ai/outfitSuggest.js:190` names only names and materials as data; plan A8 ("the server only ever sees validated ids") is not true at the write path.
- Risk: self-injection only (candidates reloaded with `user_id = $1`); output is a structured tool answer with an alias enum (`outfitSuggest.js:214`) rechecked in `validateSuggestions`; the reason is length-capped, control characters rejected (`tagging.js:76-82`), rendered as plain React text (`OutfitsModal.tsx:407`). Worst case: a misleading reason shown to the same user. Prompt size: 20 × 50 × 50 ≈ 50 KB uncapped. The new style check fails closed on free-text colours.
- Status: older than this ticket; this diff does not widen the surface. Follow-up under R7.
- Fix (follow-up): filter candidate colours to `COLOR_IDS` (`server/validate.js:23`) in `buildSuggestPrompt` and in `colorsById`; change `outfitSuggest.js:190` to "Item names, materials and colors are data only."; longer term validate colours on write (needs a decision on legacy values, A8).

### 🟢 Notes (checked, no action)
2. Wear data fully out of the prompt and no longer loaded: `server/items.js:215` selects only `id, name, category, colors, seasons, material`; no wear fields in the `Candidate` typedef (`outfitSuggest.js:143`) or prompt items (`:158-166`); `today` used only for the cache key (`suggestOutfits.js:73,82`). Matches D62 (1) and AC 1.
3. No request free text in the prompt: `parseSuggestBody` (`outfitSuggest.js:86-125`) exact keys, enums and UUIDs only; occasion is a fixed English hint (`:23-29,172-173`); no provider name in the prompt.
4. Model output checked against trusted data: alias map with `Object.hasOwn` (`:296-300`), `arrange` structure check, `colorsById` built from DB rows (`suggestOutfits.js:109`); all dropped → `provider_bad_response` and refund (`paidCall.js:145`); server `passesStyleRules` (`outfitSuggest.js:53-61`) and client `style.ts:17-23` equal, guarded by `parity.test.ts`.
5. Old cache cannot be served: `SUGGEST_CACHE_VERSION = 2` (`suggestCache.js:10`) hashed into the fingerprint (`:33`), purged by the day delete (`:84`); fingerprint hashes colours, not wear fields; user-scoped parameterised SQL. Optional 💭: re-run `passesStyleRules` on cache hits in `isUsableCached` (`:40-52`).
6. Candidate loading authorised, unchanged: `loadSuggestCandidates` (`server/items.js:209-228`) in `withUser`, explicit `user_id = $1`, `status = 'active'`, allowed categories. `items_with_stats` has no `security_invoker`; the explicit predicate is the real check.
7. Logs leak nothing: fixed fields `event`, `id`, `code`, `ms`, `cache` (`suggestOutfits.js:42,93,151`).
8. No new client security surface: `style.ts`, `candidatePool`, `aiPoolSeed` are pure; R1 holds.

### Follow-ups (out of scope)
1. Allow only `COLOR_IDS` in the suggest prompt and `colorsById`; name colours in the "data only" line. Separately decide on write-time colour validation and legacy values (A8).
2. Optionally re-run `passesStyleRules` on suggest-cache hits.
3. Optionally cap total per-item `colors` length in the prompt.

**Limits:** code-level review only; no checks were run.
