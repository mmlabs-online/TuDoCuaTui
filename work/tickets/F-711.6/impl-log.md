
## Attempt 1 (slice F-711.6.1, data layer)

### Files touched
- `src/data/aiRender.ts` (new): `createHttpAiRender` (characters, lookup, render with required opKey, image Blob) and the parsers. Required by AC 1-5.
- `src/data/aiRender.test.ts` (new): client tests. AC 1-5.
- `src/data/aiRender.boundary.test.ts` (new): R1 and route-name guard. AC 7.
- `src/data/aiCredits.ts`: `RenderProvider`, `costs.outfit_render`, `render` flags, required in `parseCreditView`. AC 6.
- `src/data/aiCredits.test.ts`: fixtures plus new parse and reject cases. AC 6.
- Fixture-only edits (new CreditView fields): `src/App.test.tsx`, `src/features/items/aiFill.test.ts`, `src/features/items/Editor.test.tsx`, `src/features/settings/AiCreditsPanel.test.tsx`, `src/features/import-export/ImportModal.test.tsx`, `src/features/import-export/ImportPhotosTab.test.tsx`, `src/features/outfits/OutfitsModal.test.tsx`. Required by typecheck and by the real parser in App.test.

### Tests added
aiRender.test.ts (lookup, render, error mapping, characters, image), aiRender.boundary.test.ts (3 guards), aiCredits.test.ts (2 new cases).

### Checks
- `pnpm typecheck`: exit 0
- `pnpm format:check`: exit 0 ("All matched files use the correct format")
- `pnpm test` with TEST_DATABASE_URL on a throwaway PG16 cluster (scram-sha-256 TCP): Test Files 197 passed (197), Tests 2860 passed (2860), 0 skipped. Without the DB: 397 DB tests skipped. Cluster stopped and dropped.
- `pnpm build`: exit 0
- `server/ai/cutover.test.ts` passes unchanged (no `server/**` edits).

### Out-of-plan files
None.

### Follow-ups
- Comment at `server/ai/cutover.test.ts:75` is now imprecise (A8); reword in the next server ticket.

### Scope self-check
Slice 1 only; no UI, no WardrobeRepo change, no server change; not committed.
