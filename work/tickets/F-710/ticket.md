# F-710: Real-photo outfit collage (fallback)

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P2 |
| Size | M |
| Milestone | M4 |
| Epic | E7 — AI |
| Areas | ui, ux, data |
| Gate | none |
| Depends on | F-705 |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-11-22 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/177 |

## Goal
Show a suggested outfit as a collage of the user's own item photos in the same layer order, at no AI cost.

## Scope reference
`docs/feature-list.md` E7 → F-710 ("Real-photo outfit collage (fallback)"); dependency line "F-705 fail → F-710 (F-708 and F-709 cancelled)". D34 (photos behind the Identity bearer). Architecture consult: `docs/ai-stylist-notes.md` (refs as of commit `41ee069`) (advice, not decisions).

## Scope
- Collage view from a suggested outfit using the existing authenticated photo path, in layer order main → outer → shoes → accessory.
- Placeholder for items with no photo.

## Out of scope
- Any provider call or credit charge; stickers and avatars (F-708, F-709).

## Acceptance criteria
- [x] The collage uses the existing authenticated photo path and makes no provider call (0 credits).
- [x] Items appear in the layer order main → outer → shoes → accessory.
- [x] An item with no photo shows a placeholder.
- [x] Works at 390px and in dark mode (R9; one-off Playwright check, D42); Vietnamese copy stays in one place per feature (R6).
- [x] All checks pass (format, typecheck, test, build).

## Technical notes
- Activated by D65 (2026-12-29). The old condition "runnable only if F-705 fails" no longer applies.
- P2. Hotspot: `OutfitsModal.tsx`.

## Test plan
- Unit: layer order, placeholder, no AI client call.
- Manual: one-off Playwright check at 390px/dark.

## Notes / answers from Ming
- 2026-12-29: Ming chose "Chỉ F-710" when asked about group 11 (stickers, chibi, collage): activate F-710 (D65). F-708 and F-709 stay retired (D59). The collage sits beside the merged F-711 try-on ("Xem trên nhân vật") and must not change it.

## Handoff

### 2026-12-29 — claude — DONE
- Agent calls: 5, about 381k tokens in total (frontend-developer 79k, ux-architect 75k, planner 92k, implementer 78k, reviewer 57k; input/output split not reported)
- Done: "Danh sách | Ảnh ghép" switch and collage in the expanded outfit card; review PASS on attempt 1; D65 recorded.
- In progress / next: Ming confirms A1–A5 and merges the PR, then checks the collage on a real phone.
- Gotchas: worked on the session's designated branch, not `ticket/F-710`. Rule-based cards list shoes before outer; the collage sorts its own copy.
