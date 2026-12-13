# Review — F-711.6.3

## Attempt 1 — 2026-12-13
Verdict: PASS

Reviewed `git diff aa9a0c1 HEAD` (commit 7d37ca8): 16 files, +1,547 / -14.

### Checks (run by reviewer)
- `pnpm typecheck`: `tsc --noEmit && tsc -p tsconfig.server.json`, exit 0.
- `pnpm format:check`: oxfmt, "Finished in 61ms on 445 files", exit 0.
- `pnpm test`: run with `TEST_DATABASE_URL` pointing at a throwaway Postgres 16 cluster (port 55454, scram-sha-256 over TCP; stopped and dropped afterwards; OPENAI_API_KEY unset). Result: "Test Files 204 passed (204)", "Tests 2990 passed (2990)", exit 0. The `renderRoute.db.test.ts` ai_busy flake did not occur. The numbers match impl-log.
- `pnpm build`: "built in 450ms", exit 0.
- `git diff --stat aa9a0c1 HEAD -- server db`: empty. No High path in the diff.

### Acceptance criteria
- [x] AC1: nothing is sent without a tap (read under A25). Evidence: `OutfitsModal.test.tsx` "try-on: viewing outfits sends no lookup, render or image" covers mount, AI toggle and shuffle. It asserts `lookup`, `render` and `image` are never called and `characters` is called exactly once. "try-on: opening a panel runs one lookup … and no render" covers the panel. `TryOnPanel.test.tsx` "collapsed panel sends nothing on mount" and "render is called only after the paid tap" (which also covers character and credit prop changes) pass. In the code, `client.render` appears only in `useTryOn.ts:130`, inside `send`, and `send` is reached only from `run` (`useTryOn.ts:159-160`) when the reducer returns a new `generating` state. The reducer reaches `generating` only on TAP_RENDER, TAP_REDRAW, TAP_RETRY or ACCEPT_NOTICE (`tryOn.ts` `startPaid`, TAP_RETRY, ACCEPT_NOTICE). The selection effect (`useTryOn.ts:172-175`) dispatches only OPEN, which cannot reach `generating`.
- [x] AC2: the cost shown is `lookup.cost`. Evidence: "shows the lookup cost (13)" and "shows the lookup cost, not the price table (9 vs 13)" (the lookup returns 9 while `outfit_render` is 13, and the label shows "· 9 credit"). "cost 0 shows the cached picture and 0 credit without render" passes, as does "checking label while pending" (no "13" is shown before the lookup returns). The label comes from `availability.cost` at `TryOnPanel.tsx:123`. The redraw label takes its price from the price table through `aiRenderAvailability(…, "redraw")`, as settled in F-711.6.2, because the lookup carries no redraw price.
- [x] AC3: the notice is D59 (7) verbatim, names OpenAI, and is shown once before the first paid render. Evidence: `copy.test.ts` "notice body equals D59 (7) in work/decisions.md" pulls the quote out of `work/decisions.md:68` with a regex and compares it exactly. I also compared it by eye with `copy.ts` `TRYON_COPY.notice.body`. The sentences "OpenAI", "13 tín dụng", and no training/retention sentence are also tested. Tests "shows before the first paid tap, sends nothing until accepted", "Để sau sends nothing and … shows the notice again", "accepted once: the paid tap sends without the notice" and `OutfitsModal.test.tsx` "notice accepted on one card is not shown on another" pass. `accept()` saves the flag only when `state.notice` is set (`useTryOn.ts:204-208`).
- [x] AC4: every state renders its copy and action. Evidence: `TryOnPanel.test.tsx` has one test per state:
  - generating: status, aria-busy, skeleton, button gone, busy ±1
  - slow note at `TRYON_SLOW_MS`, still with one render call
  - failed, definitive: "Bạn không bị trừ credit.", new key on retry
  - failed, unknown outcome: "Thử lại sẽ không bị trừ credit lần nữa.", same key on retry
  - 402: outOfCredit, no retry button
  - short of credits, no credits, welcome pending, AI off (button visible and disabled, cached picture still shown), cap reached
  - credits load error with retry
  - 409 not_configured, nothing to draw, lookup failure with retry
  - image failure with retry; image 404 runs the lookup again
  - stale, redraw confirm and cancel, collapse during generating
