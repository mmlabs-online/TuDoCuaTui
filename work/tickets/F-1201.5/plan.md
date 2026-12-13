Status: READY

# Plan — F-1201.5: Try-on screen off state

## Scope summary
Ticket scope (`work/tickets/F-1201.5/ticket.md`):
- "Read `render.enabled` from `GET /api/ai/credits`."
- "Handle `409 tryon_off` as a blocking render code."
- "An "off" state in the try-on panel; existing renders stay viewable."
- Goal: "When an admin turns try-on off, the try-on screen says so instead of failing on tap."
- Scope reference: `docs/feature-list.md` E12 F-1201.1 AC (try-on off shows an "off" state); D61 (OQ-28); batch 2026-12-13-1 follow-up (Q4).

Already on main (F-1201.1): `server/ai/creditsRoute.js:46-50` sends `render.enabled`; `server/ai/renderRoute.js:128` and `server/ai/paidCall.js:116` answer `409 tryon_off`; `src/shared/ai/errors.ts:34` has `tryon_off: 409`; `src/features/settings/copy.ts:82` already has the generic error text. No server change.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | With `render.enabled: false` the draw button is replaced by a Vietnamese "off" message | `TryOnPanel.test.tsx › try-on off: message replaces the draw button` (open panel, lookup cost 13: no button named "Xem trên nhân vật ..." and `TRYON_COPY.blocked.tryOnOff` shown with role alert); `tryOn.test.ts › availability: render.enabled false -> tryon_off` |
| 2 | A `409 tryon_off` answer shows the same state | `tryOn.test.ts › RENDER_FAILED tryon_off -> blocked/tryon_off`; `TryOnPanel.test.tsx › 409 tryon_off from the render call shows the off state` (credits say enabled, render rejects with code `tryon_off`, same message, no retry button) |
| 3 | Existing renders still display | `TryOnPanel.test.tsx › try-on off: a cached picture still shows` (enabled false, lookup `cost: 0, renderId: "r9"`, image shown; no redraw button); `tryOn.test.ts › cost 0 with a render stays free when try-on is off` |
| 4 | 390px and dark mode (R9) | No new CSS: reuses `.outfit-render-note` (token colours). Reviewer checks that at 390px and dark mode the note wraps and is readable. Cannot be unit tested. |

## Ming verification after merge
Toggle try-on off in the admin AI config on the real server and open "Xem trên nhân vật" on a phone: the off message shows, an already drawn outfit still displays. (F-1201.2 supplies the admin switch.)

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/data/aiCredits.ts` | `CreditView.render` gains `enabled: boolean` (line 20); `parseCreditView` requires `typeof render.enabled === "boolean"` (near line 44) and returns it (line 60) | "Read `render.enabled`" | No |
| `src/features/outfits/tryOn.ts` | add `"tryon_off"` to `BlockedReason` (5-11); in `aiRenderAvailability` after the load checks and before `ai_off` (line 34): `if (!view.render.enabled) return { kind: "tryon_off" }`; add `tryon_off: "tryon_off"` to `BLOCKING_RENDER_CODES` (206-211) | blocking code + availability | No |
| `src/features/outfits/TryOnPanel.tsx` | `blockedNote` (53-62) maps `tryon_off` to `COPY.blocked.tryOnOff`; `blocked()` (63-74) omits the disabled button for `tryon_off` as for `nothing_to_draw` (line 65) | "draw button is replaced by a message" | No |
| `src/features/outfits/copy.ts` | `TRYON_COPY.blocked.tryOnOff` (after line 104) | R6, copy in one place | No |
| `src/features/outfits/tryOn.test.ts`, `TryOnPanel.test.tsx` | new tests, fixtures get `enabled: true` | R8 | No |
| `src/data/aiCredits.test.ts` | parse tests for `enabled`, fixture update (line 13) | R8 | No |
| Fixtures only, add `enabled: true` to `render: { provider: "openai", capReached: false }`: `src/App.test.tsx` (93, 840), `src/features/import-export/ImportModal.test.tsx` (145), `ImportPhotosTab.test.tsx` (346), `src/features/items/Editor.test.tsx` (462), `aiFill.test.ts` (185), `src/features/outfits/OutfitsModal.test.tsx` (203), `src/features/settings/AiCreditsPanel.test.tsx` (18) | the type change breaks typecheck otherwise | No |

No file matches a High path.

## Data model / migration
None.

## API contract
None (client reads the existing `GET /api/ai/credits` `render.enabled` and the existing `409 tryon_off`).

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `aiCredits.test.ts › parses render.enabled true and false` | AC1 data |
| `aiCredits.test.ts › rejects a missing or non-boolean render.enabled` | strict parse (throws `AiSettingsError(200, "internal")`) |
| `tryOn.test.ts › availability: render.enabled false -> tryon_off` | AC1; order: wins over `ai_off`, `cap_off`, credit checks |
| `tryOn.test.ts › cost 0 with a render stays free when try-on is off` | AC3 (the cost-0 check runs first) |
| `tryOn.test.ts › redraw availability with try-on off -> tryon_off` | no redraw offer |
| `tryOn.test.ts › RENDER_FAILED tryon_off -> blocked/tryon_off` | AC2 |
| `TryOnPanel.test.tsx › try-on off: message replaces the draw button` | AC1 |
| `TryOnPanel.test.tsx › 409 tryon_off from the render call shows the off state` | AC2 |
| `TryOnPanel.test.tsx › try-on off: a cached picture still shows` | AC3 |

## Approach
1. Extend `CreditView` and `parseCreditView` (R1: data stays in `src/data/`); update fixtures so typecheck passes.
2. Add `tryon_off` to `BlockedReason`, `aiRenderAvailability` and `BLOCKING_RENDER_CODES`. `RenderAvailability`'s `Exclude<BlockedReason, "not_configured">` picks it up automatically.
3. Panel: new copy, note mapping, no button for `tryon_off`. The collapse link stays.
4. Tests, then checks: `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

