## F-710 frontend consult

All paths are under /home/user/TuDoCuaTui.

### Findings
- **The piece order is wrong for this ticket on rule-based cards.** `src/features/outfits/suggest.ts:284-291` builds `main, shoes, outer, accessory`. The server's AI order is `main, outer, shoes, accessory` (`server/ai/outfitSuggest.js:298`), and `toAiOutfits` keeps it (`suggest.ts:376-381`). The collage therefore has to sort for itself, not trust `pieces`.
- "main" is every category other than outer, shoes and accessory. Roles come from `CATEGORY_TO_DB[item.category]` (`src/data/mappers.ts:67-78`). `ruleRole` in `suggest.ts:174` is private and is not needed.
- **The photo path is ready to reuse.** `ItemPhoto` (`src/components/ItemPhoto.tsx:5-28`) covers the bearer-to-blob load (D34), lazy loading, a pending box, release on unmount, and a `fallback` on failure. The loader is already provided at `src/App.tsx:189`.
- `ItemPhoto` always asks for the `thumb` variant (`ItemPhoto.tsx:15`), at most 480px on the long edge (`src/data/photoThumb.ts:6`). That suits tiles up to about 180x240 CSS px. The loader deduplicates by key (`src/data/photoUrls.ts:126-151`), and the card has already loaded the same thumbs, so the collage adds no requests.
- The placeholder pattern exists: `item.photo ? <ItemPhoto fallback={icon}/> : icon`, using `categoryIcons` (`OutfitCard.tsx:10-15`). `item.photo` is `""` when there is none (`src/types/item.ts:19-20`).
- `OutfitCard` is shared by AI and rule outfits (`OutfitsModal.tsx:492-530`). Its expanded state is at `OutfitCard.tsx:133-141`. The right column holds the try-on and exists only when `renderPanel` is passed, which requires `ai.render` (`OutfitsModal.tsx:282-320`).
- "Xem chi tiết" is free and sends one try-on lookup when a panel is present (`TryOnPanel.tsx:44-50`). This is existing behaviour and unrelated to the collage.

### Recommendations
1. **One new presentational file, `src/features/outfits/OutfitCollage.tsx`** (AC1-3). Props are `{ pieces: Item[] }`. It has no state, effects, context or client props, so it cannot call a provider by construction.
2. **A pure `layerOrder(pieces)` helper** in its own `collage.ts`, or in the same file (AC2). Use `rank = { outer: 1, shoes: 2, accessory: 3 }[CATEGORY_TO_DB[category]] ?? 0` and `[...pieces].sort(...)`. The stable sort keeps top before bottom. Do not mutate `pieces`, and do not change `suggest.ts`, the piece list or the try-on input (D65, "must not change it").
3. **Placement: only the expanded card, above `.outfit-split`** (about 2 lines at `OutfitCard.tsx:133-134`, wrapped in a fragment).
   - This covers AI and rule cards, with and without `ai.render`.
   - It leaves `OutfitsModal.tsx` (the hotspot), `TryOnPanel.tsx` and `renderPanel` untouched.
   - It needs no new state or toggle, because `expanded` already gates it.
   - On desktop, the right column (`OutfitCard.tsx:140`) is the alternative for a literal side-by-side. It would need a layout change for cards without `renderPanel`, so see open question 1.
4. **Tiles** (AC1, AC3): reuse `ItemPhoto` with `alt={item.name || item.category}` and the `categoryIcons` fallback. Give the no-photo placeholder an accessible name too (`role="img"` with `aria-label`), so it is not only a decorative glyph. Either export `thumb` or `icon` from `OutfitCard` or repeat the two lines in the collage. Repeating avoids a circular import.
5. **Layout and CSS** (AC4): a small `.outfit-collage` block next to `src/index.css:3674`.
   - A two-column grid with `max-width` of about 360px, matching `.outfit-render-frame` (`index.css:3197-3202`). That keeps tiles near 180px, within thumb sharpness.
   - Use `aspect-ratio` with `object-fit: contain` so garments are not cropped. The existing `.outfit-thumb` uses `cover` (`index.css:3020-3024`).
   - Use only `var(--surface-2)`, `var(--border)` and `var(--muted)`, which gives dark mode without extra rules.
6. **Do not reuse the class names `.outfit-piece` or `.outfit-thumb`.** Tests count and query them (`OutfitsModal.test.tsx:115-116, 1125`). Use `outfit-collage-*`.
7. **Copy** (R6): any label goes in `OUTFITS_COPY.collage` (`src/features/outfits/copy.ts:6-103`), for example "Ảnh ghép". Avoid visible item names in tiles, since they are already in the list and would duplicate `getByText` matches.
8. **Tests** (R8, test plan):
   - Unit test `layerOrder` with shoes-before-outer input, a two-piece main, and a check that the input is not mutated.
   - Component test `OutfitCollage` for DOM order, a placeholder for `photo: ""`, and a fallback when loading fails. The fake loader in `src/components/ItemPhoto.test.tsx:14-30` can be reused.
   - One modal-level case: expanding a rule card shows the collage and calls no `ai.outfits.suggest` and no `render` client `render` or `image`. `fakeRender` and `renderAi` are at `OutfitsModal.test.tsx:1055-1079` and `236-247`.

### Risks
- Showing the same thumbs twice in an expanded card (collage plus piece rows) may look redundant, and it adds height at 390px, pushing the try-on button lower.
- Thumbs look soft if tiles exceed about 180x240 CSS px. A larger collage would need a `variant` prop on `ItemPhoto`, which means full-size downloads.
- Two `ItemPhoto` instances of one `src` are safe because of ref counting, but each has its own observer and failed state.
- If any existing test uses `getByAltText` or `getByRole("img")` on item names in an expanded card, the new alts could make it ambiguous. My greps of `OutfitsModal.test.tsx` showed no `getByAltText` or `getAllByRole("img")` hits.
- I ran no tests or build; this is from reading the code only.

### Open questions
1. "Beside the try-on": is stacking the collage above the split (smallest diff, recommended) acceptable, or does Ming want it in the right column, or behind its own "Ảnh ghép" button?
2. Should the collage be tappable to open an item? I recommend no, because the rows directly below already do that (`OutfitCard.tsx:32-47`).
3. Should an outfit with no photos at all still show the collage? I recommend yes, all placeholders, which matches AC3 and needs no special case.
