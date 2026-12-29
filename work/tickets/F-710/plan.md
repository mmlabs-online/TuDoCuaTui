Status: READY

# Plan — F-710: Real-photo outfit collage

## Scope summary
- `docs/feature-list.md:348-351`, F-710:
  - "Shows a suggested outfit as a collage of the user's existing item photos. No provider call, 0 credits."
  - "Ming activated it on 2026-12-29 (D65) as a free view beside the F-711 try-on, which stays unchanged."
  - "**AC (unchanged):** uses the existing authenticated photo path; an item with no photo shows a placeholder; works at 390px and in dark mode."
- `work/decisions.md:74`, D65: "It shows a suggested outfit as a collage of the user's own item photos: no provider call, 0 credits. It sits beside the F-711 try-on and does not replace or change it. F-708 and F-709 stay retired."
- `ticket.md`, Scope: "in layer order main → outer → shoes → accessory"; "Placeholder for items with no photo."

In short: an expanded outfit card gets a "Danh sách | Ảnh ghép" switch above its piece list. "Ảnh ghép" swaps the list for a photo board. The try-on panel stays where it is.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | The collage uses the existing authenticated photo path and makes no provider call (0 credits) | `OutfitCollage.test.tsx › loads photos through the photo loader`; `OutfitsModal.test.tsx › collage: switching views makes no AI call and keeps the try-on panel`. By reading: `OutfitCollage` takes only `pieces`, uses `ItemPhoto`, and has no client prop or `fetch` |
| 2 | Items appear in the order main → outer → shoes → accessory | `collage.test.ts` (all cases); `OutfitCollage.test.tsx › tiles follow the layer order` |
| 3 | An item with no photo shows a placeholder | `OutfitCollage.test.tsx › no photo` and `› failed photo` |
| 4 | Works at 390px and in dark mode; Vietnamese copy in one place | One-off Playwright check (Approach step 6) recorded in `impl-log.md`; new strings exist only in `OUTFITS_COPY.collage` |
| 5 | All checks pass | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` |

## Ming verification after merge
- On a real phone with real wardrobe photos: is the collage useful and sharp enough? Tiles use the 480px thumbnails (A5).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/features/outfits/collage.ts` (new) | Pure `collageLayers(pieces)` returning `{ main, extras }` | AC2; rule-based cards arrive as shoes → outer (`suggest.ts:284-291`) | No |
| `src/features/outfits/collage.test.ts` (new) | Unit tests | R8 | No |
| `src/features/outfits/OutfitCollage.tsx` (new) | Presentational board, prop `pieces: Item[]` only | AC1, AC3 | No |
| `src/features/outfits/OutfitCollage.test.tsx` (new) | Component tests | AC1-3 | No |
| `src/features/outfits/OutfitCard.tsx` | View state; left-column wrapper, switch and list/collage choice in the expanded branch (lines 133-141) | Entry point | No |
| `src/features/outfits/copy.ts` | `OUTFITS_COPY.collage` | R6 | No |
| `src/features/outfits/OutfitsModal.test.tsx` | Add two integration tests; existing tests unchanged | AC1, F-711 unchanged | No |
| `src/index.css` | `.outfit-split-main`, `.outfit-view-switch`, `.outfit-collage*` after `.outfit-split-render` (line 3684) | AC4 | No |

Not touched: `OutfitsModal.tsx`, `TryOnPanel.tsx`, `useTryOn.ts`, `tryOn.ts`, `TRYON_COPY`, `suggest.ts`, `ItemPhoto.tsx`, `server/**`.

## Data model / migration
None.

## API contract
None.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `collage.test.ts › sorts shoes-before-outer input into outer, shoes, accessory` | AC2, rule-based order |
| `collage.test.ts › puts the top above the bottom, whatever the input order` | AC2, two-piece main |
| `collage.test.ts › a dress, set or áo dài is the main layer` | AC2, one-piece |
| `collage.test.ts › keeps repeated roles in input order and handles no main, no extras and empty input` | Edge cases |
| `collage.test.ts › does not mutate the input` | Try-on and wear keep using `pieces` as they are |
| `OutfitCollage.test.tsx › tiles follow the layer order` | AC2, DOM order from shuffled pieces |
| `OutfitCollage.test.tsx › loads photos through the photo loader` | AC1: with a fake loader (pattern in `ItemPhoto.test.tsx:14-30`), `acquire` is called with the `/api/photos/…` URL and `"thumb"`; the image has the item name as `alt` |
| `OutfitCollage.test.tsx › no photo` | AC3: glyph, name and "Chưa có ảnh", no `img`; an item with an empty name shows its category |
| `OutfitCollage.test.tsx › failed photo` | AC3: glyph and name, without "Chưa có ảnh" |
| `OutfitsModal.test.tsx › collage: the switch swaps the list and the board on an expanded card` | "Danh sách" is pressed by default; `aria-pressed` follows the choice; no switch on a collapsed card; works without `ai.render` |
| `OutfitsModal.test.tsx › collage: switching views makes no AI call and keeps the try-on panel` | AC1: with `fakeRender()`, after expand then switch both ways, `suggest`, `render` and `image` are not called, `lookup` stays at the 1 call made by expanding, and `.outfit-render` is the same DOM node |

