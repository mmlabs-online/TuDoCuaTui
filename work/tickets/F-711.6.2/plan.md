Status: READY

# Plan — F-711.6.2: Try-on logic (no UI)

> Slice 2 of the F-711.6 split that Ming approved on 2026-12-13. This slice adds pure modules and their unit tests
> only. It has no UI, CSS, copy, App wiring or `server/**` change. Assumptions A1–A16 in
> `work/tickets/F-711.6/plan.md` are binding. A17–A24 below only make them concrete for the code and do not change them.

## Scope summary
- Ticket scope (verbatim):
  - "`src/features/outfits/tryOn.ts`: `aiRenderAvailability` (checks `lookup.cost === 0` first, then
    `render.provider`, `render.capReached`, welcome, balance < cost) and a reducer with states idle / looking / ready /
    needs_notice / generating / done / failed / blocked, transitions only on tap events (A12, A13)."
  - "`src/features/outfits/renderOpKeys.ts`: idempotency key store per intent (A7: keep on unknown outcome, new key after
    a definitive answer; localStorage `tu-do-render-ops`, max 10, hashes only, TTL 15 min)."
  - "`src/features/outfits/tryOnPrefs.ts`: character choice per device with fallback (A5) and versioned notice flag
    `tu-do-ai-render-notice-v1` (A1)."
  - "`src/constants/characters.ts`: labels "Nhân vật nữ" / "Nhân vật nam" (A5)."
- `docs/feature-list.md:359`: "F-711.6 Try-on screen: "Xem trên nhân vật" from a suggested outfit, with the cost shown
  before the tap; the AI notice naming OpenAI before the first render; states for generating, failed (retry only by
  tap), out of credits, waiting for approval, and AI off or at the cap."
- `work/decisions.md` D59, as quoted in the F-711.6 plan:
  - (4) "A hit costs 0 and makes no provider call … a new one is drawn only on tap (OQ-22)."
  - (5) "Drawing or redrawing a render costs 13 credits … Too few credits → nothing sent."
  - (6) "One provider call per tap, no automatic retry. The client idempotency key replays the stored result
    (`credit_ops`) … A failed call refunds the user's credits."
  - (9) "Two characters … the choice is saved per device."
- The server facts these modules depend on, read in this worktree but not changed:
  - Cost rule: `server/ai/renderPlan.js:72-73`. A tap is free when no garment is left, or when a ready render exists
    and the tap is not a redraw. Otherwise it costs `CREDIT_PRICES.outfit_render`.
  - Free answer: `server/ai/renderRoute.js:120-123`. It returns `renderId: null, cached: false` when there are no
    garments.
  - Character ids `nu` and `nam`: `server/ai/characters.js:18-30`.
  - Reservation TTL of 10 min: `server/ai/creditMath.js:14`. This is why the client TTL is 15 min (A7).
  - The error codes and their statuses: `src/shared/ai/errors.ts:4-34`.
- The data layer this slice consumes, merged in F-711.6(.1) and not changed:
  - `src/data/aiRender.ts:8-46`: `AiCharacter`, `RenderLookup`, `RenderResult` and `RenderRequest`.
  - `src/data/aiCredits.ts:14-21`: `CreditView.costs.outfit_render` and `CreditView.render`.
  - `src/data/aiSettings.ts:8-17`: `AiSettingsError(status, code, requestId)`.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | `aiRenderAvailability` returns the right kind for every state. A cost of 0 with a `renderId` is tappable (`free`) whatever the gates are. | `src/features/outfits/tryOn.test.ts` › describe "aiRenderAvailability" (one case per kind; "cost 0 is free with ai off / cap reached / balance 0 / welcome pending / credits still loading / credits load error") |
