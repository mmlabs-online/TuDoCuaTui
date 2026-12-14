# F-1201.5: Try-on screen off state

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | S |
| Areas | ui, data |
| Gate | none |
| Depends on | F-1201.1 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/153 |

## Goal
When an admin turns try-on off, the try-on screen says so instead of failing on tap.

## Scope reference
`docs/feature-list.md` E12 → F-1201.1 AC (try-on off shows an "off" state); D61 (OQ-28); follow-up approved in batch 2026-12-13-1 (Q4).

## Scope
- Read `render.enabled` from `GET /api/ai/credits`.
- Handle `409 tryon_off` as a blocking render code.
- An "off" state in the try-on panel; existing renders stay viewable.

## Out of scope
- Anything not listed above (R7).

## Acceptance criteria
- [ ] With `render.enabled: false` the draw button is replaced by a Vietnamese "off" message (test).
- [ ] A `409 tryon_off` answer shows the same state (test).
- [ ] Existing renders still display (test).
- [ ] 390px and dark mode (R9).

## Technical notes
- Files: `src/data/aiCredits.ts`, `src/features/outfits/tryOn.ts` (`BLOCKING_RENDER_CODES`), `TryOnPanel.tsx`, copy; see F-1201.2 plan A6.
- Privacy boundary of E12 applies.

## Test plan
- One test per acceptance criterion.

## Notes / answers from Ming
Plan approved (2026-12-13, batch 2026-12-13-2). Ming: "duyệt hết, 3 câu theo mặc định, cho merge F-1202.2, F-1201.5, F-1201.2" — batch questions 1–3 answered with their defaults (see work/batches/2026-12-13-2.md).
Merge approved (2026-12-13, batch 2026-12-13-2).
Created from batch 2026-12-13-1 (Ming approved the split / follow-up with the defaults, 2026-12-13).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from batch 2026-12-13-1.

### 2026-12-13 — claude — DONE
- Agent calls: 4 (planner×1, implementer×1 opus 44k, reviewer×1 opus 41k; batch 2026-12-13-2).
- Done: client off state for try-on (`render.enabled`, `tryon_off`), PR #153. Reviewer PASS attempt 1.
- In progress / next: CI, then agent merge (approved in batch).
- Gotchas: the 409 test presets `AI_RENDER_NOTICE_KEY` so the first-use consent dialog does not block it.

### 2026-12-13 — claude — MERGED
- Merged by Ming.
