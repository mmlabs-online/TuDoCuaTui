Status: READY

# Plan — F-711.6: "Xem trên nhân vật" try-on screen

> **Split.** The full ticket is about 2,000 changed lines (see `## Split proposal`). This plan covers **slice 1 only,
> F-711.6.1, the try-on data layer** (src/data clients, the credit view fields, and an R1/boundary guard). It has no UI
> and no server change, so Gate stays `none` under the default for A8. The assumptions below (A1–A16) cover the whole
> ticket, so Ming answers them once and slices 2–3 inherit them.

## Scope summary
- Ticket F-711.6 Scope: "'Xem trên nhân vật' action on a suggested outfit (F-707.4 screen), with the 13-credit cost
  shown before the tap and 0 when a render already exists." / "States: generating, failed (retry only by tap, same
  idempotency key on reconnect), out of credits, waiting for welcome approval, AI off / at cap; items not shown are
  listed; explicit redraw." / "data only through `WardrobeRepo` (R1)."
- `work/decisions.md` **D59** (binding; replaces D58 and the draft `work/tickets/F-705/draft-decision-M57.md`):
  - (4) "A hit costs 0 and makes no provider call. A style-version or character change does not regenerate renders;
    a new one is drawn only on tap (OQ-22)."
  - (5) "Drawing or redrawing a render costs 13 credits … Too few credits → nothing sent."
  - (6) "One provider call per tap, no automatic retry. The client idempotency key replays the stored result
    (`credit_ops`)… A failed call refunds the user's credits."
  - (7) notice wording, quoted under A2.
  - (9) "Two characters … app-wide, no user data; the choice is saved per device."
- Server contracts this slice consumes (F-711.4, F-711.5, F-711.5.1, already in this worktree):
  - `GET /api/ai/render?items=&character=`: `server/ai/renderLookup.js:71-116`, body `{renderId|null, stale, cost,
    notShown}` (lines 102-107). Cost rule: `server/ai/renderPlan.js:72-73`.
  - `POST /api/ai/render`: `server/ai/renderRoute.js:87-123`. The body parser is `renderPlan.js:25-41` (exactly
    `itemIds` 1..5, `characterId`, optional `redraw`). The `Idempotency-Key` header is required even for a free answer
    (line 88, parsed before the cost check).
  - `GET /api/renders/:id`: `server/ai/renderServe.js` (types webp/jpeg, lines 12-13, 95).
  - `GET /api/characters`: `server/ai/characterRoutes.js:27-45`, `{characters:[{id, version|null, ready}]}`.
    The ids are `nu` and `nam` (`server/ai/characters.js:18-30`).
  - `GET /api/ai/credits`: `server/ai/creditsRoute.js:34-50` adds `costs.outfit_render` and
    `render: {provider: "openai"|null, capReached}`.

## Acceptance criteria → verification
Slice 1 criteria. They are derived from ticket AC 2 and AC 5, and they prepare AC 1, AC 3 and AC 4 for slice 3.

| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | `lookup` sends one read-only GET `${base}/ai/render?items=<ids,comma>&character=<id>` and returns the server's `cost`, `renderId`, `stale` and `notShown` unchanged (13 and 0 both pass through). | `src/data/aiRender.test.ts` › "lookup sends GET with items and character" and "lookup returns the server cost unchanged (13, 0)" |
| 2 | `render` sends POST with a JSON body of exactly `{itemIds, characterId, redraw}` and `Idempotency-Key` equal to the caller's `opKey`. `opKey` is a required parameter and has no `randomUUID` default. | `aiRender.test.ts` › "render posts exactly itemIds, characterId, redraw with the given Idempotency-Key". `pnpm typecheck` (the signature has no default). |
| 3 | Error mapping: an HTTP error becomes `AiSettingsError(status, serverCode, requestId)`. An unknown code becomes `internal`. A fetch rejection becomes `(0, "network")`. An abort rethrows the abort. A 401 after refresh becomes `unauthorized`. The client never retries. | `aiRender.test.ts` › "maps 402 credits_exhausted / welcome_pending, 503 ai_busy, 503 ai_cap_reached, 409 not_configured"; "network failure → network"; "abort rethrows"; "one fetch call per render() call" |
| 4 | `characters` parses `{id, version, ready}[]` in server order. A bad shape throws `internal`. | `aiRender.test.ts` › "characters parses list", "characters rejects bad shape" |
| 5 | `image(renderId)` GETs `${base}/renders/<id>` and resolves a `Blob` that keeps the response's own `image/*` type (webp or jpeg). A non-image content type or a non-2xx status rejects with `ApiError`. | `aiRender.test.ts` › "image keeps image/webp type", "image rejects non-image", "image rejects 503" |
| 6 | `parseCreditView` returns `costs.outfit_render` and `render: {provider: "openai" | null, capReached}`. A missing or invalid field throws `internal`. The existing fields are unchanged. | `src/data/aiCredits.test.ts` › "parses outfit_render and render flags", "rejects missing render", "rejects unknown render provider" |
| 7 | Boundary (R1, D59): in non-test `src/` files, only `src/data/aiRender.ts` mentions `/ai/render` or `/renders/`. No `src/` file mentions `images/edits` or the literal `api/ai/render`. No file under `src/features/` (except `auth/identityClient.ts`) or `src/components/` calls `fetch(`. | `src/data/aiRender.boundary.test.ts`. `server/ai/cutover.test.ts` still passes unchanged. |
| 8 | Checks are green. | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` |

## Ming verification after merge
None for slice 1, because nothing is user-visible. For the whole ticket, after slice 3 and after D59 (2) preconditions:
one real render on a phone at 390px in light and dark mode, the notice shown once, and the balance drops by 13 and
then by 0 on a re-view.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/data/aiRender.ts` (new) | `createHttpAiRender(fetchFn, base="/api", auth): AiRenderClient` with `characters`, `lookup`, `render`, `image`, and the parsers `parseCharacters`, `parseRenderLookup`, `parseRenderResult`. Copy the structure of `src/data/aiOutfits.ts:45-104`. Build the URLs as `` `${base}/ai/render` `` and `` `${base}/renders/${id}` ``. The literal `api/ai/render` must not appear anywhere in the file, comments included (A8). | AC 1-5, R1 | No |
| `src/data/aiRender.test.ts` (new) | Fake `fetchFn` tests, following `src/data/aiOutfits.test.ts` | AC 1-5, R8 | No |
| `src/data/aiCredits.ts` | `CreditView` (lines 11-17): add `costs.outfit_render: number` and `render: {provider: RenderProvider \| null; capReached: boolean}` with `RenderProvider = "openai"`. `parseCreditView` (31-51) validates both as required fields (A10). | AC 6, A9 | No |
| `src/data/aiCredits.test.ts` | Update the fixtures with the new fields. Add the cases from AC 6. | AC 6, R8 | No |
| `src/data/aiRender.boundary.test.ts` (new) | Static scan of `src/`, following `src/features/auth/boundary.test.ts:9-60` | AC 7, R1, A8 | No |
| Fixtures of other tests that build a `CreditView` | Add the two new fields wherever TypeScript requires them. Grep `capReached:` and `costs:` under `src/**/*.test.ts*`. Expected: `AiStateNote.test.tsx`, `AiCreditsPanel.test.tsx`, `OutfitsModal.test.tsx`, and editor/import tests if they build views. Fixture change only. | `pnpm typecheck` | No |

No `server/**` file is touched. `server/ai/cutover.test.ts` is **not** edited under the default for A8. If Ming picks
the alternative, that file is a High path and the orchestrator must set `Gate: plan-approval`.

## Data model / migration
None.

## API contract
None changed. The client consumes the existing endpoints listed in `## Scope summary`.

| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/ai/render` | `?items=<uuid,…>&character=<id>` | `{renderId\|null, stale, cost, notShown}` | 200, 400, 404, 409 not_configured, 503 | signed-in, RLS |
| POST | `/api/ai/render` | `{itemIds, characterId, redraw?}` + `Idempotency-Key` | `{renderId\|null, cached, stale, notShown}` | 200, 400, 402, 404, 409, 429, 502, 503 | signed-in, RLS |
| GET | `/api/renders/:id` | — | image bytes (webp/jpeg) | 200, 404, 502, 503 | signed-in, owner |
| GET | `/api/characters` | — | `{characters:[{id, version, ready}]}` | 200 | signed-in |

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `aiRender.test.ts` › lookup sends GET with items and character (comma-joined ids, `cache: "no-store"`, `Accept: application/json`) | AC 1 |
| `aiRender.test.ts` › lookup returns the server cost unchanged (13, 0) and notShown ids | AC 1 |
| `aiRender.test.ts` › lookup rejects a bad shape (cost not an integer ≥ 0, notShown not string[]) with internal | AC 1 |
| `aiRender.test.ts` › render posts exactly itemIds, characterId, redraw with the given Idempotency-Key (`Object.keys(body)` sorted equals the three keys; redraw false is sent explicitly) | AC 2 |
| `aiRender.test.ts` › render parses `{renderId, cached, stale, notShown}`, including `renderId: null` | AC 2 |
| `aiRender.test.ts` › maps 402 credits_exhausted and welcome_pending, 503 ai_busy, 503 ai_cap_reached, 409 not_configured, 502 provider_unavailable, 500 with requestId | AC 3 |
| `aiRender.test.ts` › unknown error code → internal; non-JSON error body → internal with the status | AC 3 |
| `aiRender.test.ts` › network failure → AiSettingsError(0, "network"); abort rethrows the abort error | AC 3 |
| `aiRender.test.ts` › one fetch call per render() call (no retry inside the client) | AC 3, D59 (6) |
| `aiRender.test.ts` › characters parses list in server order; rejects bad shape | AC 4 |
| `aiRender.test.ts` › image keeps image/webp type; image keeps image/jpeg type; image rejects text/html; image rejects 503 | AC 5 |
| `aiCredits.test.ts` › parses outfit_render and render flags (provider "openai" and null) | AC 6 |
| `aiCredits.test.ts` › rejects missing render, unknown render provider, non-boolean render.capReached, missing outfit_render | AC 6 |
| `aiRender.boundary.test.ts` › only src/data/aiRender.ts names the render routes | AC 7 |
| `aiRender.boundary.test.ts` › nothing in src names images/edits or the literal api/ai/render | AC 7 |
| `aiRender.boundary.test.ts` › no fetch( in src/features (except auth/identityClient.ts) or src/components | AC 7, R1 |

## Approach
1. **`aiCredits.ts`**: add `RenderProvider = "openai"` locally. Do not add it to `src/shared/ai/catalog.ts`, because
   `AI_PROVIDERS` is `["claude","gemini"]` and is parity-checked against the server (A9). Extend `CreditView` and
   `parseCreditView`, reusing `count()` and `bad()`. Fix every fixture that the typecheck flags.
2. **`aiRender.ts`**:
   - Use `createAuthedFetch({fetchFn, ...auth})`.
   - Each method follows `aiOutfits.ts:58-101`: `cache: "no-store"`, `credentials: "same-origin"`,
     `redirect: "manual"`, and a `signal` passed through. Error mapping uses `AiSettingsError` and `isServerErrorCode`.
   - `render(input, opKey: string, signal?)` takes a required `opKey` because the caller owns the key rules (A7). The
     body is built field by field, so no extra key can leak into it (a 400 otherwise).
   - Do not add anything to `WardrobeRepo` (A3).
   - `image(renderId, signal?)` returns `Promise<Blob>`:
     - It does not use `cache: "no-store"`; the server sends `private, no-cache` plus an ETag.
     - It checks `content-type` starts with `image/` and returns the response blob with its own type.
     - Errors are `ApiError(status, code)` from `./apiErrors`, because the image codes (`photos_unavailable`,
       `photo_fetch_failed`) are not AI codes and must not appear as AI errors.
     - Blob-URL creation and revoking belong to the UI hook (slice 3). This keeps the client free of URL lifetime (A11).
   - Validate the ids before building the query: `encodeURIComponent` on each id and on the character.
3. **Boundary test**: walk `src/`, skip `*.test.ts(x)`, and assert the three rules of AC 7. Run
   `server/ai/cutover.test.ts` to confirm it still passes untouched.
4. Run the checks.

Rules:
- **R1**: the only network code is in `src/data/`, and the new guard enforces it.
- **R3**: no secret is involved, because the bearer token comes from `createAuthedFetch`.
- **R6**: no UI copy in this slice.
- **R7**: only the files listed above.
- **R8**: unit tests for every parser and client.
- **R2, R4, R5** are not affected. Renders are served by the API under RLS (D48 and D59 (4)).

## Specialist input used
- frontend-developer:
  - Adopted:
    - §1, separate `createHttpAiRender` with a required `opKey` and `parse*` validators.
    - §1, extending `parseCreditView` with `outfit_render` and the `render` flags.
    - §1, rendering availability from `view.render.*`, never the text gates (applies in slice 2).
    - §4, the key rules, refined in A7 with server line references.
    - §6, a positive allowlist and an R1 `fetch(` guard.
    - §7, the test list.
  - Adjusted:
    - §2: `image()` returns a Blob and the hook owns the URL. This avoids generalising `createPhotoLoader`, which
      hard-codes `/photos/` and `image/jpeg` (`photoUrls.ts:78, 87`).
    - §6: the guard goes in a new `src/` test, not an edit of `server/ai/cutover.test.ts` (A8).
  - Corrected: the render provider is `"openai"`, which is not an `AiProvider` (A9).
- ux-architect:
  - For slices 2-3, adopted:
    - §1, the action inside each card on both card types, with the result expanded in place.
    - §2, the cost in the button label, "Đang kiểm tra…" while the lookup runs, never a guessed 13.
    - §3, the picker at modal level using the `weatherPlace.ts` pattern.
    - §4, the notice flow ("Đồng ý và vẽ" / "Để sau").
    - §5, the state layouts.
    - §6, the not-shown list from the server's `notShown`.
    - §7, R9 tokens.
    - The hotspot advice: a separate `TryOnPanel` and `useTryOn`, and never abort a paid POST on unmount.
  - Corrected:
    - §5 "Stale render" copy. Stale means the same character's reference version, the style or the model changed,
      not "another character" (`renderPlan.js:143-146`, `renderLookup.js:49` looks up per character). See A6.
    - §6: the client does not compute the 4-photo selection. The server returns `notShown`
      (`renderPlan.js:93-111`), so there is one source of truth.
  - Rejected: §4 per-account local key. `accountId` lives in `src/features/auth/`, and
    `src/features/auth/boundary.test.ts:62-70` forbids importing it outside `src/main.tsx` (A1).

## Assumptions
Each assumption has a recommended default for Ming. All of them except A8 affect slices 2-3. They are recorded now so
the follow-up plans do not re-ask.

- **A1. Notice acceptance storage.**
  - Default: **per device**. Use `localStorage` key `tu-do-ai-render-notice-v1` with the version tag, so a wording
    change asks again, and the `weatherPlace.ts` try/catch pattern. A blocked storage counts as "not accepted", which
    means the notice is shown each time and never skipped.
  - It is not per account: `accountId` is sealed inside `features/auth` by its boundary test. It is not a server
    flag: that would be a `server/**` and `db/migrations/**` change, so High and a re-gate.
  - Limits: it re-asks on a new device or after storage is cleared, and it is not an audit trail.
  - If Ming wants proof of acceptance or per-account acceptance, that becomes a new server ticket (High) that slice 3
    depends on.
- **A2. "tín dụng" vs "credit".**
  - Default: the notice uses D59 (7) **verbatim**: "Khi bạn bấm "Xem trên nhân vật", ảnh chính của từng món trong bộ
    đồ được gửi tới OpenAI để vẽ một nhân vật 3D mặc bộ đồ đó. Nếu ảnh có người hoặc khuôn mặt, ảnh vẫn được gửi.
    Ảnh vẽ được lưu trong Google Drive của bạn. Mỗi lần vẽ tốn 13 tín dụng."
  - The rest of the UI keeps "credit" (`CREDITS_COPY.cost/balance`). Changing a word means amending D59.
  - Alternative: Ming amends D59 (7) to "13 credit" for consistency. That is a one-line copy change in slice 3.
  - No sentence about training or retention is added until Ming verifies the terms (D59 (2a)).
- **A3. Render client location.**
  - Default: a separate injected client `createHttpAiRender` in `src/data/aiRender.ts`, created in `App.tsx` with
    `useMemo` and passed as `ai.render` to `OutfitsModal`.
  - This is the same pattern as `aiOutfits`, `aiTagging` and `aiCredits` (`App.tsx:53-63`). R1 holds because
    components never call `fetch`, and the slice 1 guard enforces it.
  - It is not a `WardrobeRepo` method, because renders are not item persistence.
  - If Ming reads R1 strictly, add the methods to `WardrobeRepo` instead. That touches `src/data/repo.ts` and
    `repo.http.ts`, which are review triggers for the security auditor.
- **A4. Rule-based cards.**
  - Default: the action appears on **both** AI and rule-based suggestion cards. The ticket says "a suggested outfit",
    and the render needs no AI suggestion.
  - The rule-based `pieces` (`suggest.ts:215`: main + shoes + outer + accessory, at most 5) form a valid shape for the
    server's `arrange()`. A 400 from the server is shown as the generic error.
- **A5. Character picker.**
  - Default: **names only**, no preview images. `/api/characters` returns no picture, and a new server route is out of
    scope.
  - The labels live in `src/constants/characters.ts` (R6): `nu` → "Nhân vật nữ", `nam` → "Nhân vật nam". Ming may
    rename them.
  - Only `ready` characters are offered. A stored id that is unknown or not ready falls back to the first ready one.
  - With no ready character, the panel shows a "chưa sẵn sàng" state and no button.
  - There is one picker at modal level, shown only when renders are available. It is disabled while generating.
- **A6. Stale render.**
  - Server meaning: a ready render exists for this outfit and character, but the character's reference version, the
    style version or the model changed.
  - Default: a normal tap still costs **0** and shows the old picture (`renderCost`, `renderRoute.js:121-123`), with a
    muted hint "Ảnh vẽ theo phiên bản cũ của nhân vật." and an explicit "Vẽ lại · 13 credit". There is no automatic
    redraw (D59 (4), OQ-22).
  - Choosing the other character is a separate lookup, not "stale".
  - Redraw always confirms the cost first ("Vẽ lại sẽ tốn 13 credit và thay ảnh hiện tại."). The old picture stays
    until the new one is ready.
- **A7. Idempotency key rules and TTL** (from `server/ai/paidCall.js:43-70`, `creditMath.js:14`):
  - One key per intent. The fingerprint is `sha256(sorted itemIds + characterId + redraw)`. Normal render and redraw
    are different intents.
  - **Keep the key** when the outcome is unknown: a fetch rejection or network error, an abort or unmount, a page
    reload while generating, 408 `request_timeout`, 500 `internal`, 503 `ai_busy`, 503 `db_unavailable`, or any 5xx
    with an unrecognised code. Replaying the same key returns the committed result, the refunded error, or `ai_busy`.
    It never charges twice.
  - **Mint a new key on the next intent** after a definitive answer:
    - success (`200`);
    - any 4xx (`credits_exhausted`, `welcome_pending`, `rate_limited`, `bad_request`, `not_found`, `not_configured`);
    - 502 `provider_unavailable` or `provider_bad_response`;
    - 503 `ai_cap_reached`.
    A refunded key replays the same error forever (`paidCall.js:58-66`).
  - Retries happen only by tap (D59 (6)).
  - Storage: `localStorage` key `tu-do-render-ops`, a list of at most 10 `{fp, key, createdAt}` entries. It stores no
    item names, only the fingerprint hash. It uses the `weatherPlace.ts` pattern, and blocked storage falls back to
    memory.
  - **TTL 15 minutes.** The server reservation TTL is 10 minutes (`RESERVATION_TTL_MS`, `creditMath.js:14`). After
    that, an unfinished op has been resolved one way or the other. A committed render is then found through the free
    lookup anyway (cost 0, `renderId` set), so a longer client TTL adds nothing.
  - The pure module `src/features/outfits/renderOpKeys.ts` takes injected storage, uuid and clock, and has unit tests
    (slice 2).
- **A8. `server/ai/cutover.test.ts` guard.**
  - Default: **do not edit it**. Its regex at line 78 (`/api\/ai\/render|images\/edits/`) keeps passing, because the
    client builds `` `${base}/ai/render` `` and the rule "no literal `api/ai/render` in src/, comments included" is
    enforced by the new `src/data/aiRender.boundary.test.ts`.
  - The new test holds the positive allowlist (only `aiRender.ts` names `/ai/render` or `/renders/`) and the R1
    `fetch(` guard. This keeps every slice out of the High path.
  - Its comment at line 75 ("nothing in src/ names the render route") becomes imprecise. That goes as a **follow-up**
    to the next server ticket (for example F-711.5.2) to reword it to "client code reaches only the server route,
    never the model".
  - Alternative: relax it in this ticket, as the frontend consult §6 suggests. That touches `server/**`, a **High
    path**, so the orchestrator must then set `Gate: plan-approval`.
- **A9. Render provider type.** `GET /api/ai/credits` sends `render.provider: "openai"`, which is not in
  `AI_PROVIDERS` (`src/shared/ai/catalog.ts:3`, `["claude","gemini"]`). Parse it as the local literal type
  `"openai" | null`. Do not change the shared catalog, because `server/ai/parity.test.ts` compares it with the server.
  No new error codes are added; every render code already exists in `src/shared/ai/errors.ts`.
- **A10. The new CreditView fields are required.** The client and server ship in one image (D20), so an older server
  never answers this client. An absent field reads as `internal`, which is the same as the existing fields.
- **A11. Image loading.** Use `image()` to get a Blob, then make a blob URL in the hook, and revoke it on unmount, on
  redraw replacement, and on modal close. There is no LRU and the image is not reused through `createPhotoLoader`.
  - A failed image load is not a failed render. It shows "Không tải được ảnh. Thử lại" at no cost.
  - The image is loaded only after a tap or a cost-0 view, never on mount.
- **A12. Notice timing.**
  - The notice is shown only before a **paid** tap (`cost > 0`: a new render or a redraw). A free cached view sends no
    photo.
  - "Để sau" sends nothing, and the next paid tap shows the notice again until it is accepted.
  - Accepting stores the flag and then sends the render, so that tap is the explicit tap (AC 1, AC 3).
- **A13. Lookup timing.** The read-only lookup (`GET`, free, no provider call) fires when a card's try-on panel is
  opened ("Xem trên nhân vật" expands it), not on modal mount. A POST fires only from `TAP_RENDER`, `TAP_REDRAW` or
  `TAP_RETRY` handlers, never from an effect keyed on the outfit or character (AC 1).
- **A14. AI off before the preconditions.** Until D59 (2) is met, the OpenAI key stays unset, so
  `render.provider === null`. The panel then shows "Tính năng này chưa sẵn sàng." with the button visible and disabled,
  as a normal state rather than an error. Merging before the preconditions is fine.
- **A15. Dependencies.** F-711.5 (PR #137) and F-711.5.1 (PR #138) are `DONE` in their `ticket.md` and their code is
  in this worktree. This ticket's PRs must merge after them. The `work/backlog.md` row for F-711.5.1 in this worktree
  still says BACKLOG, which is a board lag the orchestrator owns.
- **A16. Hotspots.**
  - Slice 1 edits only `src/data/aiCredits.ts`, plus test fixtures, among shared files.
  - Slice 3 edits `src/features/outfits/OutfitsModal.tsx` (the F-707.4 hotspot), `src/App.tsx` and `src/index.css`.
  - No other open ticket (`IN_PROGRESS`, `REVIEW`, `DONE`) edits these files today. F-711.5.2 is server-only.

## Blocking questions
None. A1, A2, A3 and A8 have defaults that keep the ticket Low/Medium. If Ming overrides A1 (server flag) or A8 (edit
cutover.test.ts), re-gate as noted.

## Split proposal
Estimate for the whole ticket: about 2,000 changed lines (roughly 1,000 production and 1,000 tests), which is far over
one implement/review cycle.

| Slice | Content | Approx. lines | ACs |
|---|---|---|---|
| **F-711.6.1 (this plan)** | Data layer: `src/data/aiRender.ts` and its tests, `CreditView` render fields, the `aiRender.boundary.test.ts` guard | ~450 | slice AC 1-8 |
| F-711.6.2 | Pure try-on logic in `src/features/outfits/`, no UI: `tryOn.ts` (`aiRenderAvailability`, which checks `lookup.cost === 0` first and then `render.provider`, `render.capReached`, welcome and balance < cost; plus the reducer with states idle / looking / ready / needs_notice / generating / done / failed / blocked and tap-only events), `renderOpKeys.ts` (A7), `tryOnPrefs.ts` (character choice A5 and notice flag A1), `src/constants/characters.ts`, and unit tests | ~650 | prepares ticket AC 1, 3, 4 |
| F-711.6.3 | UI: `useTryOn.ts`, `TryOnPanel.tsx` (cost button, notice, states, not-shown list, redraw, image frame), a small edit in `OutfitsModal.tsx` (picker plus a panel per card), `App.tsx` wiring of `ai.render`, `TRYON_COPY` in `src/features/outfits/copy.ts` plus copy tests, `outfit-render*` CSS in `src/index.css`, and component tests `TryOnPanel.test.tsx` / `OutfitsModal.test.tsx` | ~900 | ticket AC 1-5 (if its plan is still over budget, peel redraw and stale into F-711.6.4) |

The ticket's acceptance criteria are met when F-711.6.3 merges. The orchestrator creates the F-711.6.1–.3 rows. This
plan does not edit the board.