| 2 | The reducer only reaches `generating` from `TAP_RENDER`, `TAP_REDRAW`, `TAP_RETRY` or `ACCEPT_NOTICE`. | `tryOn.test.ts` › "no non-tap event ever yields generating": a table test running every non-tap event against every state, plus the positive transition tests |
| 3 | The key store keeps the key on unknown outcomes and mints a new one after definitive answers. Expiry and the size cap work. Blocked storage degrades to memory. The store holds hashes only. | `src/features/outfits/renderOpKeys.test.ts` (see `## Tests to write`) |
| 4 | The character choice and the notice flag persist per device and fall back safely. | `src/features/outfits/tryOnPrefs.test.ts`, `src/constants/characters.test.ts` |
| 5 | Boundaries still hold: no new file names the render routes or calls `fetch(`, and `server/**` is untouched. | `src/data/aiRender.boundary.test.ts` passes unchanged. `git diff --stat main` shows no `server/` path. |
| 6 | The checks are green. | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` |

## Ming verification after merge
None. Nothing in this slice is visible to the user. The whole-ticket device check comes after F-711.6.3 (see the
F-711.6 plan).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/constants/characters.ts` (new) | `TRYON_CHARACTERS = [{id:"nu", label:"Nhân vật nữ"}, {id:"nam", label:"Nhân vật nam"}] as const`, `isTryOnCharacterId(id: unknown): id is string`, and `characterLabel(id): string \| null`. Follow the pattern in `src/constants/weather.ts:1-21`. | A5, R6 | No |
| `src/constants/characters.test.ts` (new) | Covers the labels, the id guard, and parity with the server ids (A22) | AC 4, R8 | No |
| `src/features/outfits/tryOnPrefs.ts` (new) | Character choice (`loadCharacter`, `saveCharacter`, `offeredCharacters`, `pickCharacter`) and the notice flag (`loadNoticeAccepted`, `saveNoticeAccepted`). Follow the try/catch pattern in `src/features/outfits/weatherPlace.ts:1-22`. | A1, A5 | No |
| `src/features/outfits/tryOnPrefs.test.ts` (new) | Follow the pattern in `src/features/outfits/weatherPlace.test.ts:1-39` | AC 4, R8 | No |
| `src/features/outfits/renderOpKeys.ts` (new) | `renderFingerprint`, `createRenderOpKeys` and `renderOutcome` (A7). Storage, uuid, clock and digest are injected. | A7, AC 3 | No |
| `src/features/outfits/renderOpKeys.test.ts` (new) | Unit tests for the store and the classifier | AC 3, R8 | No |
| `src/features/outfits/tryOn.ts` (new) | `aiRenderAvailability`, the `TryOnState` / `TryOnEvent` types, `tryOnReducer`, `initialTryOn` | AC 1, AC 2, A12, A13 | No |
| `src/features/outfits/tryOn.test.ts` (new) | Unit tests for availability and the reducer | AC 1, AC 2, R8 | No |

These are the only files touched. No existing file changes. `vitest.config.ts` coverage lists are not extended (see
the follow-up in A24).

## Data model / migration
None.

