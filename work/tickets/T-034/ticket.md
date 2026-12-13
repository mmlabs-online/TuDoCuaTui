# T-034: "Ảnh đã vẽ" — list and reopen your own try-on renders

| Field | Value |
|---|---|
| State | BACKLOG |
| Priority | P1 |
| Size | M |
| Areas | ui, ux, data, security |
| Gate | plan-approval |
| Depends on | F-711.6.3, F-711.6.4 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | — |
| PR | — |

## Goal
Let a user see every try-on render they have already paid for, and open one again, without having to find the same
suggested outfit and character a second time.

## Scope reference
**Not in `docs/feature-list.md` yet** (new scope; requested by Ming 2026-12-13 in chat: "cả hai, tạo ticket đi").
Closest section: E7 → F-711 (F-711.5 "authenticated render read", F-711.6 try-on screen). D59 (4) (renders are per
user, never shared, stored in the user's Drive folder) and D34 (images behind the Identity bearer) apply.
The feature list should get a line for this under F-711 before or with the plan (planner flags it; Ming confirms).

## Scope
- Server: an owner-scoped list of the caller's **ready** renders, newest first (for example `GET /api/renders`),
  under RLS, returning per render only what the screen needs: render id, character id, created/ready time, and the
  item ids/names of the outfit (from `photo_ids` → `item_photos` → `items`). No Drive id, cache key or model.
  Bounded page size.
- Client: `WardrobeRepo`/render client method for the list (R1), and a "Ảnh đã vẽ" view reachable from
  "Hôm nay mặc gì?" (exact entry point from the UX consult) that shows the renders as thumbnails through the existing
  `GET /api/renders/:id` blob-URL path; tapping one opens it full size with the outfit's item names and character.
- Once the list exists, `TRYON_COPY.generating` (F-711.6.4) points to "Ảnh đã vẽ".

## Out of scope
- Deleting a render by hand, sharing, downloading or regenerating from the list (redraw stays in the try-on panel).
- Pending renders as a live progress list beyond a simple "Đang vẽ…" placeholder (see AC; drop if the plan finds it costly).
- Making rule-based suggestions stable across reopen.
- Admin view of other users' renders.

## Acceptance criteria
- [ ] The list returns only the caller's own ready renders (another user's render never appears; DB/RLS test), newest
      first, bounded in size, and leaks no Drive id, cache key or model name.
- [ ] Opening "Ảnh đã vẽ" makes no provider call and costs 0 credits; viewing a render uses `GET /api/renders/:id`
      with the bearer token (blob URL revoked on unmount).
- [ ] Each entry shows the character and the outfit's item names (a render whose item or photo was deleted is already
      gone, F-711.5); an empty list shows a Vietnamese empty state.
- [ ] A render drawn after the user closed the try-on panel shows up in the list once it is ready.
- [ ] The generating copy tells the user the result will be in "Ảnh đã vẽ".
- [ ] Works at 390px and in dark mode (R9); copy in the feature's copy module (R6); no `fetch` in components (R1);
      unit tests for the new repo method and any pure mapping (R8).

## Technical notes
- Files (likely): `server/ai/renderServe.js` or a new route file, `server/README.md`, `src/data/` render client,
  `src/features/outfits/` (new view + copy), `OutfitsModal.tsx` entry point (hotspot: also edited by F-711.6.3/.4).
- High path (`server/**`) → plan approval. Probably no migration (the `tryon_renders` table already has
  `user_id`, `photo_ids`, `character_ref_id`, `ready_at`); if the planner needs an index or column, that is a
  migration and stays High.
- Stale renders (old character version) stay in the list until a redraw replaces them (OQ-22).
- Usable for real only after the D59 (2) preconditions and characters exist; before that the list is empty.

## Test plan
- Unit: render client list method; mapping to view rows; view states (loading, empty, error with retry, list).
- DB: list is owner-only under RLS, excludes pending rows, newest first, page bound.
- Manual: 390px, dark mode; draw a render, close the panel, open "Ảnh đã vẽ" after it is ready.

## Notes / answers from Ming
- 2026-12-13: Ming asked for both this list and the copy fix (F-711.6.4).

## Handoff