- [x] AC5, R9: `.outfit-render*` CSS uses tokens only, sets 44px targets, a bounded 2:3 frame, a stacked notice at ≤420px and honours reduced motion (`src/index.css:3160-3248`). impl-log records the one-off Playwright check: 390×844 and 1280×800, light and dark, 0 failures in 13 checks each, no horizontal overflow, notice inside the viewport. I did not re-run Playwright: it is not a repo dependency, and the result is recorded as the plan's A33 requires.
- [x] AC5, R6: a grep for Vietnamese characters in `useTryOn.ts`, `TryOnPanel.tsx` and the added lines of `OutfitsModal.tsx` and `App.tsx` finds nothing. All new copy is in `TRYON_COPY`, `CREDITS_COPY`, `aiErrorMessage` or `characterLabel`.
- [x] AC5, R1: neither `useTryOn.ts` nor `TryOnPanel.tsx` contains `fetch(`, `/ai/render` or `/renders/`. The unchanged `aiRender.boundary.test.ts` passes. The client is injected from `App.tsx` (`createHttpAiRender` memo).
- [x] Plan AC6, carry-overs:
  - `image()` (`aiRender.ts:172-196`) now throws only `ApiError`: network failures become `ApiError(0,"network")`, a 401 passes through from `authFetch`, an abort is rethrown, and a failing `blob()` becomes network.
  - The content-type check lower-cases the header.
  - Four new tests in `aiRender.test.ts` pass.
  - `tryOn.ts:66` has the `DoneState.lookup` comment, and `tryOn.test.ts:294` now asserts `expect(d.lookup).toEqual(lk())`.
- [x] Plan AC7: checks are green and `server/` and `db/` have no diff.

Other focus points:
- **Idempotency keys**: `send` takes `renderFingerprint(intent)` (items sorted, character, `redraw`), then `opKeys.keyFor(fp)`, and calls `render` with no signal. It settles `"definitive"` on success or `renderOutcome(e)` on error (`useTryOn.ts:124-148`).
  - After an unknown outcome the key is kept, so a retry sends the same key (tested).
  - After a definitive outcome the key is forgotten, so a retry sends a new key (tested).
  - A redraw gets its own key, because `redraw: true` is part of the fingerprint. A second redraw after a successful one gets a new key, because success settles the entry.
  - A tap after collapse while the first POST is still in flight reuses the stored key, so the server dedupes it.
