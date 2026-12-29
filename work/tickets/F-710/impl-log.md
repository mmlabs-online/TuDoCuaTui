## Attempt 1 — 2026-12-29

### Files touched
| File | Required because |
|---|---|
| `src/features/outfits/collage.ts` (new) | AC2: layer order (rule-based cards arrive as shoes, then outer) |
| `src/features/outfits/OutfitCollage.tsx` (new) | AC1, AC3: photo board through `ItemPhoto`, with placeholders |
| `src/features/outfits/OutfitCard.tsx` | Entry point: "Danh sách / Ảnh ghép" switch in the expanded card; `renderPanel` line unchanged |
| `src/features/outfits/copy.ts` | R6: `OUTFITS_COPY.collage` |
| `src/index.css` | AC4: split wrapper, switch and board styles |
| `src/features/outfits/collage.test.ts` (new) | R8 |
| `src/features/outfits/OutfitCollage.test.tsx` (new) | AC1-3 |
| `src/features/outfits/OutfitsModal.test.tsx` | Two integration tests appended; existing tests unchanged |

### Tests added / changed
- collage.test.ts › sorts shoes-before-outer input into outer, shoes, accessory
- collage.test.ts › puts the top above the bottom, whatever the input order
- collage.test.ts › a dress, set or áo dài is the main layer
- collage.test.ts › keeps repeated roles in input order and handles no main, no extras and empty input
- collage.test.ts › does not mutate the input
- OutfitCollage.test.tsx › tiles follow the layer order; loads photos through the photo loader; no photo; failed photo
- OutfitsModal.test.tsx › collage: the switch swaps the list and the board on an expanded card
- OutfitsModal.test.tsx › collage: switching views makes no AI call and keeps the try-on panel

### Checks (actual output summary)
`pnpm format` was run first. All four exited 0.
- typecheck: `tsc --noEmit && tsc -p tsconfig.server.json`, exit 0, no errors
- format:check: "All matched files use the correct format." (511 files)
- test: "Test Files  208 passed | 29 skipped (237)"; "Tests  3047 passed | 518 skipped (3565)"
- build: "✓ built in 391ms", exit 0

### One-off Playwright check (D42)
Script and screenshots are outside the repo (`/tmp/claude-0/s/259411345917/scratchpad/f710/`). It ran the real app
on the Vite dev server with `/healthz` and `/api` mocked in the browser (generated SVG photos of different shapes
with a frame on the edge). Chromium, 390x844 and 1280x900, light and dark, two wardrobes: dress + outer + shoes +
accessory without photo (long name); top without photo (long name) + bottom. All 8 runs OK, "failures: 0":
- no horizontal scroll (page and modal), no page errors;
- board 334x445 at 390px, 360x480 at 1280px; every photo inside its tile with `object-fit: contain`;
- placeholder text not clipped (long names clamp to 2 lines in the narrow column);
- try-on panel below the board at 390px, to its right at 1280px; switch buttons 44px high.

Screenshots looked at: one-piece 390 light and dark, top + bottom 1280 dark. Readable, nothing cropped.
The "Chưa kiểm tra được chi phí" line in them comes from the mock (it does not answer the try-on lookup).
Not covered: a real phone with real wardrobe photos (see Ming verification in plan.md).

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- None.

### Scope self-check
- Could the diff be smaller? No: it is the plan's file list and approach.
- Diff size:  8 files changed, 359 insertions(+), 5 deletions(-)
