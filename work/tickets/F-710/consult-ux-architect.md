**F-710 UX consult** (read-only). Paths are under `/home/user/TuDoCuaTui/`.

## Findings

**What the card already shows**
- Collapsed: number and reason chips (or the AI chip and AI reason), then a square photo per piece with name and category, then "Mặc bộ này hôm nay" and "Xem chi tiết" (`src/features/outfits/OutfitCard.tsx:129-169`).
- Expanded: a row per piece with a 64px photo, full name, category and colours, with the try-on panel beside it, or below it when the card is narrower than 520px (`OutfitCard.tsx:133-141`, `src/index.css:3792-3801`).
- So the user's real photos are **already on the card**, through the same authenticated path (`src/components/ItemPhoto.tsx:15`).

**What a collage can add**
- Larger photos, uncropped (today they are square with `object-fit: cover`, `index.css:3009-3024`, so long dresses and trousers get cut).
- One composition that reads as an outfit, without text between pieces.
- A plain grid of the same squares would add nothing.

**Constraints**
- The current piece order is main → **shoes → outer** → accessory (`src/features/outfits/suggest.ts:284-291`), not the ticket's main → outer → shoes → accessory. AI outfits keep whatever order the answer had, with 1-5 items and no client check for a sensible structure (`suggest.ts:367-390`). The collage has to sort for itself.
- `ItemPhoto` always requests the thumb (480px long edge, `src/data/photoThumb.ts:6`), so reusing it costs no extra downloads.
- Expanding a card mounts `TryOnPanel`, which runs a free cost lookup (`TryOnPanel.tsx:44-50`).
- Opening an item closes the whole outfits modal (`src/App.tsx:353-358`).
- The try-on button reads "Vẽ lên nhân vật" (`copy.ts:108`). "Xem trên nhân vật" appears in the notice text (`copy.ts:121`), not as the button label.

## Recommendations

**Placement and access (scope; try-on untouched)**
- Put a two-button switch "Danh sách | Ảnh ghép" at the top of the **left column of the expanded card**. The collage replaces the list there, and "Danh sách" stays the default.
- Do not add a third button to the card actions, and do not open a nested modal.
- This keeps the try-on button from being pushed further down at 390px. `TryOnPanel`, `renderPanel` and the collapsed card stay as they are.

**Order (AC2)**
- Add a pure helper such as `collage.ts` that stable-sorts by role: dress/set/ao_dai, top, bottom, then outer, shoes, accessory, then anything else.
- Do not reorder `suggest.ts`, because the card and try-on use that order (R7).
- Unit-test it with a shuffled AI-style input (R8).

**Layout**
- Read "layer order" as reading order, with no overlap. User photos have backgrounds, so overlapping would hide clothes.
- Board: `max-width: 360px`, 3:4, centred. Main pieces take a left column of about 2/3; everything else stacks in a right column of about 1/3, in the order outer, shoes, accessory. DOM order then matches the visual order.

| Outfit | Left | Right |
|---|---|---|
| One-piece | One tall tile | Extras that exist |
| Top + bottom | Top above bottom | Extras that exist |
| No extras | Main fills the full width | none |
| AI result with no main piece | none | Extras fill the full width |

- With 1 or 2 extras, keep their tiles the same size as when there are 3 and centre them, rather than stretching.
- Do not hard-code one tile per role. An AI result may repeat a role.
- Tiles use `object-fit: contain`, `minmax(0, 1fr)` tracks and `min-height: 0`, so portrait photos cannot stretch the board.
- Use new `.outfit-collage-*` classes, not `.outfit-thumb` (its `cover` style and the test at `OutfitsModal.test.tsx:115-116` depend on it).

**Placeholder (AC3)**
- Same tile size, `--surface-2` background, dashed `--border`, the `categoryIcons` glyph (`src/constants/wardrobe.ts:35`) and the item name or category.
- Add "Chưa có ảnh" only when `item.photo` is empty. A failed load shows the glyph and name without that claim.
- The pending state is the existing `.photo-pending` span.

**390px and dark mode (AC4, R9)**
- The board is about 300-330px wide at 390px, with no horizontal scroll. Switch buttons are at least 44px high.
- Use only `--surface-2`, `--border`, `--text` and `--muted`. No blend modes or filters on photos.
- Check with Playwright: one-piece with 3 extras, top + bottom with none, and a tile with no photo, in both themes. Also check the two-column desktop split.

**Accessibility**
- Switch: `role="group"` with `aria-label`, two buttons with `aria-pressed`, visible focus ring. Focus stays on the pressed button.
- Collage: a `<ul aria-label>` in sorted order. Each `img` gets `alt` = item name or category (not the empty `alt` used by the card thumbs). Placeholders expose visible text and hide the glyph with `aria-hidden`.
- Keep tiles non-interactive. "Danh sách" already opens items, and an accidental tap would close the modal and lose the filters and AI results.

**Copy (R6, in `OUTFITS_COPY`)**
- `collage.switchLabel`: "Cách xem"
- `collage.list`: "Danh sách"
- `collage.view`: "Ảnh ghép"
- `collage.boardLabel`: "Ảnh ghép bộ đồ"
- `collage.noPhoto`: "Chưa có ảnh"

No cost suffix and no AI wording, so it cannot be mistaken for the paid "Vẽ lên nhân vật".

**Tests (AC1)**
- Assert that switching to the collage calls no suggest or render method. The free lookup on expand is expected, so do not assert that the render client is untouched.

## Risks
- **Little perceived value:** the photos are already on the card. The value depends on large, uncropped, composed tiles.
- **Softness:** a 480px thumb in a large one-piece tile may look soft on 3x screens. If Playwright or Ming finds it so, add a `variant` prop to `ItemPhoto`, at the cost of extra downloads.
- **Busy board:** photos with mixed or white backgrounds will look like separate blocks, especially in dark mode. Background removal is out of scope.
- **Discoverability:** the collage sits behind "Xem chi tiết" and then the switch, two taps in total.
- **Hotspot:** this design should need changes only in `OutfitCard.tsx`, a new component or helper, `copy.ts` and `index.css`, and probably none in `OutfitsModal.tsx`, despite the ticket's hotspot note.

## Open questions
None blocks planning; each has a default.
1. Does "layer order" mean reading order, or visually stacked layers? Default: reading order, no overlap.
2. Should the collage be visible without expanding the card? Default: no.
3. Should tapping a tile open the item? Default: no.
