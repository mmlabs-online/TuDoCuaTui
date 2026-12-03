
# Attempt 1

## Files touched
- `server/ai/outfitSuggest.js`: cap 40 -> 20; `SUGGEST_OCCASIONS`, `OCCASION_PROMPT`; `parseSuggestBody` takes optional `occasion` (enum, exact string; `occasion: string | null` in the value); `buildSuggestPrompt` adds one `Occasion:` line only when set. Required because: AC 1, 2, 4.
- `server/ai/suggestOutfits.js`: passes `occasion` to the prompt; idempotency hash includes it only when set; header comment. Required because: AC 1, 2 at the route.
- `server/ai/outfitSuggest.test.ts`, `server/ai/suggestOutfits.test.ts`: tests from the plan (unit + route). Required because: R8, AC 1-4.
- `server/ai/parity.test.ts`: `SUGGEST_OCCASIONS` equals `OCCASION_IDS`. Required because: drift guard.
- `server/README.md`: contract text (1 to 20 ids, `occasion?`). Required because: docs.

## Tests added
All listed in the plan (parse occasion accept/reject, 20/21 cap incl. dedupe edge, unknown key, prompt with/without occasion, enum shape, route: text-only payload with/without occasion, occasion accepted + 1 credit, replay with other occasion -> 400, guard rows, 21 -> 400 without query/reserve/fetch and 20 -> 200 with i20 and no i21).

## Deviation
- Cap parity (`AI_CANDIDATE_CAP`) is not asserted in `parity.test.ts`: importing `src/features/outfits/suggest.ts` there made `tsc -p tsconfig.server.json` follow `src/data/aiOutfits.ts` and fail (TS2835 / TS18046). As the plan allows, `outfitSuggest.test.ts` asserts `SUGGEST_LIMITS.candidates === 20` instead.

## Check results
- `pnpm format:check`: All matched files use the correct format.
- `pnpm typecheck`: exit 0.
- `pnpm test`: Test Files 160 passed | 15 skipped (175); Tests 2188 passed | 297 skipped (2485).
- `TEST_DATABASE_URL=postgres://postgres:pw@localhost:55432/postgres pnpm test`: Test Files 175 passed (175); Tests 2485 passed (2485).
- `pnpm build`: built OK.
(One earlier run failed my own new 20-candidate test because of an all-top wardrobe fixture; fixed in the test.)

## Out-of-plan files
None.

## Follow-ups
- Lower `KIND_CEILINGS` input for 20 candidates (not done, D53 unchanged).

## Scope self-check
Only plan files changed; no client change; `work/backlog.md` untouched.
