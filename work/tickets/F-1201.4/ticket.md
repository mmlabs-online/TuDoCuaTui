# F-1201.4: AI config admin API

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | S |
| Areas | security, architecture |
| Gate | plan-approval |
| Depends on | F-1201.1 |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-13 |
| Claimed by | |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/156 |

## Goal
Let admins read and change the AI config (prices, cap, try-on switch) through an admin API with audit.

## Scope reference
`docs/feature-list.md` E12 → F-1201.1; D61 (OQ-25, OQ-35, OQ-36); split of F-1201.1 approved in batch 2026-12-13-1 (Q2). Contract and outline: `work/tickets/F-1201.1/plan.md` (slice b).

## Scope
- `GET /api/admin/ai-config` returning `AiConfigView` and `PUT /api/admin/ai-config` (full replace) as fixed in the F-1201.1 plan.
- Owner-only cap raise checked against the stored value in the same transaction.
- Audit `ai_config.updated` with old and new values in the same transaction (F-1202).

## Out of scope
- Anything not listed above (R7).

## Acceptance criteria
- [ ] Non-admins get 403; an admin who is not the owner raising the cap gets 403, lowering is allowed (tests).
- [ ] Invalid bodies get 400 `invalid_input` with the planned `field` and `reason` (tests).
- [ ] A successful PUT invalidates the config cache and writes one audit row only when a value changed (tests).
- [ ] Prices 0–100 and cap 0..$20 ceiling enforced (tests).

## Technical notes
- High path `server/**`; maintenance value `ai-config-admin` added to `ADMIN_AUDIT_WRITERS` with `alter policy` per the F-1202 plan.
- Privacy boundary of E12 applies.

## Test plan
- One test per acceptance criterion.

## Notes / answers from Ming
Plan approved (2026-12-13, batch 2026-12-13-2). Ming: "duyệt hết, 3 câu theo mặc định, cho merge F-1202.2, F-1201.5, F-1201.2" — batch questions 1–3 answered with their defaults (see work/batches/2026-12-13-2.md).
Created from batch 2026-12-13-1 (Ming approved the split / follow-up with the defaults, 2026-12-13).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from batch 2026-12-13-1.

### 2026-12-13 — claude — DONE
- Agent calls: 8 (consult×1, planner×1, implementer×3 opus 90k/29k/27k, reviewer×3 opus 62k/30k/28k, security×2 59k/26k; batch 2026-12-13-2).
- Done: admin AI-config API, migration, audit; PR #156. Reviewer REWORK (test-only, cache invalidation unasserted) → PASS attempt 2; attempt 3 merged main and renamed the migration to `20261213180000_ai_config_audit.sql` (F-712.2 took `20261213170000`).
- In progress / next: Ming merges #156 (High), then M-77 (apply migration). F-1201.2 builds after merge.
- Gotchas: migrator keys migrations by version, so equal timestamps across parallel branches clash; migrator test count is hard-coded (24).

### 2026-12-13 — claude — MERGED
- Merged by Ming.
