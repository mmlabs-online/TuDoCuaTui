# T-038: Accept only known colour ids when saving an item

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P2 |
| Size | S |
| Areas | data, security |
| Gate | plan-approval |
| Depends on | — |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-14 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/175 |

## Goal
Item writes accept any string up to 50 characters in `colors`. Outfit suggestions, the colour picker and the style rules rely on the fixed colour id list, so an unknown value is silently ignored or lost. The API should reject unknown colour ids, as it already does for other fixed lists.

## Scope reference
R6 (labels ↔ DB ids only through `src/data/mappers.ts` / `src/constants/`), `docs/data-model.md` (item colours), D62(2) and (7). This is a follow-up from the F-712.3 review.

## Scope
- `server/validate.js`: `colors` must contain only ids from the server's colour list (`COLOR_IDS`, matching `COLOR_TO_DB`). Anything else gets a 400 `invalidValue` with the field name.
- A parity test that the server list equals the client's `COLOR_TO_DB` ids.
- Check whether stored items hold values outside the list. If they do, the plan says how reads handle them (no data rewrite in this ticket).

## Out of scope
- A migration or a CHECK constraint (would need Ming's step; a later ticket if wanted).
- Rewriting existing rows.

## Acceptance criteria
- [ ] Create and update with a known colour id succeed as before.
- [ ] An unknown id, a Vietnamese label, or wrong case gets a 400 with field `colors`, and nothing is written.
- [ ] Server and client colour lists are proven equal by a test.
- [ ] Existing items with unknown values still load; editing them shows what the plan specifies.
- [ ] Checks green, including the DB tests.

## Technical notes
- Files: `server/validate.js` (around line 159, `stringArray(b.colors, "colors", 50, null)`), `server/validate.test.ts`, the server colour list used by `server/ai/outfitSuggest.js`, `src/data/mappers.ts`.
- Risk: bulk photo import and the AI photo fill also write colours. Check that they only produce known ids.

## Test plan
- Unit: validation table (known, unknown, label, case, duplicate, empty).
- DB: item create/update through the API with a bad colour → 400 and no row change.

## Notes / answers from Ming
- Plan approved (2026-12-16, batch 2026-12-16-1): Ming 2026-12-16: "duyệt hết; câu 1 A; câu 2 mặc định; cho merge T-035"; plan defaults accepted.

## Handoff

### 2026-12-17 03:37 — claude (batch 2026-12-16-1)
- Implement attempt 1. Review: PASS. Security audit: PASS.
- Checks green: format, typecheck, 3554 tests with the DB, build. The 4 regression tests fail on the old code.
- PR #175 opened. Tier is high, so the agent does not merge it.
- Stopped: Ming should run the read-only colour query (plan.md), then merge PR #175, then run `/run-batch --resume` to close the batch.
- Agent calls: implementer x1 (37k), reviewer x1 (42k), security x1 (37k).

### 2026-12-17 03:49 — claude (batch 2026-12-16-1)
- Ming merged PR #175 (squash 36cc903). State: MERGED.
