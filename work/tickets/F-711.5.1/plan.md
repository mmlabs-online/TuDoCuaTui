Status: READY

# Plan — F-711.5.1: Render cost lookup and try-on credit flags

## Scope summary
Split of F-711.5, approved by Ming 2026-12-12 (M-64). The split is defined in `work/tickets/F-711.5/plan.md` → Split proposal item 2:

> `GET /api/ai/render?items=<uuid,…>&character=<slug>`: add `GET` to the `allow` of the existing `/api/ai/render`
> match. Read-only: no slot, limiter, Idempotency-Key, Drive or provider call. Parsed with the `parseRenderBody`
> rules (1–5 UUIDs, deduped and lowercased; allow-listed character).
> Response 200: `{ renderId: string|null, stale: boolean, cost: number, notShown: string[] }`. `cost` is 0 when a ready
> render exists or no garment is left; otherwise it is the `outfit_render` price constant (`server/ai/creditMath.js`),
> never a literal.
> Errors: 404 when an item is missing or foreign; 409 `not_configured` when there is no character.
> One shared `resolveRender(pool, userId, itemIds, characterId)` […] used by both POST (`renderRoute.js:113-143`) and
> GET, so the shown cost matches the server by construction.
> `GET /api/ai/credits` adds `costs.outfit_render` and an image-provider status (shared OpenAI key present, and the
> app-wide cap reached for `SHARED_IMAGE`). The exact field names are set at its PLAN. The change is additive […].

D59 (as amended), the parts this ticket relies on:
- (4) "A hit costs 0 and makes no provider call. A style-version or character change does not regenerate renders; a new one is drawn only on tap (OQ-22)." A stale hit is therefore free on a normal tap.
- (5) "Drawing or redrawing a render costs 13 credits." The source is `CREDIT_PRICES.outfit_render` (`server/ai/creditMath.js:10`).
- (2) "Until then the OpenAI shared key stays unset." This ticket only reads whether the key exists (`appKeys.has`). It never opens the key and never calls OpenAI.
- (8) "accessories are left out and listed as not shown": `notShown` comes from `planGarments`, as in POST.

The ticket's Goal: "Let the try-on screen show, before the tap, whether a render costs 13 credits or nothing, and whether the image AI is available, without any server change in F-711.6."

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | The lookup's cost equals what POST would charge for the same items and character (13 new, 0 cached or no garment) (DB test). | `server/ai/renderLookup.db.test.ts` › "lookup cost equals the POST charge: new 13 → POST debits 13; then cached 0 → POST debits 0, same renderId" and › "no garment left (accessories / no primary photo): lookup cost 0, renderId null; POST debits 0" and › "stale render (character bumped): lookup cost 0, stale true; normal POST debits 0". Each test asserts `lookup.cost === balanceBefore - balanceAfter` around the POST. Pure parts: `server/ai/renderPlan.test.ts` › `renderCost` cases. |
| 2 | The lookup makes no provider, Drive, limiter or credit call (test). | `server/ai/renderLookup.db.test.ts` › "lookup is read-only: 0 fetches, 0 Drive reads/creates, no credit_ops / ai_spend_ops / tryon_renders row, balance unchanged" and › "25 lookups do not spend the render rate limit (20/day): a POST afterwards is 200, not 429". Static: `server/ai/cutover.test.ts` › "renderLookup.js never names the provider, Drive, slots, limiter, ledger or claim helpers". |
| 3 | User B gets 404 for user A's items (test). | `server/ai/renderLookup.db.test.ts` › "B's lookup of A's items → 404 not_found; mixed own + foreign → 404; A gets 200". |
| 4 | `/api/ai/credits` returns `costs.outfit_render === 13` and the image key/cap flags (test). | `server/ai/creditsRoute.test.ts` (updated exact-shape test plus the new `render` tests) and `server/ai/creditsRoute.db.test.ts` › "costs.outfit_render 13; render.provider null without an openai key, 'openai' after put; render.capReached true near the cap while text capReached stays false". |

Checks: `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`, all green.

