# F-711.1: Render storage: table and Drive files

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | M |
| Areas | db, security, architecture |
| Gate | plan-approval |
| Depends on | — |
| Needs Ming | M-57, M-59 |
| Attempts | 0 |
| Created | 2026-12-12 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/133 |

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
Waiting for Ming: plan approval (High tier) — M-59.
- 2026-12-12 — Ming: Plan approved (M-59). Cache key uses the immutable photo ids (M-60 option c; amends D59(4)).

## Handoff
### 2026-12-12 — claude — BLOCKED (plan approval)
- Agent calls: 3 (database-optimizer×1 ~47k, software-architect×1 ~48k, planner×1 default model); default models.
- Done: PR #132 had already merged (F-705 only); rebased the 5 later commits (idea spec, OQ defaults, F-711 tickets, D59, claim) onto main. Consults saved; plan READY (migration `tryon_renders` with RLS, `server/ai/renderFiles.js`, `server/ai/renders.js`, 400 KiB code cap + 1 MiB DB backstop, 5-min pending lease).
- In progress / next: Ming approves the plan (M-59) and picks A1 (photo hashes vs ids, M-60, needed before F-711.4); then `/run F-711.1` implements.
- Gotchas: High paths throughout. Follow-ups: F-711.4 adds `render` to `credit_ops.kind`; F-711.5 needs an orphan `tudo-render` cleanup; CLAUDE.md R2–R4 still describe Supabase.
### 2026-12-12 — claude — DONE
- Agent calls: 3 (implementer×1 ~79k, reviewer×1 ~61k, security-ai-generated-code-auditor×1 ~39k); default models. Attempts: 1.
- Done: plan approved (M-59), A1 answered (photo ids, M-60; D59(4) amended). Migration `tryon_renders` + RLS, `server/ai/renderFiles.js`, `server/ai/renders.js`, tests; review PASS, security PASS. PR #133.
- In progress / next: Ming merges PR #133 (deploy applies the migration). Next runnable: F-711.2.
- Gotchas: DB tests need a Postgres with scram auth (`TEST_DATABASE_URL`). Follow-ups for F-711.4 / F-711.5 listed in the PR and security-review.md.
