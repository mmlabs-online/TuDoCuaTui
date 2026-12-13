# Security review — F-712.3

## Attempt 1

**Verdict: PASS.** No 🔴, no 🟡; three 🟢 notes. Read-only review with Grep and Read; no shell, so checks and `git diff` were not run (results from `impl-log.md`). Current file contents named in the plan were reviewed.

### Checked and safe
1. **No user free text reaches the prompt (CWE-1426, OWASP LLM01).** `server/ai/outfitSuggest.js:111-121` rejects with 400 anything but an array of 1–3 (raw length, before dedupe) strings in `SUGGEST_COLORS` (`:51`, `COLOR_IDS` minus `hoatiet`); exact, case-sensitive `Array#includes`, so labels, wrong case, padding, `hoatiet`, `__proto__` are rejected (tests `outfitSuggest.test.ts:100-106`). `withColors` joins `hasExactKeys` (`:96-104`). `buildSuggestPrompt` re-filters `allowList(colors ?? [], SUGGEST_COLORS).sort().slice(0, 3)` (`:194-196`); only `preferred.join(", ")` of fixed ids is interpolated (`:211-213`), under the "data only" notice; tested that outside values never appear and the prompt is byte-identical without colours (`outfitSuggest.test.ts:261-269`). Model output still trusted only via `validateSuggestions` (`:309-342`).
2. **Cache key (CWE-863).** `suggestFingerprint(rows, colors)` hashes a sorted copy only when non-empty (`server/ai/suggestCache.js:34-38`); per-user `get`/`put` (`:66-93`); key keeps day, occasion, weather bucket (`suggestOutfits.js:91-96`); tests `suggestOutfits.test.ts:831-835`. No version bump needed (A9).
3. **Idempotency.** Hash includes canonical `colors` (`server/ai/suggestOutfits.js:144-151`; deduped/sorted at `outfitSuggest.js:140`); mismatch → 400 (`server/ai/paidCall.js:149-152`); tests `suggestOutfits.test.ts:430-435`.
4. **Spend ceiling and guard.** Worst case includes 3 longest ids (`spendPrices.test.ts:193`); 24,330 + 1,500 = 25,830 → 26,000 (≤ 32,000). Runtime guard (`suggestOutfits.js:121-126`) measures the real prompt before any reserve.
5. **Body size.** 8 KB unchanged (`suggestOutfits.js:71-74`); worst-case body test (`outfitSuggest.test.ts:117-128`); bad colours 400 before any reserve (`suggestOutfits.test.ts:400-417`).
6. **R1.** Only `createHttpAiOutfits` (`src/data/aiOutfits.ts:54-81`, `authedFetch`) calls the network; no `fetch` in `ColorPicker.tsx` / `OutfitsModal.tsx`; single AI effect (`OutfitsModal.tsx:206-249`); colours only feed `aiKey` (`:182`).
7. **XSS.** Reason rendered as React text (`OutfitsModal.tsx:444`); chips from `COPY.reasons` (`:457-463`); no-match note `COPY.colors.noMatch` (`:418`); labels from fixed `COLOR_FROM_DB` (`src/constants/outfitColors.ts:12-17`); swatch from constant `colorMap` (`ColorPicker.tsx:34-38`); no `dangerouslySetInnerHTML`.
8. **Secrets (R3).** None added.

### Findings
- 🟢 Duplicates fold into the same idempotency hash (`outfitSuggest.js:140`): same effective request, matches "deduped". No action.
- 🟢 Prompt re-filter (`outfitSuggest.js:194-196`) is defence in depth; keep.
- 🟢 Label lookup relies on parity (`src/constants/outfitColors.ts:15`); drift costs a label/swatch only; guarded by `parity.test.ts`.

### Follow-ups
- None security-related.