## API contract
None. This slice makes no network calls.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `characters.test.ts` › ids are nu, nam in that order; labels are "Nhân vật nữ" / "Nhân vật nam" | AC 4, A5 |
| `characters.test.ts` › isTryOnCharacterId rejects unknown strings, "", null and non-strings; characterLabel(unknown) is null | AC 4 |
| `characters.test.ts` › client ids equal the ids in server/ai/characters.js (read as text, A22) | AC 4 |
| `tryOnPrefs.test.ts` › loadCharacter is null by default; an unknown stored id ("tre-em") reads as null | AC 4 |
| `tryOnPrefs.test.ts` › saveCharacter then loadCharacter; saveCharacter with an unknown id removes the entry | AC 4 |
| `tryOnPrefs.test.ts` › pickCharacter keeps the stored id when it is offered and ready; otherwise it falls back to the first ready offered id in server order; it returns null when none is ready | AC 4, A5 |
| `tryOnPrefs.test.ts` › offeredCharacters drops not-ready and unlabelled server ids and keeps server order | AC 4, A5 |
| `tryOnPrefs.test.ts` › notice is not accepted by default; it is accepted only for the exact value "1"; save then load; it uses key `tu-do-ai-render-notice-v1`; an old key or another value reads as not accepted | AC 4, A1 |
| `tryOnPrefs.test.ts` › throwing localStorage: the character reads null, the notice reads false (not accepted), and saves do not throw | AC 4, A1 |
| `renderOpKeys.test.ts` › renderFingerprint is 64 hex chars; it is equal for the same ids in any order; it differs for another character, for redraw true vs false, and for another item set; it contains no item id | AC 3, A7 |
| `renderOpKeys.test.ts` › keyFor mints once and returns the same key for the same fp; another fp gets another key | AC 3 |
| `renderOpKeys.test.ts` › the key is persisted at mint, so a new store over the same storage (a page reload) returns the same key | AC 3, A7 |
| `renderOpKeys.test.ts` › settle(fp, "unknown") keeps the key; settle(fp, "definitive") removes it, so the next keyFor mints a new one | AC 3, A7 |
| `renderOpKeys.test.ts` › an entry at createdAt + 15 min is expired and replaced; one at 15 min − 1 ms is kept; an entry dated in the future is dropped | AC 3, A7 |
| `renderOpKeys.test.ts` › the 11th fp evicts the oldest entry; storage never holds more than 10 | AC 3, A7 |
| `renderOpKeys.test.ts` › stored JSON contains only fp, key and createdAt (no item ids, no character id) | AC 3, A7 |
| `renderOpKeys.test.ts` › corrupt JSON, a non-array, or bad entries (missing key, non-hex fp, non-number createdAt) are ignored and overwritten | AC 3 |
| `renderOpKeys.test.ts` › blocked storage (getItem/setItem throw, or the storage getter throws): keyFor still returns a stable key within the store, and settle works in memory | AC 3 |
| `renderOpKeys.test.ts` › renderOutcome: unknown for network (status 0), abort (DOMException AbortError), non-AiSettingsError, 408 request_timeout, 500 internal, 200 internal (bad body after success), 503 ai_busy, 503 db_unavailable, 503 server_misconfigured, 504 internal | AC 3, A7 |
| `renderOpKeys.test.ts` › renderOutcome: definitive for 402 credits_exhausted, 402 welcome_pending, 429 rate_limited, 400 bad_request, 404 not_found, 409 not_configured, 401 unauthorized, 502 provider_unavailable, 502 provider_bad_response, 503 ai_cap_reached | AC 3, A7 |
| `tryOn.test.ts` › aiRenderAvailability: lookup null → checking (never a guessed 13) | AC 1, A13 |
| `tryOn.test.ts` › aiRenderAvailability: cost 0 with renderId → free {renderId}, under each blocking gate (ai off, cap, welcome pending, balance 0, credits loading, credits load error) | AC 1 |
| `tryOn.test.ts` › aiRenderAvailability: cost 0 with renderId null → nothing_to_draw, also with the gates closed | AC 1, A17 |
| `tryOn.test.ts` › aiRenderAvailability: cost 13 and credits loading → loading; credits error → load_error | AC 1 |
| `tryOn.test.ts` › aiRenderAvailability order: render.provider null → ai_off, even with capReached true and balance 0; capReached → cap_off; balance < cost and welcome pending → welcome_pending; balance < cost and approved → out_of_credit; balance == cost → ready {cost, total} | AC 1 |
| `tryOn.test.ts` › aiRenderAvailability ignores the text gates: view.provider null and view.capReached true with render gates open → ready | AC 1 (consult risk) |
| `tryOn.test.ts` › aiRenderAvailability for redraw: cost is costs.outfit_render, not lookup.cost (0); the gates apply even when lookup.cost is 0 | AC 1, A6 |
| `tryOn.test.ts` › no non-tap event ever yields generating (every state × OPEN, CLOSE, LOOKUP_OK, LOOKUP_FAILED, DECLINE_NOTICE, RENDER_OK, RENDER_FAILED) | AC 2 |
| `tryOn.test.ts` › OPEN from idle → looking with seq+1; LOOKUP_OK with cost 13 → ready; cost 0 + renderId → done {source: "lookup"}; cost 0 + null → blocked nothing_to_draw | AC 2, A13, A17 |
| `tryOn.test.ts` › LOOKUP_FAILED not_configured → blocked not_configured; any other code → failed {phase: "lookup"}; TAP_RETRY from it → looking (not generating) | AC 2 |
| `tryOn.test.ts` › LOOKUP_OK or LOOKUP_FAILED with a stale seq is ignored | AC 2 |
| `tryOn.test.ts` › TAP_RENDER, ready, availability ready, notice not accepted → needs_notice {notice: true}; ACCEPT_NOTICE → generating; DECLINE_NOTICE → back to ready | AC 2, A12 |
| `tryOn.test.ts` › TAP_RENDER, ready, availability ready, notice accepted → generating with intent {itemIds, characterId, redraw: false} and cost | AC 2 |
| `tryOn.test.ts` › TAP_RENDER with a blocking availability → blocked {reason}; with loading / load_error / checking → state unchanged (same object) | AC 2 |
| `tryOn.test.ts` › TAP_REDRAW from done → needs_notice {notice: false} even when the notice is accepted (cost confirmation, A6); ACCEPT_NOTICE → generating {redraw: true, previous: the old renderId} | AC 2, A6, A19 |
| `tryOn.test.ts` › TAP_REDRAW from ready with a stale lookup.renderId behaves the same; without a renderId it is ignored | AC 2, A6 |
| `tryOn.test.ts` › RENDER_OK → done {source: "render", cached, stale, notShown}; RENDER_OK with renderId null → blocked nothing_to_draw | AC 2 |
| `tryOn.test.ts` › RENDER_FAILED: credits_exhausted → blocked out_of_credit; welcome_pending → blocked welcome_pending; ai_cap_reached → blocked cap_off; not_configured → blocked not_configured; others → failed {phase: "render", code, status, requestId, keyKept} | AC 2 |
| `tryOn.test.ts` › RENDER_OK or RENDER_FAILED with a stale seq (after OPEN for a new outfit while generating) is ignored | AC 2, A20 |
| `tryOn.test.ts` › TAP_RETRY from failed with keyKept → generating with the same intent even when the availability is out_of_credit; without keyKept → applies the availability like a new paid tap; the notice is still required when not accepted | AC 2, A21 |
| `tryOn.test.ts` › OPEN with the same selection while generating is ignored; OPEN with a new selection → looking (the POST is not aborted, A20); CLOSE from any state → idle | AC 2, A20 |

