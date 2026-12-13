## Attempt 1 — 2026-12-13

### Files touched
| File | Required because |
|---|---|
| src/data/aiCredits.ts | `CreditView.render.enabled`, strict parse |
| src/features/outfits/tryOn.ts | `tryon_off` BlockedReason, availability check, blocking render code |
| src/features/outfits/TryOnPanel.tsx | off note mapped, no disabled draw button for `tryon_off` |
| src/features/outfits/copy.ts | `TRYON_COPY.blocked.tryOnOff` (R6) |
| src/data/aiCredits.test.ts, src/features/outfits/tryOn.test.ts, src/features/outfits/TryOnPanel.test.tsx | new tests (R8) |
| src/App.test.tsx, ImportModal.test.tsx, ImportPhotosTab.test.tsx, items/Editor.test.tsx, items/aiFill.test.ts, outfits/OutfitsModal.test.tsx, settings/AiCreditsPanel.test.tsx | fixtures gain `enabled: true` (typecheck) |

### Tests added / changed
- aiCredits.test.ts › parses render.enabled true and false; rejects a missing or non-boolean render.enabled
- tryOn.test.ts › availability: render.enabled false -> tryon_off, ahead of the other gates; cost 0 with a render stays free when try-on is off; redraw availability with try-on off -> tryon_off; RENDER_FAILED mapping gains tryon_off
- TryOnPanel.test.tsx › try-on off: message replaces the draw button; try-on off: a cached picture still shows; 409 tryon_off from the render call shows the off state (notice key preset, deterministic)

### Checks (actual output summary)
- typecheck: clean
- format:check: clean
- test (full, with TEST_DATABASE_URL): 3130 passed, 2 failed = known flakes only: BUG-018 renderRoute.db.test.ts (refunded key replay) and TryOnPanel "slow note"; TryOnPanel.test.tsx alone: 36/36 pass
- build: ok

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- A8: server price 0 makes the lookup return cost 0 even when a draw is needed (server ticket).

### Scope self-check
- Could the diff be smaller? no
- Diff size: about +150 / -25 lines
