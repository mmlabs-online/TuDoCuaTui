# Consult: ux-architect, F-712.3 (dominant colour picker)

## Findings (read-only; OutfitsModal.tsx, wardrobe.ts, index.css ~3078-3121, copy.ts:38)
- The occasion picker is a `<fieldset class="outfit-occasion">` with radio-in-label pills (`.outfit-occasion-chip`: 44px min-height, hidden input, `:has(input:checked)` and `:has(input:focus-visible)` styling); the character picker reuses the classes. The AI control is a `role="switch"` checkbox ("Gợi ý bằng AI" + cost) after the occasion fieldset. The AI call is made only from the `aiRequest` effect. aiKey = poolKey|season|weather|occasion, so a stale AI result shows the "stale" note and a re-run button. Colours must join this key.
- `colorMap` values are hex strings, except "Hoạ tiết" (gradient). `Editor.tsx:411` and `ItemCard.tsx:48` already render swatches as `<i style={{background: colorMap[c]}}/>`. "Trắng" (#fff) and "Kem" are invisible on a light surface without a border; "Đen" and "Navy" are invisible in dark mode, so the swatch needs a 1px `--border` or a currentColor-ish ring.
- No colour picker component exists. `colors` (wardrobe.ts) is the full ordered list. The "present in wardrobe" filter should come from `items` (active, outfit-category, same eligibility as candidatePool), keeping `colors` order.

## Recommendations
1. **Placement:** a second fieldset directly below the occasion fieldset, above the AI switch; legend "Màu chủ đạo"; not in the same row. At 390px, 15 colours + "Tự do" wrap; compact chips (swatch + label, ~36-44px high, keep a 44px tap target). Wrapped row, no scroller.
2. **Flow:** colour is a preference like occasion and only takes effect on the next AI tap; the rule-based list updates live. The AI switch stays the only trigger; changing colours must NOT call the AI. Add colours (sorted) to aiKey so the "stale + re-run" note appears; order-insensitive, matching the server cache rule.
3. **Default "Tự do":** first chip, like `COPY.occasion.any`; checked when none are selected; tapping it clears all; tapping a colour deselects it implicitly; never selected together with colours.
4. **Semantics:** checkboxes (multi-select) in the fieldset with the same visually-hidden-input pattern (native keyboard and focus-visible; no `aria-pressed` needed; add it if buttons are used). Reuse `.outfit-occasion-chip` + a `.outfit-color-chip` modifier and a swatch `<i aria-hidden>` before the visible label (colour never the only cue). Selected state: bold + border, optionally "✓" or a thicker ring; `--green-ink` border (passes in both themes).
5. **Limit of 3:** at 3, `disabled` on unselected checkboxes, dimmed. Visible hint "Chọn tối đa 3 màu" → "Đã chọn 3/3 màu" when full, in a `role="status"` / `aria-live="polite"` element. Deselecting re-enables. Never ignore taps silently.
6. **Only colours present:** filter `colors` by active, outfit-category items; drop "Hoạ tiết" explicitly. If a selected colour disappears, prune it with a derived filter and don't send it. Hide the fieldset when there are 0 colours.
7. **Swatch:** `colorMap[c]` inline; `1px solid var(--border)` + inset ring; 16-18px circle; no gradient needed.
8. **Result reason:** the AI reason (`o.reason`, `.outfit-reason`) carries "colour not included" per the server prompt. For rule-based results (`outfit.reasons`), add a reason chip when an outfit includes a selected colour, and one note line (like `fallbackNote`) when none does, e.g. "Chưa có phối đồ nào có màu bạn chọn, đây là gợi ý gần nhất.", near `outfit-fallback-note`.
9. **R9:** `flex-wrap`, `gap: 6px`, `min-width: 0`, no overflow at 390px. Verify 15 colours with 3 selected, dark mode, white/black swatch visibility.
10. **R6 copy** in `src/features/outfits/copy.ts` (e.g. `COPY.colors`): legend "Màu chủ đạo"; any "Tự do"; hint "Chọn tối đa 3 màu"; full "Đã chọn 3/3 màu, bỏ bớt để chọn màu khác"; chip label = colour name; rule reason chip "Có màu bạn chọn"; no-match note "Chưa có bộ nào có màu bạn chọn, đây là gợi ý gần nhất". Server prompt reason phrasing: "Chưa tìm được bộ có màu X nên chọn bộ hợp nhất".

## Risks
- `OutfitsModal.tsx` is a hotspot (F-711.6.x): extract a small `ColorPicker` component (own file in `src/features/outfits/`) and a pure `colorOptions(items)` helper for easy merges and pure tests (limits, filter, "Hoạ tiết" exclusion).
- Forgetting colours in `aiKey` shows stale results as current; forgetting them in the body means no effect. Test both.
- Disabled chips at the limit confuse without the visible hint.
- `colors` includes "Hoạ tiết": make the exclusion explicit and tested.
- Many chips at 390px can push the AI switch below the fold; keep chips compact.

## Open questions
- Persist the selection between openings (like `weatherPlace`)? Default: session-only.
- Rule-based list reorders live on change? Assume yes; shuffle seed/avoid unchanged.
- "No outfit has the colour" note for rule-based results too, or only in the AI reason? Recommended: both.
