# F-711.6.4: Make the "Đang vẽ…" copy say how to get back to the render

| Field | Value |
|---|---|
| State | BACKLOG |
| Priority | P1 |
| Size | XS |
| Areas | ui |
| Gate | none |
| Depends on | F-711.6.3 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | — |
| PR | — |

## Goal
The generating state says "Bạn có thể đóng cửa sổ này.", but after closing there is no way back to the render
unless the user finds the same outfit with the same character again. Make the copy match what the app actually does.

## Scope reference
`docs/feature-list.md` E7 → F-711.6 ("states for generating, failed …"); follow-up of F-711.6.3 (PR #142). D59 binding.
Reported by Ming 2026-12-13 in chat.

## Scope
- Change `TRYON_COPY.generating` in `src/features/outfits/copy.ts` so it no longer suggests the window can be closed
  without losing the result. Proposed wording (Ming may change it): "Đang vẽ… thường mất khoảng 1–2 phút. Nếu đóng
  cửa sổ, ảnh vẫn được vẽ xong; mở lại đúng bộ đồ này với cùng nhân vật để xem (không tốn thêm credit)."
- Update the tests that assert this string.

## Out of scope
- A list of past renders: T-034 (which will point this copy at "Ảnh đã vẽ" once it lands).
- Keeping rule-based suggestions stable across reopen (the seed is the open time, `OutfitsModal.tsx:84`).
- Any `server/**` change.

## Acceptance criteria
- [ ] The generating copy no longer says the window can simply be closed; it says the render finishes anyway and how
      to see it (same outfit, same character, 0 credit).
- [ ] The copy lives only in `TRYON_COPY` (R6); `TryOnPanel` tests assert the new text.
- [ ] The text fits on two lines or wraps cleanly at 390px, light and dark (R9).
- [ ] Checks green.

## Technical notes
- Files: `src/features/outfits/copy.ts`, `src/features/outfits/TryOnPanel.test.tsx` (and any other test that matches the string).
- Behaviour check (no change needed): a closed panel does not abort the paid POST (F-711.6.3 A20) and the server does
  not abort the provider call on disconnect, so the render is stored; reopening the same outfit + character makes the
  lookup return `cost: 0` and the panel shows "Ảnh đã vẽ trước đó".

## Test plan
- Unit: updated `TryOnPanel.test.tsx` string assertion for the generating state.
- Manual: 390px, dark mode, generating state.

## Notes / answers from Ming
- 2026-12-13: Ming asked for both this copy fix and the "Ảnh đã vẽ" list (T-034).

## Handoff
