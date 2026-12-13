# F-1201.1: AI settings store and API

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | M |
| Areas | security, db, architecture |
| Gate | plan-approval |
| Depends on | F-1200, F-1202 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/150 |

## Goal
Let admins change credit prices, the monthly spend cap and the try-on switch without a release.

## Scope reference
`docs/feature-list.md` E12 → F-1201.1; D53, D59(5), D61 (OQ-24, OQ-25, OQ-28, OQ-35, OQ-36).

## Scope
- One app-wide settings row (new migration, narrow access path) with price per action, monthly cap and try-on switch; defaults equal today's constants.
- Admin `GET`/`PUT`; raising the cap is owner-only (OQ-36).
- Reserve, spend and render paths read the settings with a short TTL; DB read failure fails closed.

## Out of scope
- Provider/model switching (OQ-24).
- Editing the model price table.
- The settings screen (F-1201.2).

## Acceptance criteria
- [ ] Non-admins get 403; raising the cap as a non-owner admin gets 403 (tests).
- [ ] A price change applies to reservations made after it; an open reservation commits or refunds at its reserved amount (DB test).
- [ ] Try-on off: the render route answers a distinct error with no provider call and no reservation; existing renders stay viewable at 0 credits; photo fill and suggestions unaffected (tests).
- [ ] The cap is between $0 and the $20 hard ceiling in server config; prices are whole numbers 0–100 (tests); lowering the cap below this month's spend turns AI off at once.
- [ ] `GET /api/ai/credits` reflects new prices and try-on state within the TTL (test).
- [ ] Every change writes an audit entry with old and new values (test).

## Technical notes
- Files / notes: `server/ai/creditMath.js` (`CREDIT_PRICES`), `server/ai/spendPrices.js` (`MONTHLY_CAP_MICRO_USD`), render route, credits route, `server/db.js`. Unpriced models stay refused (D53).
- Privacy boundary of E12 applies (no photo, render or item contents in admin responses).

## Test plan
- Unit/DB: one test per acceptance criterion above.
- Manual: admin screen at 390px and dark mode where UI changes.

## Notes / answers from Ming
Plan approved (2026-12-13, batch 2026-12-13-1). Ming: "duyệt hết, 7 câu theo mặc định, cho merge F-1201.3" — batch questions 1–7 answered with their defaults (see work/batches/2026-12-13-1.md).
Split approved (batch Q2): this ticket is plan slice a (config store + wiring); the admin GET/PUT API (slice b) is F-1201.4. Price 0 = free, still draws (Q5); sticker price not editable (Q6).
Scope defaults confirmed by Ming 2026-12-13 (D60, D61).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from E12 after PR #143 merged.

### 2026-12-13 — claude — DONE
- Agent calls: 6 (database-optimizer×1 opus 46k, software-architect×1 opus 44k, planner×1 opus 177k, implementer×1 opus 159k, reviewer×1 opus 81k, security-auditor×1 opus 51k).
- Done: slice a (ai_config store, fail-closed cached reader, wiring of prices/cap/try-on switch); review PASS; security PASS. PR #150 (high). Added M-73 (apply migration).
- In progress / next: Ming merges PR #150; then F-1201.4 (admin API) in the next batch.
- Gotchas: F-1201.4 must add `ai-config-admin` to `ADMIN_AUDIT_WRITERS`, alter the audit insert policy, call `aiConfig.invalidate()` after PUT.
