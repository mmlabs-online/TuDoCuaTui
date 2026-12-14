# Review — BUG-019

## Attempt 1
Verdict: PASS

Date: 2026-12-14. Diff `origin/main...HEAD` (code commit 32f9dcc; 5efbb89 only adds `security-review.md`).

### Checks (run by reviewer)
DB tests ran against a throwaway Postgres 16 cluster (localhost:5432, password auth), which was stopped and removed afterwards.
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm typecheck`: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`).
- `pnpm test` (TEST_DATABASE_URL set): Tests 1 failed | 3514 passed (3515). The failure is the known flaky timing test `src/features/outfits/TryOnPanel.test.tsx` "generating longer than TRYON_SLOW_MS shows the slow note". It is outside this diff. Re-run alone, it passes: 38 passed (38).
- `pnpm vitest run server/ai/renderRoute.db.test.ts server/ai/openai.test.ts server/ai/renderPlan.test.ts` (with DB): Test Files 3 passed, Tests 78 passed, 0 skipped.
- `pnpm build`: exit 0.
- Regression check against `origin/main`: in a detached worktree at `origin/main`, with only the branch's `server/ai/openai.test.ts` copied in, `-t "names each garment by its category"` fails with `AssertionError: expected 'Image 2 shows undefined.' to be 'Image 2 shows a top (shirt, blouse, T…'`. This matches impl-log.

impl-log reports 3515 passed. My run had the one known flaky failure, which passes when re-run. No mismatch otherwise.

### Acceptance criteria
- [x] AC1, regression test: `server/ai/openai.test.ts` "render prompt (BUG-019) > names each garment by its category" fails on `origin/main` (reviewer run, above) and passes on the branch.
- [x] AC2, ignore / add nothing: `openai.test.ts` "base prompt: take only the named piece, ignore everything else, add nothing" pins the exact `RENDER_PROMPT_BASE` (`server/ai/openai.js:80-85`) and checks the regexes. Passes.
- [x] AC3, no user text: the exhaustive walk (2800 sequences) checks that every line comes from constants. "extra garment fields never reach the prompt; accessory and unknown categories are refused" passes: a `name: "váy chữ A nâu"` field does not appear in the prompt, and `accessory`, `hat`, `undefined` and the old `slot: "main"` shape each return `bad_request` with 0 fetches. `renderPlan.test.ts` "garment keys are exactly itemId, photoId, driveFileId, category" passes.
- [x] AC4, style version: `RENDER_STYLE_VERSION = 2` (`server/ai/openai.js:43`). `renderPlan.test.ts` "BUG-019 style version > a render drawn under style 1 is stale and keyed differently" passes. DB test `renderRoute.db.test.ts` "a render drawn under an older style version -> hit with stale:true, 0 fetches" passes.
- [x] AC5, categories end to end: `renderRoute.js:195` passes `category`. The DB test "a miss draws once" now asserts `prompt === buildRenderPrompt(["top","bottom","shoes"])`. Passes.
- [x] AC6, ceiling: "the longest possible prompt fits the outfit_render text ceiling" (max UTF-8 bytes ≤ `KIND_CEILINGS.outfit_render.textInputTokens`) passes. `spendPrices.js` is unchanged.
- [x] AC7: all checks green. The only failure is the known flaky test outside this diff, and it passes on re-run.
- Ming verification after merge (not reviewer's): redraw the outfit from the report. The old render shows as stale, so tap "Vẽ lại". Check that the top comes from "Áo thun mỏng…", the skirt from "váy chữ A nâu", the heels are the cream heels, and no bag appears. The tote stays in "not shown" until T-040. A prompt only reduces the mix-up; it cannot guarantee it.

### Issues
None.

### Scope
Changed files: `server/ai/openai.js`, `server/ai/renderPlan.js`, `server/ai/renderRoute.js`, `server/ai/openai.test.ts`, `server/ai/renderPlan.test.ts`, `server/ai/renderRoute.db.test.ts`, `server/README.md`. These match the plan's file list, and every one is a High path the plan named and Ming approved (M-81). The changes to `work/ming-todo.md`, `work/tickets/BUG-019/*` and `security-review.md` are workflow bookkeeping. No leftover `slot` / `GARMENT_SLOTS` / `SLOT_LABELS` / `SLOT_OF` references remain in `server/`; the one exception is the deliberate old-shape refusal case at `openai.test.ts:272`. `renderLookup.js` reads only `photoId` and lengths, so it needs no change. There is no import cycle: `openai.js` does not import `renderPlan.js`.

### Rules (CLAUDE.md)
No violations found.
- R1/R2/R4/R5/R9: not affected (server prompt only; no schema, client or photo-path change).
- R3/D59(3): the prompt is built only from module constants, and "ignore any person" stays.
- R6: English code, and the labels are ASCII ("ao dai").
- R7: within the plan.
- R8: the changed pure logic has unit tests.
- Bug rule (D42): the regression test exists, and both impl-log and the reviewer's run show that it fails on `origin/main`.

### Blockers from review agents
None from this reviewer. The orchestrator copies any 🔴 findings from `security-review.md`.

### Nits (do not block)
- `server/ai/openai.js:42`: the `RENDER_STYLE_VERSION` JSDoc line is long now that the version note is appended. A short changelog line under it would read better.
- `server/ai/renderPlan.js:103`: the cast to `GarmentCategory` comes before the `includes` check. This is correct at runtime, but a small `isGarmentCategory` guard would avoid the cast.

### Follow-ups (out of scope)
- T-040: add `accessory` to `GARMENT_CATEGORIES` / `GARMENT_LABELS`, update the "without accessory" test, and raise the render text ceiling. The longest prompt fits within 1,000 bytes today, but a fifth line may not.