## Approach
1. **`src/constants/characters.ts`**
   - The type is `readonly { id: string; label: string }[]` and the order is `nu`, `nam`.
   - Labels are copy kept in constants (R6). Code stays English.
2. **`src/features/outfits/tryOnPrefs.ts`**
   - Exports `CHARACTER_KEY = "tu-do-character"` and `AI_RENDER_NOTICE_KEY = "tu-do-ai-render-notice-v1"`.
   - `loadCharacter(): string | null` returns a stored id only when `isTryOnCharacterId` accepts it.
   - `saveCharacter(id: string | null): void` removes the entry for null or an unknown id.
   - `offeredCharacters(list: AiCharacter[]): AiCharacter[]` keeps `ready` characters that have a client label, in
     server order.
   - `pickCharacter(stored: string | null, list: AiCharacter[]): string | null` returns `stored` if it is offered.
     Otherwise it returns the first offered id, or null.
   - `loadNoticeAccepted(): boolean` is true only when the stored value is `"1"`.
   - `saveNoticeAccepted(): void` stores `"1"`.
   - Every storage call is in try/catch (the `weatherPlace.ts` pattern). With blocked storage the notice reads as not
     accepted, so it is shown on every paid tap (A1).
   - No in-memory acceptance is kept here. A1 says "shown each time and never skipped".
