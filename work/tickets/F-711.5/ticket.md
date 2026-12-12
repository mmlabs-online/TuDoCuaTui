# F-711.5: Serve renders and clean them up

| Field | Value |
|---|---|
| State | PLANNING |
| Priority | P1 |
| Size | M |
| Areas | security, architecture |
| Gate | plan-approval |
| Depends on | F-711.4 |
| Needs Ming | M-57 |
| Attempts | 0 |
| Created | 2026-12-12 |
| Claimed by | claude@2026-12-12T23:00:00Z |
| PR | — |

## Goal
Show a user their own renders and remove renders that point to deleted items or photos, so nothing outlives its source.

## Scope reference
`docs/feature-list.md` E7 → "AI stylist (F-705 to F-711)" overview and F-711 (split F-711.5); OQ-17 to OQ-22 (answered with defaults by Ming 2026-12-12). Draft decision replacing D58: `work/tickets/F-705/draft-decision-M57.md` (becomes binding once Ming records it, M-57). Applies: D32 (RLS), D48 (no server image dependency), D52 (shared key), D53 (credits, cap, price table), D54/D56 (AI data handling and notice). Evidence: `work/tickets/F-705/result.md`, `security-review.md`.

## Scope
- Authenticated `GET` for render bytes: owner check, fixed content type, `nosniff`, same pattern as the photo route.
- Delete renders whose key contains a removed item or photo (row first, Drive best effort, orphan sweep for render-tagged files without a row).
- Account deletion (F-104) removes renders.
- Photo-sweep exclusion test: `server/photo-sweep.js` leaves render files alone.

## Out of scope
- Per-user render cap / LRU (not decided; note as follow-up if needed).

## Acceptance criteria
- [ ] A user cannot read another user's render (test).
- [ ] Deleting an item or a photo deletes the renders that used it (test).
- [ ] Account deletion removes render rows and files (test).
- [ ] `server/photo-sweep.js` does not delete render-tagged files (test).
- [ ] Responses carry a fixed image content type and `X-Content-Type-Options: nosniff`.

## Technical notes
- High path: `server/**` → plan approval. Hotspots: photo delete path, account deletion (F-104), `server/photo-sweep.js`, `server/drive.js`.
- No user photo reaches OpenAI until Ming meets the F-711 preconditions (terms and retention checked, console cap, live price, M-58). Tickets may merge before that; the OpenAI shared key stays unset.

## Test plan
- API/DB tests as listed in the AC.

## Notes / answers from Ming

## Handoff
