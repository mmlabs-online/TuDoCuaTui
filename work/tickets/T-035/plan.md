Status: READY

# Plan — T-035: Make the black colour swatch visible in dark mode

## Scope summary
Ticket scope: "Swatch border in dark mode for `.outfit-color-swatch` (`src/index.css`), so dark colours keep a visible outline. If other screens draw colour dots with the same weak border (item editor, filters), they get the same fix in the same rule. Otherwise list them as follow-ups." Out of scope: "Changing the colour values themselves (`colorMap`), or the chip layout." R9: works at 390px and in dark mode. Fast lane, Gate none, no High path.

Findings from the code:
- `.outfit-color-swatch` (`src/index.css:3123-3129`) uses `border: 1px solid var(--border)`. In dark the active `--border` is `#34483f` (`src/index.css:1381`) against a chip on `--surface` `#1c2a24`, and "Đen" is `#242321` (`src/constants/wardrobe.ts:17`). Border, fill and chip are all near-identical dark greens or greys, so the swatch vanishes.
- Same weak border elsewhere (item editor and item card), both `rgba(0,0,0,.14-.15)`, which is invisible on a dark surface:
  - `.choice-chips i` (`src/index.css:700-705`), used by the item editor colour chips (`src/features/items/Editor.tsx:416`, inside `.choice-chips.colors`).
  - `.dots i` (`src/index.css:474-480`, size override at 1878), used by item cards (`src/features/items/ItemCard.tsx:46-48`).
- Filters: `.categories button i` (`src/index.css:1771`) is a category marker, not a colour dot; not touched.
- Dark mode is the `.dark` class on an ancestor (`src/index.css:1374`), not a media query.

Decision: the ticket scope explicitly allows the editor and item card dots, so they are included, in one grouped dark rule. Light mode is unchanged because every rule is `.dark`-scoped.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | At 390px in dark mode, the "Đen" swatch has a clearly visible outline against the chip background, checked and unchecked | Playwright one-off (see Tests): screenshots in impl-log; reviewer looks at them and confirms the computed `border-color` of the swatch in dark differs clearly from the chip background (contrast of at least 3:1 against `--surface`) |
| 2 | Light mode looks the same as before | Playwright light screenshots plus computed `border` of `.outfit-color-swatch`, `.choice-chips i`, `.dots i` unchanged vs `main`; diff shows only `.dark`-scoped additions |
| 3 | Checks green | `pnpm typecheck`, `pnpm format:check`, `pnpm test`, `pnpm build` |

## Ming verification after merge
Glance at the outfit colour picker, item editor colours and item cards on a real phone in dark mode.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/index.css` | Add after `.outfit-color-swatch` (around line 3129): `.dark .outfit-color-swatch, .dark .choice-chips i, .dots i` dark variant `border-color: color-mix(in srgb, var(--text) 45%, transparent)` (or a fixed `rgba(255, 248, 235, 0.55)` if color-mix is not already used in the file; pick whichever gives at least 3:1 against `#1c2a24`/`--surface-2`). Write as `.dark .dots i`, not bare `.dots i`. Since `.dots i` is declared twice (474, 1878) and `.choice-chips i` at 700, put the new `.dark` rules at the end of the colour-swatch block (higher specificity via `.dark` wins regardless of order). | The fix itself | No |
| `src/features/outfits/ColorPicker.tsx` | No change expected (listed in ticket notes). Do not edit unless the CSS cannot be done alone; record why. | Ticket technical note | No |
| `work/tickets/T-035/impl-log.md` | Playwright results (written by the implementer) | Process | No |

## Data model / migration
None.

## API contract
None.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| None (jsdom cannot see CSS; R8 pure-logic tests do not apply, no logic changes) | n/a |
| One-off Playwright script (kept in the scratchpad, NOT committed). Viewport 390×844. Run against `pnpm dev`. Open the outfit page with the colour picker. For light and for dark (`.dark` class on the root, via the app's theme toggle): screenshot the picker with "Đen" unchecked, then checked. Also screenshot the item editor colours and an item card with a Đen dot in dark. Record in impl-log: screenshot paths, and `getComputedStyle(swatch).borderColor` plus chip background for each of the 4 picker states. | Criteria 1 and 2 |

If the picker cannot be reached without the Node API (R1: no demo mode), use `pnpm dev` with the dev token proxy; if that is unavailable, mount the same markup in a static HTML page that loads the built `src/index.css` and state this in impl-log.

## Approach
1. Add the `.dark`-scoped border-color rule in `src/index.css` next to `.outfit-color-swatch`. Keep the 1px width and size, so the chip layout is unchanged.
2. Run the Playwright check and write the results into impl-log.
3. Run all checks (`pnpm format:check` applies to the CSS).
R6/R9: no copy change; mobile-first and dark mode verified at 390px. R7: nothing outside the file list.

## Specialist input used
None.

## Assumptions
- Applying the fix to the item editor dots and item card dots is within scope ("same rule").
- Hotspot: `src/index.css` is a large shared file; other open tickets may edit it. Expect a possible rebase, but this change is a small isolated insertion.

## Blocking questions
None.

## Split proposal
None.
