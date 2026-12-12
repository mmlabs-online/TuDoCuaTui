# F-711.5.1: Render cost lookup and try-on credit flags

| Field | Value |
|---|---|
| State | IN_PROGRESS |
| Priority | P1 |
| Size | S |
| Areas | security, architecture, data |
| Gate | plan-approval |
| Depends on | F-711.4 |
| Needs Ming | M-57 |
| Attempts | 0 |
| Created | 2026-12-12 |
| Claimed by | claude@2026-12-12T13:00:00Z |
| PR | — |

## Goal
Let the try-on screen show, before the tap, whether a render costs 13 credits or nothing, and whether the image AI is available, without any server change in F-711.6.

## Scope reference
`docs/feature-list.md` E7 → F-711 (split of F-711.5, approved by Ming 2026-12-12, M-64); D59 (as amended). Split defined in `work/tickets/F-711.5/plan.md` → Split proposal.

## Scope
- `GET /api/ai/render?items=<uuid,…>&character=<slug>`: read-only (no slot, limiter, Idempotency-Key, Drive or provider call); parsed with the `parseRenderBody` rules.
- Response 200 `{ renderId: string|null, stale: boolean, cost: number, notShown: string[] }`; `cost` is 0 when a ready render exists or no garment is left, otherwise the `outfit_render` price constant (never a literal). 404 for a missing or foreign item; 409 `not_configured` with no character.
- One shared `resolveRender(pool, userId, itemIds, characterId)` used by both POST and GET, so the shown cost matches the server by construction.
- `GET /api/ai/credits` adds `costs.outfit_render` and an image-provider status (shared OpenAI key present, app-wide cap reached for `SHARED_IMAGE`); additive.

## Out of scope
- UI (F-711.6); serving and cleanup (F-711.5); orphan sweep (F-711.5.2).

## Acceptance criteria
- [ ] The lookup's cost equals what POST would charge for the same items and character (13 new, 0 cached or no garment) (DB test).
- [ ] The lookup makes no provider, Drive, limiter or credit call (test).
- [ ] User B gets 404 for user A's items (test).
- [ ] `/api/ai/credits` returns `costs.outfit_render === 13` and the image key/cap flags (test).

## Technical notes
- High path: `server/**` → plan approval. Touches `server/api.js` and `server/ai/renderRoute.js` (rebase if F-711.5 lands first).
- No user photo reaches OpenAI until Ming meets the F-711 preconditions; the OpenAI shared key stays unset.

## Test plan
- As listed in the acceptance criteria.

## Notes / answers from Ming
Plan approved 2026-12-12 (Ming, M-66): defaults A1–A6.

## Handoff

### 2026-12-12 — claude — BLOCKED
- Agent calls: planner×1 opus (consult reused from F-711.5).
- Done: plan READY in worktree branch `claude/f711-5-1-179707488721078`. New `server/ai/renderLookup.js` (shared `resolveRender` + `GET /api/ai/render`), `renderCost` in `renderPlan.js`, credits route adds `costs.outfit_render` + `render` object, `spend.capReached` kind fix.
- In progress / next: Ming approves the plan (M-66), then implement.
- Gotchas: rebase expected on `server/api.js` after F-711.5 (PR #137) merges; F-711.6 must relax the `cutover.test.ts` guard on `api/ai/render` in `src/`.