- **No double send under StrictMode (A26)**: `render` is never called from an effect or a state updater. It is called synchronously from `run` inside event-handler call stacks. `run` moves `stateRef` forward before sending, so a double tap or double accept is a no-op: the reducer returns the same state and `run` returns early at `:154`. StrictMode only re-runs effects on mount: `characters` and `image` (free GETs; the first is aborted) and the `mounted`/selection effects, which do nothing while the panel is idle. There is no StrictMode test (see Nits).
- **Blob URLs**: the URL is created in the image effect and revoked in its cleanup, which runs when the shown id changes, on retry and on unmount (`useTryOn.ts:219-255`). This is tested in "unmount revokes the blob URL".
- **Paid POST is never aborted (A20)**: tested in "collapse during generating does not abort" (`render`'s third argument is undefined).

### Issues
#### Issue 1 — 🟡 should-fix — correctness (picture can belong to a different piece set)
- **Where**: `src/features/outfits/useTryOn.ts:171-175` together with `OutfitsModal.tsx` (the rule-based card key is `outfit.main` ids only, about line 415) and `suggest.ts:215` (shoes, outer and accessory are picked by index `k`).
- **Expected**: when a render finishes for a card whose pieces changed while it was generating, the panel checks the current pieces again (a free lookup) rather than showing the old picture as if it matched.
- **Actual**: say a shuffle or weather change keeps the same `main` but moves it to another index, so the same rule-based card gets different shoes or accessories while it is `generating`. The selection effect skips `generating`, and nothing re-fires once `RENDER_OK` moves the panel to `done`. The card then shows a picture of the old piece set (and its not-shown list) next to the new pieces until the selection changes again. No credit is lost: the user paid for what they tapped, and a new lookup would show the right thing. Not a blocker.
- **Fix instruction**: in the selection effect, also depend on the state's selection key. When the state is `done` (or `ready`/`blocked`/`failed`) and `selectionKey(state selection) !== selectionKey(selection)`, dispatch `OPEN`. For example, add `const stateKey = state.kind === "done" ? selectionKey(state.selection) : null` to the deps and compare. Add one `TryOnPanel` test: generating, then a rerender with different `pieces`, then render resolves, and expect a second lookup with the new item ids. This can ride along with F-711.6.4 or a small follow-up if the orchestrator prefers not to rework.

### Rules (CLAUDE.md)
No violations found. R1, R6, R7 (all changed files are in the plan's file list; no out-of-plan files), R8 (component tests for every state; the pure modules were already tested) and R9 (Playwright result in impl-log) are met. R2, R4 and R5 are not affected. R3: no secret is added; the bearer comes from `createAuthedFetch`.

### Blockers from review agents
None (no review-trigger path changed).

### Nits (do not block)
- No test mounts `TryOnPanel` inside `<React.StrictMode>`. A26 holds by construction, but a one-line StrictMode wrapper on the "accepted once" test would pin it.
- The redraw test checks `redraw: true` but not that its key differs from a normal render's key for the same outfit. That is true by construction (the fingerprint includes `redraw`), but it is not asserted.
- impl-log's last line says "Not committed (per instruction)", but the work is in commit 7d37ca8.
- `TryOnPanel.tsx:36-39`: `useMemo` deps are `[key]`, deliberately (a stable selection). If an exhaustive-deps lint is ever added, this needs a disable comment.
- `characterName` falls back to `""` (`OutfitsModal.tsx`), which would give the alt text " mặc bộ đồ". This cannot happen today, because `offeredCharacters` only offers characters that have a label.

### Size and split (for the orchestrator)
The diff is about 790 production lines and about 710 test lines, plus about 110 lines in work files. The production core is `useTryOn.ts` (287) and `TryOnPanel.tsx` (263). Both are cohesive and readable in one sitting. Redraw and stale share the same reducer paths, frame and key logic, so cutting them out would remove about 150 lines but re-open the same three files in F-711.6.4. My view: **a split is not needed for reviewability.**

### Follow-ups (out of scope)
- The two items from impl-log: the 404 re-lookup guard per render id (the server's behaviour for a missing Drive file is unverified), and the `crypto.subtle` requirement for `renderFingerprint` outside a secure context.
- Ming verification after merge (the PR should carry these):
  - After the D59 (2) preconditions are met and the key is set: one real render on a phone at 390px, light and dark. The notice shows once, the balance drops by 13, and viewing the same outfit again shows "· 0 credit" with no change to the balance.
  - Before the preconditions: the panel shows "Tính năng này chưa sẵn sàng." with the button visible and disabled.

## Attempt 2 — 2026-12-13
Verdict: PASS

Scope: commit d7450c0, reviewed with `git diff a02de15 HEAD`. This is the rework Ming asked for, for Issue 1 from attempt 1.

### Checks (run by the reviewer)
- `pnpm typecheck`: exit 0.
- `pnpm format:check`: "All matched files use the correct format."
- `pnpm test` with TEST_DATABASE_URL pointing at a throwaway Postgres 16 cluster (port 55456, scram-sha-256 for TCP) and OPENAI_API_KEY unset: Test Files 204 passed (204), Tests 2991 passed (2991). The ai_busy flake did not show up. The cluster was stopped and dropped afterwards.
- `pnpm build`: exit 0.
- These match impl-log attempt 2: same totals, and its cluster was on port 55455.

### Issue 1 (stale picture after a shuffle): fixed
- `useTryOn.ts:177-185` adds a second effect, keyed on `finishedKind` (`done`/`failed`/null) and `selection`. When the panel is `done` or `failed` and the shown selection differs from the card's selection (compared with `selectionKey`), it dispatches `OPEN`. The shown selection is `s.selection`, except for a render-phase failure, where it is `s.back.selection`.
- When the render resolves, `finishedKind` goes from null to `done`, so the effect re-checks the selection that was skipped while the panel was `generating`. That was the gap.
- **Only the free lookup, never a paid render.** The new effect dispatches only `OPEN`. In the reducer (`tryOn.ts:215-222`), `OPEN` always returns `looking` (or the same `generating` state), and in `run` a `looking` state starts `runLookup` only. `send` runs only when the next state is `generating`, which `OPEN` never produces. The test also asserts `render` was called once.
- **No double lookup.** If the selection changes while the panel is `done`, the existing effect runs first, because it is declared first. It dispatches `OPEN`, which moves `stateRef` to `looking`, and then the new effect returns early. Once the state is `looking`, `finishedKind` is null, so the effect cannot loop.

### Regression evidence
- The new test is `TryOnPanel.test.tsx` > "pieces change while generating". It covers:
  - no lookup while the panel is generating
  - one lookup for `["a","b","d"]` after the render resolves
  - `render` called once
- I put back `useTryOn.ts` from a02de15 and ran the test file. It failed with `AssertionError: expected "vi.fn()" to be called 2 times, but got 1 times` (Tests 1 failed | 32 passed). I then restored the file. `git status --short` was empty afterwards, so the tree is clean.

### Nits from attempt 1
- `useMemo([key])` deps: there is now a comment at `TryOnPanel.tsx:36` saying the deps are intentional. Handled.
- Redraw key: the redraw test now checks that the stored key for the redraw fingerprint equals the key passed to `render`, and that there is no entry for the normal-render fingerprint. If the two fingerprints were equal, the first `find` would hit the redraw entry and the test would fail, so the test effectively asserts that they differ. Handled.
- The other attempt-1 nits (StrictMode wrapper, the impl-log "not committed" line, the `characterName` fallback) were not in scope for this rework. They stay as nits.

### Scope
- Changed files: `useTryOn.ts` (+10), `TryOnPanel.tsx` (+1 comment), `TryOnPanel.test.tsx` (+34), and the work files (`impl-log.md`, `ticket.md` state, `backlog.md` state). Nothing else changed. `server/`, `db/` and High paths are untouched.
- `backlog.md` was changed on the ticket branch. The attempt-1 commits did the same, so the orchestrator should reconcile the board on `main` (D16).

### Rules (CLAUDE.md)
No violations. R7: the change stays within Issue 1's fix instruction. R8: checks are green and there is a regression test. R1, R3 and R6 are not affected.

### Nits (do not block)
- The new effect also covers the `failed` state (a render that failed while the pieces changed), but only the `done` path is tested. A second case, where `render` rejects and then a second lookup runs, would pin it.

### Follow-ups (out of scope)
- Unchanged from attempt 1, including the Ming verification after merge items. The PR should carry them.
