# F-711.6.2: Try-on logic (no UI)

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | M |
| Areas | ui, data |
| Gate | none |
| Depends on | F-711.6 |
| Needs Ming | M-57 |
| Attempts | 1 |
| Created | 2026-12-13 |
| Claimed by | |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/141 |

## Goal
Pure, tested try-on logic so the UI slice only wires and renders.

## Scope reference
`docs/feature-list.md` E7 → F-711; split of F-711.6 approved by Ming 2026-12-13 (defaults A1–A16 in `work/tickets/F-711.6/plan.md` → Split proposal and Assumptions). D59 binding.

## Scope
- `src/features/outfits/tryOn.ts`: `aiRenderAvailability` (checks `lookup.cost === 0` first, then `render.provider`, `render.capReached`, welcome, balance < cost) and a reducer with states idle / looking / ready / needs_notice / generating / done / failed / blocked, transitions only on tap events (A12, A13).
- `src/features/outfits/renderOpKeys.ts`: idempotency key store per intent (A7: keep on unknown outcome, new key after a definitive answer; localStorage `tu-do-render-ops`, max 10, hashes only, TTL 15 min).
- `src/features/outfits/tryOnPrefs.ts`: character choice per device with fallback (A5) and versioned notice flag `tu-do-ai-render-notice-v1` (A1).
- `src/constants/characters.ts`: labels "Nhân vật nữ" / "Nhân vật nam" (A5).

## Out of scope
- Any `server/**` change (A8: `server/ai/cutover.test.ts` stays untouched; a server-side notice flag would be a new decision, A1).
- UI, copy and CSS (F-711.6.3).

## Acceptance criteria
- [x] `aiRenderAvailability` returns the right kind for every state; a cost of 0 is tappable whatever the gates (unit tests).
- [x] The reducer only reaches `generating` from a tap or notice-accept event (unit tests).
- [x] Key store keeps the key on unknown outcomes and mints a new one after definitive answers; expiry and size cap work; blocked storage degrades to memory (unit tests).
- [x] Character choice and notice flag persist per device and fall back safely (unit tests).

## Technical notes
- No user photo reaches OpenAI until Ming meets D59(2) (a)–(d); the OpenAI shared key stays unset (A14).

## Test plan
- As listed in the acceptance criteria.

## Notes / answers from Ming

## Handoff

### 2026-12-13 — claude — DONE
- Agent calls: planner×1 opus 85k, implementer×2 opus (64k, 38k), reviewer×2 opus (85k, 38k). Consult reused from F-711.6.
- Done: attempt 1 REWORK (key store write failure could double-charge; seq on decline; lookup on done); attempt 2 PASS. PR https://github.com/mmlabs-online/TuDoCuaTui/pull/141 opened.
- In progress / next: Ming merges; then F-711.6.3 (UI).
- Gotchas: renderRoute.db.test.ts ai_busy flake hit in 3 of 4 full runs on this ticket; CI may need a re-run.
