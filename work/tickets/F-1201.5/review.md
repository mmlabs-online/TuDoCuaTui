## Attempt 1 — 2026-12-13
Verdict: PASS

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0, clean
- `pnpm format:check`: exit 0, clean
- `pnpm test` (with TEST_DATABASE_URL): 212/213 files, 3136/3137 tests pass. The 1 failure is the known BUG-018 flake `server/ai/renderRoute.db.test.ts:413` (`ai_busy` on the redraw replay), which this diff does not touch (no server change). TryOnPanel "slow note" passed in this run. Targeted re-run of `TryOnPanel.test.tsx`, `tryOn.test.ts` and `aiCredits.test.ts`: 78/78 pass.
- `pnpm build`: exit 0

### Acceptance criteria
- [x] AC1: with `render.enabled: false` the draw button is replaced by a Vietnamese off message. Evidence: `src/features/outfits/tryOn.ts:35` (check after the cost-0 and load checks, before `ai_off`), `TryOnPanel.tsx:59,66`; tests `TryOnPanel.test.tsx › try-on off: message replaces the draw button` and `tryOn.test.ts › availability: render.enabled false -> tryon_off, ahead of the other gates`, both pass.
- [x] AC2: `409 tryon_off` shows the same state with no retry button. Evidence: `tryOn.ts:213` (`BLOCKING_RENDER_CODES`); tests `tryOn.test.ts` RENDER_FAILED code table (`["tryon_off","tryon_off"]`) and `TryOnPanel.test.tsx › 409 tryon_off from the render call shows the off state`, both pass.
- [x] AC3: existing renders still show. Evidence: the cost-0 shortcut at `tryOn.ts:27-31` runs before the enabled check; tests `tryOn.test.ts › cost 0 with a render stays free when try-on is off`, `redraw availability with try-on off -> tryon_off`, `TryOnPanel.test.tsx › try-on off: a cached picture still shows` (image shown, no redraw button), all pass.
- [x] AC4 (R9, judged from the code, no browser): no new CSS. The message renders in the existing `<p className="outfit-render-note" role="alert">` (`TryOnPanel.tsx:71`). `.outfit-render-note` (`src/index.css:3221`) uses `var(--muted)` and `overflow-wrap: anywhere`, so it wraps at 390px and follows the dark-mode tokens.
- Ming verification after merge (not mine to verify): turn try-on off in the admin AI config on the real server, open "Xem trên nhân vật" on a phone, and check that the off message shows and an already drawn outfit still displays.

### Scope
- Every changed `src/` file is in the plan's file list. The seven fixture-only files (`App.test.tsx` at 2 lines, `ImportModal.test.tsx`, `ImportPhotosTab.test.tsx`, `Editor.test.tsx`, `aiFill.test.ts`, `OutfitsModal.test.tsx`, `AiCreditsPanel.test.tsx`) each change only by adding `enabled: true` to the `render` fixture. Nothing else changed in them.
- `work/backlog.md`, `work/batches/2026-12-13-1.md`, `work/runs/vm.jsonl` and `work/tickets/F-1201.1/ticket.md` show up in `git diff origin/main...HEAD` because of the shared batch-close base commit `9750ee2` ("chore: batch — 2026-12-13-1 DONE"). That commit is also on `ticket/F-1201.4` and `ticket/F-1202.2` and on `claude/batch-close-*`, so it did not come from this ticket's implementation commits. It is not a scope issue for this ticket.
- No High path touched.

### Issues
None.

### Rules (CLAUDE.md)
No violations found.
- R1: no new `fetch`. `render.enabled` is parsed in `src/data/aiCredits.ts:45` (strict boolean, same style as `capReached`).
- R6: the new copy `TRYON_COPY.blocked.tryOnOff` is only in `src/features/outfits/copy.ts:105`, and the code is in English.
- R7: within the plan.
- R8: new logic has unit tests (parser, availability order, blocking-code mapping, panel).
- R9: see AC4.

### Blockers from review agents
None.

### Nits (do not block)
- `TryOnPanel.test.tsx › try-on off: message replaces the draw button` uses the default lookup (cost 13). A test with a cost-0 lookup and no renderId under try-on off would show that `nothing_to_draw` wins there. That follows the plan (A2/A8), so this is information only.

### Follow-ups (out of scope)
- A8 (from the plan): with a server render price of 0, the lookup returns cost 0 even when a draw is needed. This needs a server ticket.
- Merge the batch-close commit `9750ee2` into main before these ticket branches merge, so their PR diffs stay clean.