## Ming verification after merge
None. The OpenAI shared key stays unset (D59(2)), so on production the lookup returns `cost: 13` for a new outfit and `/api/ai/credits` returns `render.provider: null`. Nothing here needs a device or a hosted check.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/renderLookup.js` (new) | `resolveRender(pool, userId, itemIds, characterId)` (I/O, see Approach step 2) and `handleRenderLookup(req, res, { ai, pool, userId, query, id, log })` for `GET /api/ai/render`. Imports only `renders.js` (`loadRenderSources`, `findLatestRender`), `renderPlan.js`, `openai.js` (`RENDER_STYLE_VERSION` only), `shared.js` (`KIND_TARGET`), `../http.js`, `../errors.js`. | AC1–AC3 | yes (`server/**`) |
| `server/ai/renderPlan.js` | Add pure `parseRenderQuery(query: string)`, which reuses `parseRenderBody`, and pure `renderCost({ garments, latest }, { redraw })`, which returns `0` or `CREDIT_PRICES.outfit_render` (imported from `./creditMath.js`). Header comment: one line on the lookup. | AC1 (one rule), R8 | yes |
| `server/ai/renderRoute.js` | Lines 113-143: replace the inline `loadRenderSources` → `planGarments` → `current` → `renderCacheKey` → `findLatestRender` block with `resolveRender(...)`, and the two free-answer branches (lines 122-124 and 143) with one `if (renderCost(r, { redraw }) === 0)` branch. Imports: drop `loadRenderSources`, `findLatestRender`, `planGarments`, `isStaleRender` where they become unused; add `resolveRender`, `renderCost`. No other behaviour change. Header line 5: mention the shared resolver. | AC1 "by construction" | yes |
| `server/ai/creditsRoute.js` | `costs` gains `outfit_render: CREDIT_PRICES.outfit_render`. A new `render: { provider: "openai" \| null, capReached: boolean }` object (field names per A1) from `appKeys.has(SHARED_IMAGE.provider)` and `spend.capReached({ provider: SHARED_IMAGE.provider, model: SHARED_IMAGE.model, kind: "outfit_render" })`, in the same `Promise.all` (lines 22-26). Update the header comment (lines 2-4; "no sticker cost" stays true). | AC4 | yes |
| `server/ai/spend.js` | `capReached({ provider, model, kind? })`: when `kind` is given, the estimate is `estimateMicroUsd(provider, model, kind)` (unknown kind → throw, same as `reserve`, lines 96-98); without `kind` it is `cheapestEstimate` as today. Update the typedef (line 39). See A2 for why this is needed. | AC4 (a correct image cap flag) | yes |
| `server/api.js` | Line 45: `allow: "POST"` → `allow: "GET, POST"`. Lines 224-226: `if (method === "GET") return await handleRenderLookup(req, res, { ai, pool, userId, query, id, log });` before the existing `handleRender` call. Add the import. | AC1–AC3 routing | yes. **Hotspot with F-711.5** |
| `server/test/fake-ai.ts` | `fakeSpend.capReached` / `capChecks` type accepts an optional `kind`. Optionally `capReached` takes a per-provider map, `{ capReached?: boolean \| Record<string, boolean> }`, so a unit test can set the text and image flags apart. | AC4 tests | yes |
| `server/ai/renderLookup.db.test.ts` (new) | DB tests for AC1–AC3. Setup copied from `renderRoute.db.test.ts:20-235` (stub Drive with `st.reads` / `st.created`, counting fake fetch, `seed`, `balance`, character `nu` v1, openai key put). It is a separate file so it does not collide with F-711.5's additions to `renderRoute.db.test.ts`. | AC1–AC3 | yes |
| `server/ai/renderPlan.test.ts` | `describe("parseRenderQuery")` and `describe("renderCost")`. | R8 pure logic | yes |
| `server/ai/creditsRoute.test.ts` | Update the exact-shape test (line 76-93: `costs` now has `outfit_render: 13`, plus `render`), the `capChecks` test (line 110-120: now two checks, text without kind and image with kind `outfit_render`) and the `hasCalls` test (line 122-133: `["gemini", "openai"]` in either order). Add the `render` tests (see Tests). | AC4 | yes |
| `server/ai/creditsRoute.db.test.ts` | One new test (see Tests). Also truncate `ai_spend_ops` (already done at line 52). | AC4 | yes |
| `server/ai/spend.test.ts` | Unit tests for `capReached` with `kind`. | A2 | yes |
| `server/ai/spend.db.test.ts` | One DB test for the `capReached` boundary with `kind: "outfit_render"` on the openai row, next to line 185. | A2 | yes |
| `server/ai/cutover.test.ts` | Line 82-86: expect `allow: "GET, POST"`, `handleRender(` still exactly once, `handleRenderLookup(` exactly once in `api.js`. Add the static test on `renderLookup.js` (see Tests). | Routing guard, AC2 | yes |
| `server/README.md` | A new paragraph right after line 164 (the `POST /api/ai/render` paragraph): `GET /api/ai/render?items=…&character=…` (contract, read-only, codes) and the `GET /api/ai/credits` additions (`costs.outfit_render`, `render.provider`, `render.capReached`). It goes in a separate paragraph so F-711.5's route-table edit (line 54) does not conflict. | Docs for the new endpoint | yes |

No other files. `server/ai/renders.js`, `server/photos.js`, `server/items.js`, `server/ai/renderServe.js` and `server/ai/renderRoute.db.test.ts` are F-711.5's and stay untouched. No `src/` change: the client parser `parseCreditView` (`src/data/aiCredits.ts:30-51`) drops extra fields, so the additive credits fields are safe, and F-711.6 adds the client.

## Data model / migration
None. Read-only queries on existing tables (`items`, `item_photos`, `character_refs`, `tryon_renders`, `ai_app_keys`, `ai_spend_ops`) through the existing helpers.

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/ai/render` | Query exactly `items=<uuid>,<uuid>…` (1–5 UUIDs, comma-separated, case-insensitive, deduped) and `character=<slug>` (allow-listed `nu` / `nam`). Each key appears exactly once; any other key, an empty value or a repeated key → 400. No body, no Idempotency-Key. | 200 `{ renderId: string \| null, stale: boolean, cost: number, notShown: string[] }`, `Cache-Control: no-store` (from `sendJson`). `renderId` is the newest ready render of this photo set and character (any version), else `null`. `cost` is `0` when `renderId` is set or no garment is left, else `CREDIT_PRICES.outfit_render` (13). `notShown` is the item ids not drawn (accessories, no primary photo), in request order. | 400 `bad_request` (query rules, or the items do not form a valid outfit: `planGarments` → null, same as POST); 404 `not_found` (an item missing, foreign, archived or outside the outfit categories); 409 `not_configured` (no `character_refs` row); 503 `server_misconfigured` (no AI context, same as POST) / `db_unavailable`; DB errors via `mapDbError`. 405 for other methods, `Allow: GET, POST`. | Signed-in user; RLS through `withUser` (read-only). No same-origin write check (GET). |
| POST | `/api/ai/render` | unchanged | unchanged (refactor only) | unchanged | unchanged |
| GET | `/api/ai/credits` | unchanged | Additive: `credits.costs.outfit_render: 13`; `credits.render: { provider: "openai" \| null, capReached: boolean }`. Existing fields unchanged (`capReached` and `provider` keep meaning the text provider). | unchanged | unchanged |

The lookup answers the cost of a **normal** tap. A redraw always costs `credits.costs.outfit_render`, which the UI reads from `/api/ai/credits`. The lookup takes no `redraw` parameter (A4).

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/renderPlan.test.ts` › "parseRenderQuery: valid → same result as parseRenderBody({itemIds, characterId}) (lowercased, deduped, redraw false)" | Parser parity |
| `server/ai/renderPlan.test.ts` › "parseRenderQuery rejects: missing items or character, empty items, '', 6 ids, a non-uuid, trailing comma, unknown character, repeated key, unknown key (e.g. redraw, userId), percent-encoded comma junk" | Parser edges |
| `server/ai/renderPlan.test.ts` › "renderCost: no garments → 0; latest and not redraw → 0; latest and redraw → CREDIT_PRICES.outfit_render; no latest → CREDIT_PRICES.outfit_render; value equals CREDIT_PRICES.outfit_render (13)" | AC1 rule, R8 |
| `server/ai/renderLookup.db.test.ts` › "lookup cost equals the POST charge: new 13 → POST debits 13; then cached 0 → POST debits 0, same renderId" | AC1 |
| `server/ai/renderLookup.db.test.ts` › "no garment left (accessories / no primary photo): lookup cost 0, renderId null, notShown lists them; POST debits 0" | AC1 |
| `server/ai/renderLookup.db.test.ts` › "stale render (character bumped): lookup cost 0, stale true, renderId = old id; normal POST debits 0" | AC1, OQ-22 |
| `server/ai/renderLookup.db.test.ts` › "pending row only (claim in progress) → lookup renderId null, cost 13" (seed a pending row through `admin`) | AC1 edge: only ready rows count, same as `findLatestRender` |
| `server/ai/renderLookup.db.test.ts` › "lookup is read-only: 0 fetches, 0 Drive reads/creates, no credit_ops / ai_spend_ops / tryon_renders row, balance unchanged" | AC2 |
| `server/ai/renderLookup.db.test.ts` › "25 lookups do not spend the render rate limit (20/day): a POST afterwards is 200, not 429" | AC2 (limiter) |
| `server/ai/renderLookup.db.test.ts` › "B's lookup of A's items → 404 not_found; mixed own + foreign → 404; A gets 200" | AC3 |
| `server/ai/renderLookup.db.test.ts` › "B never sees A's render of the same-shaped outfit: B's own items → renderId null, cost 13" | AC3, cache per user (D59(4)) |
| `server/ai/renderLookup.db.test.ts` › "errors: no character_refs row → 409 not_configured; archived item → 404; bad query → 400 bad_request; invalid outfit (two bottoms… per planGarments rule) → 400; DELETE → 405 Allow: GET, POST" | Contract |
| `server/ai/renderLookup.db.test.ts` › "response and logs never contain a photo id or Drive id; log entry is ai_render_lookup with fixed fields" | Log hygiene |
| `server/ai/cutover.test.ts` › "/api/ai/render is matched GET, POST; GET goes to handleRenderLookup, POST to handleRender" (replaces line 82-86) | Routing |
| `server/ai/cutover.test.ts` › "renderLookup.js never names the provider, Drive, slots, limiter, ledger or claim helpers": source does not match `/openAiRenderCall\|runPaidCall\|renderSlots\|limiter\|readCharacterFile\|storeRenderFile\|getMedia\|claimRender\|\.reserve\(\|\.commit\(\|\.refund\(\|appKeys/` | AC2 static |
| `server/ai/creditsRoute.test.ts` › "200 shape: exact keys […] costs exactly photo_fill, suggest and outfit_render (13); render {provider, capReached}" (update of line 76) | AC4 |
| `server/ai/creditsRoute.test.ts` › "render.provider is 'openai' when has('openai') is true, null when false; independent of the text provider; appKeys.open never called" | AC4 key flag |
| `server/ai/creditsRoute.test.ts` › "render.capReached comes from spend.capReached with SHARED_IMAGE and kind outfit_render; text capReached from SHARED_TEXT without kind; no reserve" | AC4 cap flag |
| `server/ai/creditsRoute.db.test.ts` › "costs.outfit_render 13; render.provider null without an openai key, 'openai' after put; render.capReached true at CAP − imageEstimate + 1 while capReached (text) stays false" | AC4 against real Postgres |
| `server/ai/spend.test.ts` › "capReached with kind: unpriced (gemini, outfit_render) → true without touching the pool; unknown kind throws; without kind openai is true (documents why kind is needed)" | A2 |
| `server/ai/spend.db.test.ts` › "capReached with kind outfit_render: false at CAP − est, true at CAP − est + 1 for the openai row; matches reserve's outcome; inserts no row" | A2 boundary |
| Existing `server/ai/renderRoute.db.test.ts` (whole file, unchanged) | Regression: the POST refactor keeps every behaviour |

## Approach
1. **Pure parts (`renderPlan.js`).**
   - `parseRenderQuery(query)`:
     - `new URLSearchParams(query)`; the keys must be exactly `{items, character}`, each `getAll(k).length === 1`;
     - `items` split on `","`;
     - return `parseRenderBody({ itemIds, characterId })`, so the UUID, count, dedupe, lowercase and character allow-list rules are literally the same code. The `redraw` result is ignored.
   - `renderCost({ garments, latest }, { redraw })`: `garments.length === 0` → 0; `latest && !redraw` → 0; else `CREDIT_PRICES.outfit_render`.
2. **`resolveRender(pool, userId, itemIds, characterId)` in `renderLookup.js`.** Moved from `renderRoute.js:113-141` without changing behaviour.
   - Returns `{ status: "not_found" } | { status: "not_configured" } | { status: "bad_outfit" }`, or `{ status: "ok", character, garments, notShown, photoIds, current, baseKey, latest }`.
   - `current = { characterRef: character.cacheRef, styleVersion: RENDER_STYLE_VERSION, model: KIND_TARGET.outfit_render.model }`.
   - When `garments` is empty it skips `findLatestRender` (`latest: null`, `baseKey: null`), as POST does today.
   - It touches only the DB (two read-only `withUser` transactions, as today).
   - Keep the check order of POST: rows short → not_found, then no character → not_configured, then `planGarments` null → bad_outfit.
3. **POST refactor (`renderRoute.js`).**
   - After `parsed` and the `pool` check: `const r = await resolveRender(...)`, then map the statuses to the same `fail(404/409/400)` as today and set `info.garments` / `info.notShown`.
   - `if (renderCost(r, { redraw }) === 0) return r.latest ? hit(r.latest) : ok({ renderId: null, cached: false, stale: false, notShown })`.
   - The rest (slot, limiter, claim with `r.baseKey` / `redrawClaimKey`, `runPaidCall`, `deleteSupersededRenders(pool, userId, r.photoIds, …)`) is unchanged.
   - `hit` keeps using `isStaleRender(row, r.current)`.
   - The existing `renderRoute.db.test.ts` must pass unmodified.
4. **GET handler (`handleRenderLookup`).**
   - Order: `!ai` → 503 `server_misconfigured`; `parseRenderQuery(query)` null → 400 `bad_request`; `!pool` → 503 `db_unavailable`. This mirrors POST minus the key and body.
   - Then `resolveRender`, and the status → 404 / 409 / 400 mapping.
   - 200 `{ renderId: r.latest?.id ?? null, stale: r.latest ? isStaleRender(r.latest, r.current) : false, cost: renderCost(r, { redraw: false }), notShown }`.
   - DB errors: the same `mapDbError` / `db_error` log as POST, with `route: "/api/ai/render"`.
   - One log line `{ event: "ai_render_lookup", id, code, ms, cache: "hit"|"stale"|"none"|"miss", garments, notShown }` (counts only).
   - No `readJson`, no `rejectUnread` (GET has no body).
5. **Router (`api.js`).**
   - Change the allow string to `"GET, POST"`.
   - Dispatch on `method === "GET"` before `handleRender`.
   - `query` is already in scope (line 142). The same-origin check (line 166-170) already skips GET.
6. **Spend meter (`spend.js`).** `capReached` takes an optional `kind`. With a kind it uses that kind's estimate (the exact rule `reserve` applies, lines 100-110). Without one, behaviour is unchanged, so the text flag and every existing caller are unaffected.
7. **Credits route (`creditsRoute.js`).**
   - Add `appKeys.has(SHARED_IMAGE.provider)` and `spend.capReached({ ...SHARED_IMAGE, kind: "outfit_render" })` to the `Promise.all`.
   - Add `costs.outfit_render` and `render: { provider: hasImageKey ? SHARED_IMAGE.provider : null, capReached: imageCap }`.
   - Still never opens a key or reserves; the existing static test (line 172-178) still passes.
8. **Tests and docs** as listed. Then run the checks.

CLAUDE.md rules:
- R1: no client change. The UI will reach this only through `WardrobeRepo` / the data layer in F-711.6.
- R3 / R4 (read as `withUser` / RLS and Drive per-user folders, per the consult): no Drive id, photo id or key leaves the server. Only item ids the caller sent and a render id come back, and the render id is owner-scoped by RLS.
- R5: the cost is computed, never stored.
- R7: no change beyond this plan.
- R8: the pure parser and cost rule have unit tests.
- R9 / R6: not applicable (no UI).
- High path `server/**`: plan approval required.

## Specialist input used
- **F8** (the pre-tap cost has no server owner): adopted. This ticket is that owner, so F-711.6 keeps "no server changes".
- **R7** (shape, `resolveRender`, the credits additions): adopted as written, with two refinements:
  - (a) a pure `renderCost` that POST's free-answer branch also uses, which makes "by construction" literal;
  - (b) `parseRenderQuery` delegates to `parseRenderBody` instead of copying its rules.
- **F9** (replay of a cascade-deleted renderId): no code needed. The lookup reads only ready rows, so once F-711.5's cascade deletes the row, the lookup answers `renderId: null, cost: 13`. The F-711.6 note "re-query the lookup when the serve route answers 404" stays with F-711.6.
- Consult R7 placement option (b), a new split: adopted (it is this ticket).
- Not adopted here: nothing else in the consult applies to this slice (R1–R6 belong to F-711.5 / F-711.5.2).

## Assumptions
Each has a default. Ming approves them in the plan round or changes one.

- **A1. Field names for the image-provider status in `/api/ai/credits` (plan decision, Ming may rename).**
  - Default:
    ```
    credits.costs.outfit_render: 13
    credits.render: { provider: "openai" | null, capReached: boolean }
    ```
  - `render.provider` mirrors the existing top-level `provider` (the provider name when its shared key is set, else `null`). `render.capReached` mirrors `capReached`, evaluated for `SHARED_IMAGE` and kind `outfit_render`.
  - The existing `capReached` / `provider` keep meaning the text provider, so current clients are unaffected.
  - Why nested: it reads as "the try-on render's availability", matches `outfit_render` / `/api/ai/render`, and leaves room for more render fields without crowding the top level.
  - Alternatives: flat `imageProvider` / `imageCapReached`, or nested `image: { provider, capReached }`.
- **A2. `spend.capReached` needs a `kind` to be correct for OpenAI (finding).**
  - Today `capReached` uses `cheapestEstimate`, which only looks at `USER_KINDS = ["photo_fill", "suggest"]` (`spend.js:49-65`). Those kinds are unpriced on the OpenAI row (`spendPrices.test.ts:75-81`), so `capReached({ provider: "openai", model: SHARED_IMAGE.model })` always returns `true`. The image flag would always say "at cap".
  - Default: an optional `kind` argument. With it, the estimate is that kind's estimate, the exact rule `reserve` uses.
  - Alternative: add `"outfit_render"` to `USER_KINDS`. That gives the same result for both providers today, but it changes a shared constant's meaning and its test (line 159).
- **A3. The lookup reports price, not availability.** For a new outfit it returns `cost: 13` even when POST would refuse:
  - no OpenAI key → 409 from `runPaidCall`;
  - Drive off → 503;
  - at cap;
  - too few credits.
  
  None of those refusals charges anything. Availability comes from `/api/ai/credits` (`render.provider`, `render.capReached`, balance). AC1 compares charges, and a refused POST charges 0 while showing 13. That is consistent with "what the tap costs if it runs". The DB test runs with the key set, as `renderRoute.db.test.ts` does.
- **A4. No `redraw` parameter on the lookup.** A redraw always costs `credits.costs.outfit_render`, and the UI knows when it offers a redraw. `redraw` (like any unknown key) → 400. Alternative: accept `redraw=1` and return `renderCost(r, { redraw: true })`.
- **A5. The lookup has no rate limit of its own.** The ticket says "no limiter". Each call is at most 5 ids and two short indexed read-only transactions, the same DB work as a cache-hit POST, which is also unlimited. Follow-up if abuse ever shows.
- **A6. Errors reuse existing codes** (`bad_request`, `not_found`, `not_configured`, `server_misconfigured`, `db_unavailable`), so there is no `src/shared` / client error-code parity change.
- **Hotspots:**
  - `server/api.js`: F-711.5 (IN_PROGRESS on another branch) adds the `/api/renders/:id` match (near line 86), the `serveRender` dispatch (after line 231) and the item DELETE render cleanup (line 284-289). This ticket edits line 45 and lines 224-226. Expect a rebase whichever lands second. The hunks are separate and the conflict, if any, is trivial.
  - `server/README.md`: F-711.5 edits line 54. This ticket adds a new paragraph after line 164. Low risk.
  - `server/ai/renders.js`, `renderRoute.db.test.ts`, `isolation.db.test.ts` and `api.db.test.ts` are F-711.5's. This ticket does not touch them: its DB tests live in the new `renderLookup.db.test.ts`.
  - Indirect: F-711.5 adds a photo fence to `completeRender`. The new `renderLookup.db.test.ts` seeds real `item_photos` rows through `seed`, so its POST calls stay valid after that lands.
- **Size:** about 150 production lines (new module about 80, the rest small edits) plus about 350 test lines. Fits one cycle.
- **Follow-ups (not in this diff):**
  - F-711.6: `cutover.test.ts:76-79` forbids any `src/` file naming `api/ai/render`. F-711.6 must relax that guard for its data-layer client, so the orchestrator should note it in the F-711.6 ticket.
  - F-711.6: client parsing of `costs.outfit_render` and `render`, and the copy for "AI off / at cap".
  - Optional lookup rate limit (A5).

## Blocking questions
None. A1 (field names) and A2–A4 are defaults approved in the mandatory plan-approval round.

## Split proposal
None. This ticket is already slice 2 of the F-711.5 split.