3. **`src/features/outfits/renderOpKeys.ts`**
   - Constants: `RENDER_OPS_KEY = "tu-do-render-ops"`, `RENDER_OP_TTL_MS = 15 * 60_000`, `RENDER_OPS_MAX = 10`.
   - `renderFingerprint(req: RenderRequest, digest = sha256Hex): Promise<string>`:
     - It hashes `JSON.stringify([ [...itemIds].sort(), characterId, redraw ])`.
     - The default digest is `crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))`, output as hex.
     - If jsdom's realm makes `subtle.digest` reject the `Uint8Array`, the test injects a digest built on
       `node:crypto` `createHash`. The production default stays WebCrypto. Record it in impl-log if this happens.
   - `createRenderOpKeys(deps?: { storage?: () => Pick<Storage, "getItem" | "setItem">; uuid?: () => string; now?: () => number }): RenderOpKeys`:
     - The defaults are `() => localStorage`, `crypto.randomUUID` and `Date.now`.
     - `keyFor(fp: string): string`:
       - Load the entries. Drop invalid entries, expired ones (`now − createdAt ≥ TTL`) and future-dated ones.
       - Return the existing key for `fp`. Otherwise mint a key, append it, trim to the newest 10, and persist.
       - The key is persisted **before** the caller sends the POST, so a reload mid-request keeps it (A7).
     - `settle(fp: string, outcome: "unknown" | "definitive"): void`:
       - `"definitive"` removes the entry. Use it for success and for refunded errors.
       - `"unknown"` keeps the entry and does not refresh `createdAt`. The TTL counts from the mint, like the server
         reservation.
     - In-memory fallback: the store keeps a private array that mirrors what it last wrote. When reading throws, it
       uses the array. When writing throws, it keeps the array. So blocked storage still gives stable keys for the
       store's lifetime.
   - `renderOutcome(err: unknown): "unknown" | "definitive"` follows A7 exactly:
     - **Unknown:**
       - anything that is not an `AiSettingsError` (abort, TypeError);
       - status 0;
       - the codes `request_timeout`, `internal`, `ai_busy` and `db_unavailable`;
       - any other status ≥ 500 not listed as definitive.
     - **Definitive:**
       - `provider_unavailable`, `provider_bad_response` and `ai_cap_reached`;
       - any other 4xx (408 excepted).
   - This module calls no network and imports only types from `src/data/` plus `AiSettingsError`.
