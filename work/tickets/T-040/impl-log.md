# Implementation log — T-040

## Attempt 1
### Files touched
- `server/ai/openai.js`: MAX_GARMENTS 5, accessory category + label, A4 base prompt, RENDER_STYLE_VERSION 3 (AC 2, 4, 5).
- `server/ai/renderPlan.js`: doc comment only (AC 1-3).
- `server/ai/renders.js`: `RENDER_MAX_PHOTOS = 5` used in `checkRenderMeta` (AC 2).
- `server/ai/spendPrices.js`: outfit_render image 12_000, text 1_500 (AC 6).
- `db/migrations/20261214140000_tryon_renders_five_photos.sql` (new) and `db/migrations/README.md`: photo_ids check 1..5 (AC 2).
- Tests: `server/ai/openai.test.ts`, `renderPlan.test.ts`, `renders.test.ts`, `spendPrices.test.ts`, `renders.db.test.ts`, `renderRoute.db.test.ts`, `renderLookup.db.test.ts`, `server/migrator.db.test.ts`.
- Docs: `server/README.md`, `docs/feature-list.md` (OQ-20 pointer to D64).

### Tests added/changed
As listed in plan.md Tests table. Longest render prompt (5 garments): 1042 bytes (ceiling 1,500 tokens).

### Checks
- `pnpm format:check`: all matched files use the correct format.
- `pnpm typecheck`: exit 0.
- `pnpm test` with TEST_DATABASE_URL (throwaway Postgres 16 under /var/tmp, removed afterwards): Test Files 235 passed (235), Tests 3525 passed (3525). TryOnPanel slow-note flake did not occur.
- `pnpm build`: exit 0.

### Out-of-plan files
None. Within `server/migrator.db.test.ts`, beyond the planned `beforeCredit` unlink, two more edits were needed: the applied-migration count 26 -> 27, and copying `RENDER_FIVE` back in the "later file leaves credit_ops unforced" test.

### Follow-ups
- Neutral stale wording (copy.ts:138); rename "Vòng cổ"/"Túi" fixtures (TryOnPanel.test.tsx, copy.test.ts).
- Sync board row for BUG-019.

### Scope self-check
Only plan files touched; no commit made; no live provider call; no .env read.
