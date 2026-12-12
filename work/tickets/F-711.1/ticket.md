# F-711.1: Render storage: table and Drive files

| Field | Value |
|---|---|
| State | PLANNING |
| Priority | P1 |
| Size | M |
| Areas | db, security, architecture |
| Gate | plan-approval |
| Depends on | — |
| Needs Ming | M-57 |
| Attempts | 0 |
| Created | 2026-12-12 |
| Claimed by | claude@2026-12-12T09:00:00Z |
| PR | — |

## Goal
Store each user's try-on renders with their cache key, so a repeated view costs nothing and renders never mix between users.

## Scope reference
`docs/feature-list.md` E7 → "AI stylist (F-705 to F-711)" overview and F-711 (split F-711.1); OQ-17 to OQ-22 (answered with defaults by Ming 2026-12-12). Draft decision replacing D58: `work/tickets/F-705/draft-decision-M57.md` (becomes binding once Ming records it, M-57). Applies: D32 (RLS), D48 (no server image dependency), D52 (shared key), D53 (credits, cap, price table), D54/D56 (AI data handling and notice). Evidence: `work/tickets/F-705/result.md`, `security-review.md`.

## Scope
- New migration (`db/migrations/`) with a per-user render table: cache key, state (pending/ready), Drive file id, the garment photo ids, character reference id, style version, model, bytes, timestamps; unique per user + cache key; D32 `owner_only` RLS in the same migration.
- Drive write/read helpers for render files under their own tag (e.g. `app=tudo-render`) in the user's folder, outside `item_photos` quotas.
- Repo/data-access functions the render route (F-711.4) will use.

## Out of scope
- The provider call (F-711.2), the route (F-711.4), serving and deletion cascade (F-711.5), UI.
- Applying the migration to production (Ming's step).

## Acceptance criteria
- [ ] Migration creates the render table with RLS enabled and an owner-only policy in the same file; no applied migration is edited (R2/D32).
- [ ] A user cannot read or write another user's render rows (DB test).
- [ ] `(user, cache_key)` is unique; a second insert for the same key is rejected or returns the existing row (DB test).
- [ ] Render files are written with the render tag and are not counted in `item_photos` quotas (test).
- [ ] Stored size bound is enforced on write (reject over the plan's limit, target ≤ about 400 KB).

## Technical notes
- High path: `db/migrations/**`, `server/**` → plan approval.
- Columns follow the consult in `docs/feature-list.md` F-711 and the F-705 architecture consult (in the /idea run); the planner fixes the exact schema.
- Hotspot: `server/drive.js` (photo sweep matches `app=tudo` exactly; the sweep-exclusion test is in F-711.5).
- No user photo reaches OpenAI until Ming meets the F-711 preconditions (terms and retention checked, console cap, live price, M-58). Tickets may merge before that; the OpenAI shared key stays unset.

## Test plan
- DB tests: RLS isolation, unique key, size bound.
- Unit: tag/quota helpers.

## Notes / answers from Ming

## Handoff
