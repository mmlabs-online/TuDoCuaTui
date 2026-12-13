# Implementation log — F-712.3

## Attempt 1 — 2026-12-13

### Files touched
| File | Required because |
|---|---|
| `server/ai/outfitSuggest.js` | `SUGGEST_LIMITS.colors`, `SUGGEST_COLORS`, `colors` in `parseSuggestBody`, soft colour line in `buildSuggestPrompt` (AC2, AC3) |
| `server/ai/suggestOutfits.js` | colours into fingerprint, prompt and idempotency hash (AC3, AC4) |
| `server/ai/suggestCache.js` | `suggestFingerprint(rows, colors = [])`, version stays 2 (AC4, A9) |
| `server/ai/spendPrices.js` | NOT changed: worst case with 3 longest colours is 24,330 bytes; +1,500 = 25,830, rounds to 26,000 = current ceiling (A10) |
| `server/README.md` | contract doc for `colors?` |
| `server/ai/outfitSuggest.test.ts`, `suggestOutfits.test.ts`, `suggestCache.test.ts`, `spendPrices.test.ts`, `parity.test.ts` | tests listed in the plan |
| `src/constants/outfitColors.ts` (+ `.test.ts`) | new: `MAX_OUTFIT_COLORS`, `OUTFIT_COLOR_IDS`, `outfitColorChoices`, `normalizeOutfitColors` (R6) |
| `src/features/outfits/suggest.ts` (+ `.test.ts`) | `presentColorIds`, `"color"` reason, `colorMiss`, colour comparators in `rank`, `chosen`, `candidatePool` |
| `src/data/aiOutfits.ts` (+ `.test.ts`) | `colors` in the request body when non-empty |
| `src/features/outfits/ColorPicker.tsx` | new picker component |
| `src/features/outfits/OutfitsModal.tsx` | colour state, effective selection, wiring into rule logic, pool, aiKey, suggest input, picker, no-match note |
| `src/features/outfits/OutfitsModal.test.tsx` | picker and wiring tests |
| `src/features/outfits/copy.ts` (+ `.test.ts`) | `colors` copy, `reasons.color`, `ai.stale` mentions colour |
| `src/index.css` | `.outfit-color-chip`, `.outfit-color-swatch`, `.outfit-color-hint` (theme variables only) |

### Tests added / changed
- outfitSuggest.test.ts: parseSuggestBody colours accept / reject / SUGGEST_COLORS / worst-case body; prompt byte-identical without colours, colour line, ignores outside values; existing `toEqual` gained `colors: []`.
- suggestOutfits.test.ts: invalid colours 400 before reserve; colours in sent prompt; idempotency replay; cache miss/hit by colours.
- suggestCache.test.ts: fingerprint with colours. spendPrices.test.ts: worst case passes 3 longest colours. parity.test.ts: ids and limit equal the client.
- outfitColors.test.ts (3 groups); suggest.test.ts (6 tests, "dominant colours (F-712.3)"); aiOutfits.test.ts (1); copy.test.ts (reasons keys, colour copy); OutfitsModal.test.tsx (7 tests).

### Checks (actual output summary)
- typecheck: `tsc --noEmit && tsc -p tsconfig.server.json` clean.
- format:check: clean (after `pnpm format`).
- test: Test Files 189 passed | 25 skipped (214); Tests 2748 passed | 445 skipped (3193).
- build: built in 422ms.
- DB tests: throwaway Postgres 16 cluster under /var/tmp, `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres`, all `*.db.test.ts`: Test Files 26 passed (26); Tests 461 passed (461). Cluster stopped and directory deleted.
- Browser screenshot at 390px light/dark: not done (optional); left to Ming's visual check.

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- Browser check of the picker at 390px in light and dark mode still pending (Ming verification).

### Scope self-check
- Could the diff be smaller? No; every file is in the plan list.
