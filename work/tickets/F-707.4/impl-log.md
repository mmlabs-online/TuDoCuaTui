
## Attempt 1

### Files touched
- `src/data/aiOutfits.ts`: `occasion?: OccasionId` in `AiSuggestInput`; body spreads it only when set (AC 3).
- `src/data/aiOutfits.test.ts`: "sends occasion only when set".
- `src/features/outfits/copy.ts`: `occasion.label/any`, `ai.run`, `ai.stale` (R6).
- `src/features/outfits/OutfitsModal.tsx`: occasion radio picker (native radios in a fieldset); occasion passed to `suggestOutfits` and `candidatePool`; auto-call effect replaced by an explicit request flow (toggle-on, shuffle, stale "Nhờ AI gợi ý"); `seed` dropped from the AI key and `occasion` added; abort ref; stale note and button.
- `src/features/outfits/OutfitsModal.test.tsx`: 15 new F-707.4 tests (picker, call counting, occasion sent, stale flow, shuffle, weather wait, too few candidates). Existing F-704.5 tests unchanged and pass.
- `src/index.css`: `.outfit-occasion`, `.outfit-occasion-chip` (44px, checked and focus-visible states, theme variables).

### Checks
- `pnpm format:check`: All matched files use the correct format.
- `pnpm typecheck`: clean.
- `pnpm test` (with TEST_DATABASE_URL): Test Files 179 passed, Tests 2549 passed.
- `pnpm build`: built OK.

### Out-of-plan files
None.

### Follow-ups
- AC 4 one-off Playwright check at 390x844 (light/dark) was NOT run in this attempt; it still needs doing (D42), outside the repo.
- Modal and test hold string literals only in copy.ts; the test file has Vietnamese literals in test data/names (tests only).

### Scope self-check
Only plan files touched; no server changes; no commit made.
