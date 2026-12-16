# Review — T-040

## Attempt 1
Verdict: PASS

Date: 2026-12-14. Branch `claude/amazing-einstein-mnnup0`, diff `origin/main...HEAD` (commit 4046186).

### Checks (run by reviewer)
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm typecheck`: exit 0.
- `pnpm test` with `TEST_DATABASE_URL` (throwaway Postgres 16 under /var/tmp, password auth, localhost:5432; stopped and removed afterwards): Test Files 1 failed | 234 passed (235), Tests 1 failed | 3524 passed (3525). The single failure is the known out-of-scope flake `TryOnPanel.test.tsx` › "generating longer than TRYON_SLOW_MS shows the slow note" (the branch has no `src/` diff). Re-run of that file alone: 38 passed (38).
- Re-run of the T-040 files with the DB (`migrator.db`, `renders.db`, `renderRoute.db`, `renderLookup.db`, `renderPlan`, `openai`, `spendPrices`, `renders`): Test Files 8 passed (8), Tests 185 passed (185), none skipped.
- `pnpm build`: exit 0.
- Matches impl-log (impl-log run had no flake; mine had the known one, outside scope).

### Acceptance criteria
- [x] [top, bottom, shoes, accessory] sends 4 garments + reference, `notShown` empty: evidence: `renderPlan.test.ts` › "T-040: top+bottom+shoes+accessory -> 4 garments, accessory last, notShown []"; `renderRoute.db.test.ts` › "T-040: top+bottom+shoes+accessory -> 5 image[] (reference + 4) …" (passed with the DB).
- [x] [top, bottom, outer, shoes, accessory] sends 5 garments, none dropped: evidence: `renderPlan.test.ts` › "T-040: top+bottom+outer+shoes+accessory -> 5 garments …"; `renderRoute.db.test.ts` › "T-040: 5-garment outfit -> 6 image[], notShown [], row ready with 5 photo_ids, 13 credits"; `renders.db.test.ts` (6 ids rejected 23514, 5 accepted); `renders.test.ts` (checkRenderMeta 1..5 accepted, 6 rejected; `RENDER_MAX_PHOTOS === MAX_GARMENTS`).
- [x] Accessory with no primary photo still listed in `notShown`: evidence: `renderPlan.test.ts` › "T-040: accessory without a primary photo, or without a drive id -> notShown …"; `renderRoute.db.test.ts` › "accessory without photo -> notShown = [accessory]"; `renderLookup.db.test.ts` › "accessory without a photo is listed in notShown".
- [x] Prompt names the accessory by category, draws only that piece, no item name: evidence: `openai.test.ts` › "T-040: the accessory image is labelled by category" (exact line, A5 wording); exhaustive walk over 8 categories × 1..5 (37,448 prompts) from module constants; accessory garment with `name: "Túi tote sọc xám"` gives exactly `buildRenderPrompt(["accessory"])` with no `Túi|tote|sọc`. Base prompt reworded per A4 (`server/ai/openai.js:83-88`).
- [x] `RENDER_STYLE_VERSION` bumped, old renders stale, cache key changes: evidence: `server/ai/openai.js:43` (3); `renderPlan.test.ts` › "T-040 style version: RENDER_STYLE_VERSION is 3 …"; `renderLookup.db.test.ts` › "T-040: a ready render drawn under the previous style version -> lookup stale true, cost 0".
- [x] Spend ceiling covers 5 garments, reservation test passes: evidence: `server/ai/spendPrices.js:31-33` (12,000 image / 1,500 text); `spendPrices.test.ts` › "… = 151_500 micro-USD" and "KIND_CEILINGS.outfit_render covers 1 + MAX_GARMENTS images …"; `openai.test.ts` › longest prompt fits the text ceiling (1,042 bytes per impl-log); the render route DB tests (which reserve spend) pass.
- [x] All checks pass, including DB tests: see Checks (only the known flake, out of scope, passes on re-run).

Migration `db/migrations/20261214140000_tryon_renders_five_photos.sql`:
- New file; the applied `20261212120000_tryon_renders.sql` is not in the diff (`git diff --name-status` shows only `A` for the new file and `M` for README.md).
- Correct: the original check is an inline column check on `photo_ids` (`20261212120000_tryon_renders.sql:18`), so its default name is `tryon_renders_photo_ids_check`; the drop does not use `if exists`, so a wrong name would fail loudly. The `renders.db.test.ts` insert of 5 ids succeeding proves the old check is gone and the new one is in place; 6 ids still fail with 23514.
- Additive: widens 1..4 to 1..5 and keeps the null-element clause verbatim; every existing row passes; an older image (max 4) still writes.
- Forced RLS: no `alter table … row level security` statement; the migrator's forced-RLS guard runs over the full real directory in `migrator.db.test.ts` and passed.
- Rollback notes in the header, including the caveat that rollback fails while a 5-id row exists. README bullet added. Apply step is listed in plan "Ming verification after merge" item 2.

Out-of-plan edits in `server/migrator.db.test.ts` (file is in the plan; two extra edits beyond the planned `beforeCredit` unlink):
- `:255` applied-migration count 26 -> 27: required, a direct consequence of adding one migration file.
- `:825` copying `RENDER_FIVE` back in "a later file that leaves credit_ops unforced …": required, since that test first applies `realDir` (which now includes the new file) and then runs a reduced dir; it restores the file the same way as its neighbours (`TRYON`, `RENDER_KIND`, …).
- Judgement: justified, minimal, test-only, recorded in impl-log. Not a blocker.

Scope: every changed file is in the plan's file list (plus the work files `ming-todo.md`, `ticket.md`, `plan.md`, `impl-log.md`, `consult-frontend-developer.md`). No `src/` change, as the plan and consult said. High paths touched (`server/**`, `db/migrations/**`) are all named in the approved plan.

### Ming verification after merge (carry to the PR)
1. Confirm `/v1/images/edits` with `gpt-image-2.6-flare` accepts 6 `image[]` inputs and a ~10.4 MiB body (A3) before the release serves renders.
2. Apply `db/migrations/20261214140000_tryon_renders_five_photos.sql` (migrate one-shot) before the new image serves renders.
3. Redraw the BUG-019 outfit: the grey striped tote appears, nothing else added.
4. Console cost of that render is at most the new meter estimate ($0.1515).

### Issues
None.

### Rules (CLAUDE.md)
No violations found. R2 (new migration, applied file untouched, RLS unchanged), R3 (prompt built only from module constants, no item names), R7 (in plan; migrator test edits justified above), R8 (changed pure logic has unit tests, checks green).

### Blockers from review agents
To be filled by the orchestrator from `security-review.md` (triggered: `server/`, `db/migrations/`, `**/*.sql`).

### Nits (do not block)
- `server/ai/openai.test.ts:276`: `console.info` of the longest prompt adds noise to every test run; the number is already in impl-log. Consider removing it.
- `server/ai/renderPlan.test.ts:151`: `else if (picked.length === 6) expect(p).toBeNull()` is tautological (the branch is only reached when `p` is null), so "any 6 items -> null" is not really asserted. An unconditional `if (picked.length === 6) expect(p).toBeNull()` would test it (behaviour is already guaranteed by `MAX_ITEMS = 5`, `renderPlan.js:18,32`).
- The plan listed "exactly one check constraint mentions photo_ids cardinality" for `renders.db.test.ts`; not added. The 5-ids-accepted insert already proves the old check is gone.

### Follow-ups (out of scope)
- Neutral stale wording (`copy.ts:138`) and rename the "Vòng cổ"/"Túi" `notShown` fixtures (from the plan).
- Sync the BUG-019 board row on `main`.
- Known flake `TryOnPanel.test.tsx` "slow note" (failed once in this review run, passed on re-run).
