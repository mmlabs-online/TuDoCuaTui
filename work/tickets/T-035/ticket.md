# T-035: Make the black colour swatch visible in dark mode

| Field | Value |
|---|---|
| State | IN_PROGRESS |
| Priority | P3 |
| Size | XS |
| Areas | ui |
| Gate | none |
| Depends on | F-712.3 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-14 |
| Claimed by | claude@2026-12-16T02:32:38Z |
| PR | — |

## Goal
In dark mode the "Đen" swatch in the outfit colour picker almost disappears against the dark chip. The user should be able to see every colour they pick.

## Scope reference
F-712 in `docs/feature-list.md` (dominant colour picker); D62(7). R9 (works at 390px and in dark mode). This is a follow-up from the F-712.3 review (cosmetic nit).

## Scope
- Swatch border in dark mode for `.outfit-color-swatch` (`src/index.css`), so dark colours keep a visible outline.
- If other screens draw colour dots with the same weak border (item editor, filters), they get the same fix in the same rule. Otherwise list them as follow-ups.

## Out of scope
- Changing the colour values themselves (`colorMap`), or the chip layout.

## Acceptance criteria
- [ ] At 390px in dark mode, the "Đen" swatch has a clearly visible outline against the chip background, in both checked and unchecked states.
- [ ] Light mode looks the same as before (no visual change), or only as described in the plan.
- [ ] Checks green.

## Technical notes
- Files: `src/index.css` (`.outfit-color-swatch`, around line 3133), `src/features/outfits/ColorPicker.tsx`.
- jsdom cannot see CSS: record a one-off Playwright check (390×844, light and dark) in impl-log.

## Test plan
- Unit: none (CSS only).
- Manual: Playwright screenshots of the picker at 390px, light and dark, with "Đen" unchecked and checked.

## Notes / answers from Ming
- Plan approved (2026-12-16, batch 2026-12-16-1): Ming 2026-12-16: "duyệt hết; câu 1 A; câu 2 mặc định; cho merge T-035"; plan defaults accepted.
- Merge approved (2026-12-16, batch 2026-12-16-1).

## Handoff