Rules: R1 (no new fetch), R6 (Vietnamese copy only in `copy.ts`, code in English), R7 (no server or admin change), R8 (logic tests), R9 (reused classes). E12 privacy boundary: nothing new is sent or stored.

## Specialist input used
None (no `consult-*.md`).

## Assumptions
- A1: `render.enabled` is a required boolean in the parser (same style as `capReached`); a response without it is a bad shape. The server already sends it, so no rollout gap.
- A2: In `aiRenderAvailability`, `tryon_off` is checked after the cost-0 shortcut and the load states, and before `ai_off`/`cap_off`/credits. An admin switch is the clearest reason to show.
- A3: The cost-0 free path is untouched, so existing renders still display and open without a draw. A redraw is not offered while off (redraw availability returns `tryon_off`, so no button).
- A4: `tryon_off` is a panel state, not an error: no retry button, no "failed" line. Same `blocked` state as the other codes.
- A5: The "off" message reuses the `outfit-render-note` alert element and omits the disabled draw button (as `nothing_to_draw` does). No new CSS.
- A6: Copy: `TRYON_COPY.blocked.tryOnOff = "Thử đồ trên nhân vật đang tạm tắt."` (same wording as the F-1201.1 error text in `settings/copy.ts:82`). The panel's idle "Xem trên nhân vật" opener stays; the off message shows after tapping it (cached picture available via the lookup). No change to `OutfitsModal.tsx`.
- A7: A `409 tryon_off` during a redraw drops to the `blocked` state like the other codes; the old picture comes back on re-open (free lookup).
- A8: F-1201.1 review follow-up (render price 0: the lookup returns cost 0 even when a draw is needed): out of scope (server, R7). Listed as a follow-up for a server ticket. With price 0 and try-on off, the client shows "free / nothing to draw" per the server's cost.
- A9: The F-1201.2 plan has no A6 line matching the grep in this checkout; I relied on the ticket's scope list. If F-1201.2 later changes `CreditView`, expect a trivial rebase on `aiCredits.ts` (hotspot: F-1201.2 touches admin files, not these).
- A10: Hotspot: `aiCredits.ts` and the many test fixtures may collide with any open ticket that adds fields to `CreditView`; none known.

## Blocking questions
None

## Split proposal
None (about 150 changed lines, mostly tests and fixtures).
