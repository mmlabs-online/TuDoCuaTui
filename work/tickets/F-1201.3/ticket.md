# F-1201.3: Characters admin screen

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | S |
| Areas | ui, ux |
| Gate | none |
| Depends on | F-1200 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/149 |

## Goal
Let admins see both try-on characters and generate or regenerate their reference render from the admin screen.

## Scope reference
`docs/feature-list.md` E12 → F-1201.3, F-711.3; D59(9), D61.

## Scope
- List both characters with reference state, style version and date.
- Generate/regenerate via the existing F-711.3 routes, showing the provider cost before the tap and that old renders stay until users redraw.

## Out of scope
- Editing character descriptions or adding characters (D59(9)).
- Uploading any image.

## Acceptance criteria
- [ ] The screen lists both characters with state, style version and date (test).
- [ ] Generate/regenerate calls the existing route through `src/data/aiAdmin.ts` after a confirmation that shows the cost (test).
- [ ] No image upload control exists.
- [ ] Vietnamese copy in one place (R6); 390px and dark mode (R9).

## Technical notes
- Files / notes: Uses `/api/admin/characters` and `/api/admin/characters/:id/generate`.
- Privacy boundary of E12 applies (no photo, render or item contents in admin responses).

## Test plan
- Unit/DB: one test per acceptance criterion above.
- Manual: admin screen at 390px and dark mode where UI changes.

## Notes / answers from Ming
Plan approved (2026-12-13, batch 2026-12-13-1). Ming: "duyệt hết, 7 câu theo mặc định, cho merge F-1201.3" — batch questions 1–7 answered with their defaults (see work/batches/2026-12-13-1.md).
Merge approved (2026-12-13, batch 2026-12-13-1).
Scope defaults confirmed by Ming 2026-12-13 (D60, D61).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from E12 after PR #143 merged.

### 2026-12-13 — claude — DONE
- Agent calls: 3 (planner×1 sonnet 61k, implementer×1 opus 59k, reviewer×1 opus 44k).
- Done: built in parallel with F-1201.1 (depends only on merged F-1200); review PASS; PR #149 (medium; merge approved by Ming in the batch round).
- In progress / next: CI, then agent squash-merge under the batch merge rule.
- Gotchas: BUG-018 flake may fail CI's renderRoute.db test; re-run failed jobs if so.
- 2026-12-13 — claude — MERGED by agent (batch 2026-12-13-1 merge rule: medium, Merge approved by Ming, review PASS, CI green after re-running the BUG-018 flake). Checks on updated main: typecheck, format, build pass; tests 3089/3090, the one failure is the known TryOnPanel "slow note" timing flake (33/33 on two re-runs).
