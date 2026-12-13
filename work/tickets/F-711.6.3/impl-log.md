# Implementation log — F-711.6.3

## Attempt 1 — 2026-12-13

### Files touched
| File | Required because |
|---|---|
| `src/data/aiRender.ts` | `image()` calls `authedFetch` directly: only `ApiError` escapes, abort rethrown, failing `blob()` mapped to `ApiError(0, "network")`, content type compared lower-case (AC 6) |
| `src/data/aiRender.test.ts` | four new `image` tests (network, 401, abort, case-insensitive type) |
| `src/features/outfits/tryOn.ts` | comment on `DoneState.lookup` only |
| `src/features/outfits/tryOn.test.ts` | `expect(d.lookup).toEqual(lk())` in the RENDER_OK test |
| `src/features/outfits/useTryOn.ts` (new) | `useTryOn`, `useTryOnCharacters`, `TRYON_SLOW_MS`, `selectionKey` |
| `src/features/outfits/TryOnPanel.tsx` (new) | per-card panel, all states, redraw confirm, image frame |
| `src/features/outfits/TryOnPanel.test.tsx` (new) | component tests with a fake client |
| `src/features/outfits/OutfitsModal.tsx` | optional `ai.render`, character picker, panel on both card maps, busy counter |
| `src/features/outfits/OutfitsModal.test.tsx` | try-on tests (7); existing tests unchanged |
| `src/features/outfits/copy.ts` | `TRYON_COPY` (notice body copied from D59 (7) by script, not retyped) |
| `src/features/outfits/copy.test.ts` | `TRYON_COPY` tests (verbatim vs `work/decisions.md`) |
| `src/App.tsx` | `createHttpAiRender` memo and `ai.render` |
| `src/index.css` | `outfit-render*` block, tokens only, reduced motion |

### Tests added / changed
- `aiRender.test.ts` › image network failure / 401 / abort / content type case-insensitive
- `tryOn.test.ts` › RENDER_OK keeps a lookup (now asserts `d.lookup`)
- `copy.test.ts` › notice body equals D59 (7); notice names OpenAI and 13 tín dụng; cost labels
- `TryOnPanel.test.tsx` › 28 tests covering the plan's rows (sending, cost, cached, not-shown, stale, notice x3, generating, slow, failed x2, 402, collapse, redraw, blocked states, lookup/image failures, unmount revoke)
- `OutfitsModal.test.tsx` › viewing sends nothing; panel on every card; opening runs one lookup; picker (order, stored, save, re-lookup); unknown stored falls back; picker disabled while generating; no character / failure + retry; notice accepted on one card not shown on another

### Checks (actual output summary)
- typecheck: `tsc --noEmit && tsc -p tsconfig.server.json` exit 0
- format:check: "All matched files use the correct format."
- test: with `TEST_DATABASE_URL` set to a throwaway Postgres 16 (port 55453, scram-sha-256): Test Files 204 passed (204); Tests 2990 passed (2990). The flaky `renderRoute.db.test.ts` ai_busy did not fail, so no re-run was needed. Cluster stopped and dropped; OPENAI_API_KEY unset.
- build: built, exit 0
- `git diff HEAD -- server db`: empty

### One-off Playwright check (A33; script and screenshots in scratchpad `f7116/`, not committed)
Mocks: `/healthz`, `/api/items` (7), `/api/ai/credits` (total 40), `/api/characters` (nu, nam), `/api/ai/render` (GET 13 for nu; GET 0 + renderId for nam; POST delayed 700 ms then 200), `/api/renders/:id` (1024x1536 SVG). Viewports 390x844 and 1280x800, light and dark (dark verified: body rgb(20,32,27)): 0 failures out of 13 checks each.
- No lookup/render/image before a tap; opening a panel runs one lookup, no render.
- All buttons and chips 44 px high; no horizontal overflow (page, `.outfit-body`, `.modal`) in ready, notice, generating, done and cached states.
- Notice inside the viewport at 390 (left 34, right 356); picker fieldset disabled while generating.
- Frame is 2:3 (322x483 at 390) and inside the viewport; render called exactly once; switching to the cached character shows "Ảnh đã vẽ trước đó · 0 credit" with no render call.
- Note: `characters` shows 2 calls in dev only (React StrictMode double effect; read-only GET); the unit test asserts 1.

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- A 404 on a cached picture re-runs the lookup once per render id (guard against a loop if the server keeps returning the same id); the server's behaviour for a missing Drive file is not verified here.
- `renderFingerprint` needs `crypto.subtle` (secure context); if it throws, the panel shows a failed state ("internal", no charge) instead of sending.

### Scope self-check
- Could the diff be smaller? Not without cutting redraw/stale (see below).
- Diff size: +459 / -12 in tracked files plus 1,032 lines in 3 new files = about +1,491 lines (tests about 800). This is over the ~1,300 guard. Work was already complete when the count was taken, so checks and the Playwright run were finished; nothing was cut. If the orchestrator wants the split, the plan's cut is redraw/stale into F-711.6.4: `tapRedraw` and the redraw branch of the notice block in `useTryOn.ts`/`TryOnPanel.tsx`, the stale hint, and their four tests (about 150 lines).
- Not committed (per instruction).

## Attempt 2 (REWORK, Ming asked; review attempt 1, Issue 1)

### Fix
- `src/features/outfits/useTryOn.ts`: once the panel is finished (`done` or `failed`) and its selection (item ids and character, compared with `selectionKey`) differs from the card's current selection, it dispatches `OPEN`, which is the free lookup. It never dispatches a render. Required because the existing selection effect skips `generating`, so a shuffle that changed shoes/outer/accessory mid-render was never re-checked.
- Nits: `TryOnPanel.tsx` comment on the `useMemo([key])` deps; the redraw test in `TryOnPanel.test.tsx` now asserts the stored key belongs to the redraw fingerprint and that no entry exists for the normal-render fingerprint.

### Test added
- `TryOnPanel.test.tsx` > "pieces change while generating" > re-runs the free lookup for the new pieces when the render finishes; render is called once only. It FAILED before the fix (`expected lookup to be called 2 times, but got 1`) and passes after.

### Checks
- typecheck exit 0; format:check clean.
- test: TEST_DATABASE_URL on a throwaway Postgres 16 (port 55455, scram-sha-256): Test Files 204 passed; Tests 2991 passed (first run, no ai_busy flake). Cluster stopped and dropped; OPENAI_API_KEY unset.
- build exit 0. `git diff HEAD -- server db`: empty.

### Out-of-plan files
None.

### Scope self-check
Three files, about +30 lines including the test. Not committed (per instruction).
