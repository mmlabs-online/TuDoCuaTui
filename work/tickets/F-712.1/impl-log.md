# Implementation log — F-712.1

## Attempt 1 — 2026-12-13

### Files touched
| File | Required because |
|---|---|
| server/ai/outfitSuggest.js | Wear fields/`today`/`daysSince` removed; style-first prompt; `SUGGEST_NEUTRAL_COLORS`, `SUGGEST_PATTERN_COLOR`, `passesStyleRules`; `validateSuggestions` takes `colorsById` and drops rule breakers (AC 1, 3, 4) |
| server/ai/suggestOutfits.js | No `today` to the prompt; `colors` map passed to the validator (AC 4) |
| server/ai/suggestCache.js | `SUGGEST_CACHE_VERSION` 2 (A3) |
| server/items.js | `loadSuggestCandidates` no longer selects `wear_count, last_worn` (A4) |
| server/README.md | Docs match behaviour |
| server/ai/outfitSuggest.test.ts | Fixtures, prompt tests, style tests, `passesStyleRules` table |
| server/ai/suggestOutfits.test.ts | Route tests: no wear data in the prompt; style-breaking outfit dropped / 502 |
| server/ai/spendPrices.test.ts | Typecheck after typedef change (wear fields and `today` removed) |
| server/ai/parity.test.ts | Neutral/pattern ids and `passesStyleRules` parity with the client |
| src/features/outfits/style.ts (new) | Client neutral list, `passesStyleRules`, `itemColorIds`, `fitsStyle` |
| src/features/outfits/style.test.ts (new) | R8 unit tests |
| src/features/outfits/suggest.ts | Reasons without neverWorn/stale; no tier; style-aware pairing and extras; seeded `candidatePool`; `aiPoolSeed` |
| src/features/outfits/suggest.test.ts | Wear tests replaced; seed, pool, pairing, aiPoolSeed tests |
| src/features/outfits/copy.ts, copy.test.ts | Remove two reasons; test |
| src/features/outfits/OutfitsModal.tsx | New `candidatePool` signature (`aiPoolSeed(now, seed - now)`, `seed` in deps) |
| src/features/outfits/OutfitsModal.test.tsx | Signature, "shows reasons", stale/neverWorn queries by text |

`server/ai/suggestCache.test.ts` untouched (pins no version/fingerprint value).

### Tests added / changed
- outfitSuggest.test.ts: no wear field or wear instruction; style-first rules; names no provider; passesStyleRules table; validateSuggestions style (2 hoatiet, 4 non-neutral, all breaking -> bad response); header/occasion tests updated.
- suggestOutfits.test.ts: prompt carries no wear data; style-breaking outfit dropped, all breaking -> 502.
- parity.test.ts: neutral/pattern ids equal and in COLOR_IDS; passesStyleRules agrees.
- style.test.ts: table, itemColorIds (diacritics, empty), fitsStyle.
- suggest.test.ts: wear data does not change result/pool; seeds reorder, input order irrelevant; cold non-Hạ first; occasion-tagged first for every seed; aiPoolSeed (UTC+7 boundary); style pairing (seeds 1..50), extras skipped, fallback; reasons without wear.
- copy.test.ts: reasons has no neverWorn / stale. OutfitsModal.test.tsx: shows reasons rewritten.

### Checks (actual output summary)
- typecheck: exit=0 (`tsc --noEmit && tsc -p tsconfig.server.json`)
- format:check: exit=0, "All matched files use the correct format."
- test: exit=0, `Tests 2609 passed | 421 skipped (3030)`
- build: exit=0, `built in 601ms`
- Manual 390px light/dark check of rule cards via `pnpm dev`: NOT run (no browser here; no layout change, chips only lost two variants). Left for review/Ming.

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- Prompt colour legend line duplicates tagging.js wording; could be shared later (F-712.2/3 touch this file anyway).
- Because `seed` is now in the `candidatePool` deps, "Đổi gợi ý" changes the AI pool key (intended by A2).
- Plan's no-wear regex `/wear|.../` would match "to wear today"; the test uses `wearCount|wear_count|last_worn|daysSince|never worn|unworn|long time`.

### Scope self-check
- Could the diff be smaller? No.
- Diff size: see `git diff --stat` of the commit.
