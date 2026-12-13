
## Attempt 1

### Files touched
- `src/data/aiAdmin.ts`: `AdminCharacter`, `AdminCharacterResult`, `listCharacters`, `generateCharacter` (no body, no Content-Type, id guard); `conflict`, `photos_unavailable`, `character_store_failed` added to `ADMIN_ERROR_CODES` (not in the shared list). Required by AC1, AC2, R1.
- `src/data/aiAdmin.test.ts`: parser, request-shape, id guard, error-code tests.
- `src/constants/characters.ts`: `CHARACTER_REF_COST_MICRO_USD = 53_000`. Required by AC2.
- `src/constants/characters.test.ts`: equals `estimateMicroUsd(...)` imported from `server/ai/spendPrices.js` (one `@ts-expect-error`, the module has no declarations).
- `src/features/admin/CharactersSection.tsx` (new) and `.test.tsx` (new): the section, built on F-1200's `sectionState.tsx` helpers (`LoadError`, `loadError`, `messageOf`, `useSingleFlight`); rows reuse the `admin-key-*` classes, no CSS change.
- `src/features/admin/AdminModal.tsx` / `AdminModal.test.tsx`: section mounted between grant settings and keys, no role branch; fake client gains the two methods; one new case for owner and admin.
- `src/features/admin/copy.ts` / `copy.test.ts`: `characters` block, three error strings; cost line built with `formatUsd` ("$0.05").

### Differences from plan (F-1200 now merged)
- Used `sectionState.tsx` helpers and `isOwner` prop as merged; `eyebrowAdmin` already existed, `forbidden` text untouched.
- Cost text uses `formatUsd` output "$0.05" (dot decimal), as the existing formatter does.

### Tests added
All tests listed in the plan (aiAdmin, CharactersSection x7, AdminModal, characters constant, copy).

### Checks
- `pnpm typecheck`: exit 0. `pnpm format:check`: all files formatted. `pnpm build`: exit 0.
- `pnpm test` (with TEST_DATABASE_URL): first full run 3 failed / 3087 passed; 2 were my test mistakes (fixed, admin/constants/aiAdmin subset now 92 passed), 1 is the known flake BUG-018 (`server/ai/renderRoute.db.test.ts`, ai_busy), not touched.
- Not done: manual 390px / dark mode check (no browser); only existing classes used.

### Out-of-plan files
None.

### Follow-ups
None.

### Scope self-check
No server change, no upload control, no description editing, Vietnamese only in `copy.ts`.