4. **`src/features/outfits/tryOn.ts`**
   - Types:
     ```ts
     export type RenderAction = "render" | "redraw";
     export type BlockedReason = "ai_off" | "cap_off" | "welcome_pending" | "out_of_credit" | "not_configured" | "nothing_to_draw";
     export type RenderAvailability =
       | { kind: "loading" | "load_error" | "checking" }
       | { kind: "free"; renderId: string }
       | { kind: Exclude<BlockedReason, "not_configured"> }
       | { kind: "ready"; cost: number; total: number };
     export function aiRenderAvailability(load: AiLoad, lookup: RenderLookup | null, action: RenderAction): RenderAvailability;
     ```
     `AiLoad` is imported as a type from `@/features/items/aiFill` (`aiFill.ts:92-95`). `OutfitsModal.tsx:19` already
     imports from that module.
   - Availability order:
     1. `lookup === null` → `checking`.
     2. For `render` with `lookup.cost === 0`: `free` when `renderId` is set, otherwise `nothing_to_draw`. This step
        runs before the credit load is read.
     3. Credits loading → `loading`. Credits error → `load_error`.
     4. `view.render.provider === null` → `ai_off`.
     5. `view.render.capReached` → `cap_off`.
     6. The cost is `action === "redraw" ? view.costs.outfit_render : lookup.cost`. If `total < cost`, return
        `welcome_pending` or `out_of_credit` depending on `view.welcome`.
     7. Otherwise `ready {cost, total}`.

     The text gates `view.provider` and `view.capReached` are never read.
   - State (each variant carries `selection: {itemIds, characterId}` and `seq: number` where it applies):
     - `idle`
     - `looking {selection, seq}`
     - `ready {selection, lookup}`
     - `needs_notice {intent, cost, notice: boolean, back: ready|done}`
     - `generating {intent, cost, seq, previous: {renderId, stale} | null}`
     - `done {selection, renderId, stale, notShown, cached, source: "lookup" | "render", lookup}`
     - `failed {phase: "lookup", selection} | {phase: "render", intent, cost, code, status, requestId?, keyKept, back}`
     - `blocked {selection, reason}`

     `intent` is a `RenderRequest` from `src/data/aiRender.ts:30-34`.
   - Events:
     - `OPEN {selection}` and `CLOSE`;
     - `LOOKUP_OK {seq, lookup}` and `LOOKUP_FAILED {seq, code}`;
     - `TAP_RENDER`, `TAP_REDRAW` and `TAP_RETRY`, each `{availability, noticeAccepted}`;
     - `ACCEPT_NOTICE` and `DECLINE_NOTICE`;
     - `RENDER_OK {seq, result}` and `RENDER_FAILED {seq, code, status, requestId?, keyKept}`.

     The hook in slice 3 fills `keyKept` from `renderOutcome(err) === "unknown"`, which keeps the reducer free of error
     objects.
   - One private helper, `startPaid(state, intent, availability, noticeAccepted, forceConfirm)`, is the only code that
     returns `generating` from a tap. `ACCEPT_NOTICE` builds `generating` from `needs_notice`. This is the whole
     guarantee for AC 2, and the table test checks it.
   - `seq` increments when the reducer enters `looking` and when it enters `generating`. Late results whose `seq` does
     not match are ignored.
   - The reducer is pure. It does no I/O, uses no clock and reads no storage. Same input gives the same output, and an
     ignored event returns the same state object.
5. Run the checks. Confirm `src/data/aiRender.boundary.test.ts` still passes. None of the new non-test files may
   contain `/ai/render`, `/renders/`, `api/ai/render`, `images/edits` or `fetch(`, comments included.

Rules:
- **R1:** no network code. The modules take data that slice 3's hook gets from the injected `AiRenderClient`.
- **R3:** no secrets.
- **R5:** nothing derived is stored. The op store holds only keys.
- **R6:** the only Vietnamese strings are the two character labels, kept in `src/constants/characters.ts`. All other
  copy is slice 3 (`TRYON_COPY`).
- **R7:** only the listed files.
- **R8:** every module has unit tests.
- **R9:** no UI.
- **R2 and R4** do not apply.

## Specialist input used
- frontend-developer (reused from F-711.6, per the orchestrator note):
  - Adopted:
    - §1, `aiRenderAvailability` with `lookup.cost === 0` checked first and the render gates (`view.render.*`), never
      the text gates.
    - §3, the reducer states and tap-only events, with no abort of a paid POST on a selection change: the result is
      detached through `seq` (A20).
    - §4, a pure `renderOpKeys.ts` with injected storage, uuid and clock; the key persisted in localStorage; only
      hashes stored.
    - §5, the versioned per-device notice flag.
    - §7, the pure-unit test list.
  - Adjusted, following the binding A1–A16:
    - §4 "keep on 502 that could be provider failure after a hold" is overridden by A7. 502 `provider_unavailable`
      and `provider_bad_response` are definitive (refunded).
    - §4 storage shape `tu-do-render-op` is replaced by A7's single list `tu-do-render-ops` (max 10, TTL 15 min).
    - §3 "notice before the first render tap" is narrowed by A12 to paid taps only.
    - §3 lists separate blocked terminals. They are folded into one `blocked {reason}` state, as the ticket's state
      list requires.
  - Out of this slice: §2 (image), §6 (cutover, settled by A8), the copy in §5 and §8, and the component tests in §7.
    All of these are slice 3 or already done.

## Assumptions
A1–A16 (F-711.6 plan) are binding. The new assumptions below only make them concrete:

