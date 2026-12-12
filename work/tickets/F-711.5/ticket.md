# F-711.5: Serve renders and clean them up

| Field | Value |
|---|---|
| State | IN_PROGRESS |
| Priority | P1 |
| Size | M |
| Areas | security, architecture |
| Gate | plan-approval |
| Depends on | F-711.4 |
| Needs Ming | M-57, M-64 |
| Attempts | 0 |
| Created | 2026-12-12 |
| Claimed by | claude@2026-12-13T00:00:00Z |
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
Waiting for Ming: plan approval (High tier) — M-64.
- 2026-12-12 — Ming: Plan approved (M-64), with defaults A1–A7, including the split: F-711.5.1 and F-711.5.2 created; F-711.6 now depends on F-711.5 and F-711.5.1.

## Handoff
### 2026-12-12 — claude — BLOCKED (plan approval)
- Agent calls: 2 (software-architect×1 ~90k, planner×1); default models.
- Done: PR #136 merged; new branch `claude/f711-5-179707295715255` from main; board F-711.4 MERGED. Consult saved. Plan READY: `GET /api/renders/:id` (`renderServe.js`), cascade on item delete, photo delete and photo replace, `completeRender` photo fence, `deleteAllRendersOn`, photo-sweep exclusion test; no migration.
- In progress / next: Ming approves the plan, A1–A7 and the split (M-64): new F-711.5.1 (render cost lookup + credit flags) and F-711.5.2 (render orphan sweep + policy migration); F-711.6 then depends on F-711.5 and F-711.5.1.
- Gotchas: scope conflicts flagged (AC3 at helper level because F-104 does not exist on the server; photo replace added under D59(4); lookup moved to F-711.5.1). renders.db.test.ts needs seeded photos for the new fence.