## Approach
1. **`collage.ts`.** Take the role from `CATEGORY_TO_DB[item.category]` (`src/data/mappers.ts:67-78`). Rank: `bottom` 1, `outer` 2, `shoes` 3, `accessory` 4, anything else 0. Stable-sort a copy; ranks 0-1 are `main`, ranks 2-4 are `extras`.
2. **`OUTFITS_COPY.collage`.** `switchLabel: "Cách xem"`, `list: "Danh sách"`, `view: "Ảnh ghép"`, `boardLabel: "Ảnh ghép bộ đồ"`, `noPhoto: "Chưa có ảnh"`. No cost or AI wording.
3. **`OutfitCollage.tsx`.**
   - A `role="group"` board labelled `boardLabel`, holding a main column then an extras column. Render a column only when it has items, so DOM order equals layer order.
   - Tile with a photo: `<ItemPhoto src alt={item.name || item.category} fallback={placeholder} />`. Without a photo: the placeholder plus `noPhoto`.
   - Placeholder: `categoryIcons` glyph with `aria-hidden`, then the name or category as text.
   - Tiles are not interactive. Do not reuse the `.outfit-piece`, `.outfit-name` or `.outfit-thumb` classes, which existing tests query.
4. **`OutfitCard.tsx`.**
   - Add `useState<"list" | "collage">("list")`.
   - Inside `.outfit-split`, wrap the left side in `<div className="outfit-split-main">`: the switch (`role="group"`, two `type="button"` buttons with `aria-pressed`), then the existing `<ul>` or `<OutfitCollage>`.
   - Leave the `renderPanel` line as it is, as the wrapper's sibling. Switching then never remounts `TryOnPanel`, so there is no second lookup and a render in progress is not lost.
5. **CSS.**
   - Board: grid, `width: 100%`, `max-width: 360px`, `aspect-ratio: 3 / 4`, centred, 8px gap, columns `minmax(0, 2fr) minmax(0, 1fr)`, row `minmax(0, 1fr)`. A lone column spans the full width.
   - Main column: tiles share the height equally. Extras column: each tile is one third of the height, centred, and shrinks if there are more than three; when it is the only column, its tiles share the height.
   - Tiles: `position: relative`, `min-height: 0`, `overflow: hidden`, `--surface-2` background, `--border` border (dashed for placeholders). `img` and `.photo-pending` are absolutely positioned at `inset: 0` with `object-fit: contain`, so a photo can neither stretch the board nor be cropped.
   - Placeholder names clamp to 2 lines with `overflow-wrap: anywhere`.
   - Switch buttons: at least 44px high, `--green-ink` when pressed and for the `:focus-visible` outline, as in `.outfit-occasion-chip` (`index.css:3083-3111`).
   - Theme variables only, so dark mode needs no extra rules.
6. **Playwright check** (one-off, not a repo dependency, D42). At 390px and at desktop width, light and dark:
   - one-piece with 3 extras; top + bottom with no extras; one tile without a photo; a long Vietnamese name;
   - no horizontal scroll, no cropped photo, readable placeholder text, and the try-on panel still below (390px) or to the right (desktop).
7. Run all checks.

Rules: R1/R4 (photos only through `ItemPhoto` and the existing loader), R6 (copy in `copy.ts`), R7 (`suggest.ts` order left alone), R8 (unit tests), R9 (step 6). R2, R3 and R5 are not affected.

## Specialist input used
I checked the file references this plan relies on against the code; they are correct.

| Item | Source | Decision |
|---|---|---|
| Sort in a pure helper; leave `suggest.ts` alone | Both | Adopted |
| Reuse `ItemPhoto` thumbs; `contain`; new class names; no tappable tiles | Both | Adopted |
| Switch in the left column of the expanded card | UX | Adopted: the photos are not shown twice, and the try-on button is not pushed below both a board and a list at 390px |
| Collage stacked above `.outfit-split`, always visible | Frontend | Rejected for the same reasons, although it is a smaller diff and needs no state |
| 2/3 + 1/3 board | UX | Adopted: it reads as one outfit |
| Even two-column grid with tiles up to about 180x240 | Frontend | Rejected: close to the existing thumbnail grid. Cost: main tiles can exceed that size (A5) |
| `<ul>` board | UX | Changed to a labelled group, because one list cannot validly hold two column wrappers |
| Unknown categories last | UX | Changed to main (frontend's rule). Suggestions never contain them: `ruleRole` drops bikini and other |

## Assumptions
For Ming to confirm in the PR:
- **A1 Placement.** The collage is behind a "Danh sách | Ảnh ghép" switch in the expanded card, so it takes two taps: "Xem chi tiết", then "Ảnh ghép". "Danh sách" stays the default. The choice is per card and is not saved.
- **A2 Layout.** "Layer order" means reading order, with no overlapping photos: main pieces large on the left; outer, shoes, accessory stacked on the right.
- **A3 Tiles are not tappable.** Opening an item closes the whole outfits window (`src/App.tsx:353-358`); the list view already does that.
- **A4 No photos at all.** The collage still shows, all placeholders.
- **A5 Sharpness.** Tiles use the existing 480px thumbnails, so there are no extra downloads. A tall one-piece tile may look soft on high-density phones; full-size photos would be a follow-up.

For the reviewer:
- **A6** Expanding a card already triggers one free try-on cost lookup (`TryOnPanel.tsx:44-50`). It is not a provider call and does not come from the collage.
- **A7 Hotspots.** The ticket names `OutfitsModal.tsx`, but this plan does not edit it. No other ticket on the board is in progress, in review or awaiting merge, so no rebase is expected.

## Blocking questions
None.

## Split proposal
None. Estimated at 250-350 changed lines including tests.