- **A17. Nothing to draw.** For a normal render, when `lookup.cost === 0` and `renderId === null`, availability
  returns `nothing_to_draw`, which is not tappable. This happens when no garment photo is left
  (`renderPlan.js:72-73`), and a POST would only return `renderId: null` (`renderRoute.js:122`). This is still the
  "cost 0 first" rule: the gates are never consulted. Consult §3 says the same ("show a "nothing to draw" state and no
  tap"). A cost of 0 **with** a render is `free` and tappable whatever the gates are (ticket AC 1).
- **A18. A free view needs no POST.** When the lookup returns cost 0 and a `renderId`, the reducer goes straight from
  `LOOKUP_OK` to `done {source: "lookup"}`. The user has already tapped "Xem trên nhân vật" to open the panel (A13),
  nothing is sent and nothing is charged (D59 (4), A12). A `free` availability on `TAP_RENDER` (for example after a
  re-lookup) leads to the same `done`. Slice 3 loads the image from `renderId` (A11). If the image returns 404
  because the render was deleted after the lookup, slice 3 dispatches `OPEN` again to re-run the lookup. No key is
  minted for free views.
- **A19. Redraw confirmation lives in `needs_notice`.** The ticket's state list has no separate confirm state, so
  `needs_notice` is the one pre-send confirmation step. `notice: true` means the OpenAI notice (A1, A12) must be
  shown. A redraw always passes through this step to confirm the 13-credit cost (A6), so `notice` can be false for a
  redraw. `generating.previous` keeps the old picture until the new one is ready (A6).
- **A20. Selection change while generating.** `OPEN` with a new selection moves to `looking` and bumps `seq`, so the
  late `RENDER_OK` or `RENDER_FAILED` is ignored. The hook does not abort the POST. The server finishes the render,
  and the kept key (or the next free lookup) recovers it. The picker is disabled while generating anyway (A5), so this
  only guards against races.
- **A21. A retry with a kept key skips the credit gates, not the notice.** A same-key retry cannot charge twice: the
  server replays the result, replays the refunded error, or answers `ai_busy` (A7). The client gates could also be
  wrong while a reservation holds the credits. So `TAP_RETRY` with `keyKept: true` goes to `generating` without
  checking availability. It still asks for the notice when it is not accepted, because a request that never reached
  the server would send photos. When `keyKept` is false, the retry is a new paid intent and applies the gates like
  `TAP_RENDER`.
- **A22. Character id parity.** `src/constants/characters.test.ts` reads `server/ai/characters.js` as text
  (`readFileSync`) and compares the `id: "…"` values with the client list. It does not import the file, because
  `tsconfig.json` has no `allowJs` and no `src/` file imports from `server/`. This reads the file and does not change
  it, so A8 and "no `server/**` change" hold. `offeredCharacters` also drops any server id that has no client label,
  so a new server character never shows up unlabelled (R6).
- **A23. Size.** About 750 changed lines: roughly 330 production lines (tryOn ~200, renderOpKeys ~90, prefs ~45,
  constants ~15) and roughly 420 test lines. The table-driven reducer tests make up most of the test lines. This is
  over the ~400-line guide but in line with the ~650 that Ming approved for this slice in the split. The code is pure
  and needs no further split.
- **A24. Hotspots and coverage.**
  - Every file in this slice is new, so there is no hotspot. No other ticket is `IN_PROGRESS`, `REVIEW` or `DONE` on
    the board. F-711.6.3 (BACKLOG) will import these modules.
  - Adding the new modules to `vitest.config.ts` coverage thresholds is a **follow-up**. It is not in this ticket's
    file list (R7).
- **Character key name.** The device key for the character choice is `tu-do-character`, in line with
  `tu-do-weather-place`. Neither A5 nor the ticket names it.

## Blocking questions
None.

## Split proposal
None for this slice. It is slice 2 of the approved F-711.6 split. Slice 3 (F-711.6.3, UI) consumes these modules.
