Status: READY

# Plan — F-711.4: Render route with cache, credits and dedupe

High path (`server/**`): plan approval by Ming. Assumptions A1–A14 below each have a proposed default, so Ming can
approve them in one round. A different answer changes one constant or one step, not the shape of the plan.

## Scope summary
- `docs/feature-list.md` F-711 (line 357): "**F-711.4 Render route:** builds the cache key, then does a cache lookup,
  a credit reserve, an in-flight dedupe, one provider call, storage and a commit; refund on failure; idempotency key
  via the existing `credit_ops` replay."
- F-711 AC (lines 362–366):
  - "A render is generated only after an explicit tap. No background, import, suggestion or batch flow sends a
    garment photo or calls the image model (test on the code paths)."
  - "Cache key = the sorted set of garment photo ids (immutable … D59(4) as amended by M-60) + the character
    reference id + the style version + the model, scoped to the caller. A hit makes no provider call and costs 0."
  - "Each garment source is the item's primary photo (`is_primary`). Items with no photo are left out, the screen
    lists them as not shown, and if no garment photo remains there is no call and no charge."
  - "No automatic retry … A failed call refunds the user's credits; its estimate stays in the spend meter unless the
    provider confirms no charge (D53)."
  - "the same idempotency key replays the stored result, and two concurrent requests with the same cache key from
    the same user produce exactly one provider call (DB test)."
- `work/decisions.md` D59 (binding, amended by M-60):
  - (4) "Cache key = sorted … garment photo ids + character reference id + style version + model, per user, never
    shared across users (RLS). A hit costs 0 and makes no provider call. A style-version or character change does
    not regenerate renders; a new one is drawn only on tap (OQ-22)."
  - (5) "Drawing or redrawing a render costs 13 credits … Too few credits → nothing sent."
  - (6) "One provider call per tap, no automatic retry. The client idempotency key replays the stored result
    (`credit_ops`); concurrent requests for the same user and cache key make exactly one provider call."
  - (8) "At most 4 garment photos per render (main pieces, outer, shoes); accessories are left out and listed as not
    shown. The stored photo is sent as it is, with the outgoing size capped by a test."
  - (2) Precondition: "Until then the OpenAI shared key stays unset."
- OQ-22 (feature list line 407): "old renders stay until a redraw tap."
- Ticket scope: order "cache hit → pending claim on (user, cache key) → paid call (reserve, one provider call,
  commit) → Drive write → row ready; refund on failure; `credit_ops` result stores only the render id."
  "Explicit redraw: charged, old render kept until the new one succeeds." Technical note: "If a Drive write fails
  after the provider call, credits are refunded; the provider spend stays in the meter."
- Security follow-ups carried into this ticket:
  - F-711.1: resolve `photoIds` under `withUser`, take no Drive or render id from the client, and check photo
    ownership.
  - F-711.2: add a render concurrency limit and log `usage` tokens.
  - Already done in F-711.2: the capped provider read.
  - Left for F-711.5: `nosniff` and the exact Content-Type on the serve route, and the maintenance policy.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Same idempotency key → replay of the stored render id, no second provider call or charge | `renderRoute.db.test.ts` › "redraw replay: same Idempotency-Key twice → same renderId, 1 OpenAI fetch, 13 credits debited once, no pending row left" and › "normal tap replay after success → same renderId (served as hit), 1 fetch, debited once" and › "replay of a refunded key → same error code, 0 extra fetches". `paidCall.test.ts` › "replay passes {replay:true} to getInput and sends present(op.result)" |
| 2 | Two concurrent requests for the same user and cache key → exactly one provider call | `renderRoute.db.test.ts` › "two app instances on one DB (two processes), same user and items, different keys, fetch held open → exactly 1 OpenAI fetch; the other answers 503 ai_busy with Retry-After 5 and is not charged" and › "two concurrent redraws of the same render → 1 fetch". The existing `renders.db.test.ts` "5 concurrent claims" stays green |
| 3 | Cache hit costs 0 and makes no provider call | `renderRoute.db.test.ts` › "second normal tap → 200 {cached:true, stale:false}, same renderId, 0 fetches, balance unchanged, no credit_ops row, no ai_spend_ops row" and › "after the character version bump → hit with stale:true, 0 fetches (OQ-22)" |
| 4 | Provider failure refunds the user's credits; the spend estimate stays in the meter | `renderRoute.db.test.ts` › "OpenAI 500 → 502 provider_unavailable, balance restored, credit_ops refunded, ai_spend_ops settled with the charged outcome, no tryon_renders row" and › "Drive createFile throws after the provider call → 502 provider_unavailable, refunded, spend charged, no row, log render_store_failed" and › "garment over 2 MiB in Drive → not_sent: refunded, spend released, 0 fetches" |
| 5 | No garment photo → no call, no charge; items without photos are reported as not shown | `renderRoute.db.test.ts` › "all items without a primary photo → 200 {renderId:null, notShown:[all]}, 0 fetches, no credit_ops / ai_spend_ops / tryon_renders row" and › "top+bottom with photos, shoes without, accessory with photo → 2 garments sent, notShown = [shoes, accessory]". `renderPlan.test.ts` › planGarments cases |
| 6 | Garment cap and outgoing size cap enforced; the request is sent only from this route on an explicit tap | `renderPlan.test.ts` › "no valid outfit gives more than 4 garments (all category combinations)". `openai.test.ts` › "buildRenderForm total size ≤ MAX_GARMENTS·GARMENT_MAX_BYTES + RENDER_MAX_BYTES + 64 KiB". `renderRoute.db.test.ts` › "5 item ids that do not form a valid outfit → 400, 0 fetches". `cutover.test.ts` › "openAiRenderCall is referenced only by openai.js and renderRoute.js; handleRender only by api.js; /api/ai/render matched POST-only; no src/ file calls it" |

Plus checks: `pnpm format:check`, `pnpm typecheck`, `pnpm test` (DB tests run where `dbAvailable`), `pnpm build`.

## Ming verification after merge
None can run before the D59(2) preconditions, because the OpenAI shared key stays unset (the route answers 409
`not_configured` and nothing is sent). After Ming meets the preconditions and sets the key:
1. Signed in, in the browser console, on two suggested-outfit item ids:
   `fetch('/api/ai/render',{method:'POST',headers:{'content-type':'application/json','Idempotency-Key':crypto.randomUUID()},body:JSON.stringify({itemIds:[…],characterId:'nu'})}).then(r=>r.json())`.
   Expected: 200 `{renderId, cached:false, stale:false, notShown:[…]}`, and the balance drops by 13.
2. Repeat the call with a new key. Expected: `cached:true`, and the balance is unchanged.
3. Check the server log: the `ai_render` line has `usage` token counts. Compare them with the 2,000-tokens-per-garment
   assumption (F-711.2 note). The render file appears in the user's Drive folder with `app=tudo-render`.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/renderPlan.js` (new) | Pure: `parseRenderBody`, `planGarments`, `renderCacheKey`, `redrawClaimKey`, `renderRequestHash`, `isStaleRender`, timing constants `GARMENT_READ_DEADLINE_MS`, `RENDER_STORE_BUDGET_MS` | Cache key, garment eligibility and cap (R8, AC 5, 6) | **High** |
| `server/ai/renderPlan.test.ts` (new) | Unit tests for the above | R8 | **High** |
| `server/ai/renderRoute.js` (new) | `handleRender`: the route, following `server/ai/suggestOutfits.js:38-158` | AC 1–6 | **High** |
| `server/ai/renderRoute.db.test.ts` (new) | Route against real Postgres via `createApp`, with a stub Drive and a counting fake fetch | AC 1–5, isolation | **High** |
| `server/ai/renders.js` | Add `loadRenderSources`, `findLatestRender`, `deleteSupersededRenders`. Fix the order comment at lines 4-6 | Read-only load (F-711.1 follow-ups), fallback lookup (A1), redraw cleanup (A5) | **High** |
| `server/ai/renders.db.test.ts` | Tests for the three new functions | R8 | **High** |
| `server/ai/paidCall.js` | Additive: optional `present(result)` hook (default identity) used at lines 129 and 200. `getInput` receives `{replay: boolean}` (line 124 → `true`, line 157 → `false`) | `credit_ops.result` stays `{renderId}` (ticket); a replay must not read garment bytes from Drive (A8) | **High** |
| `server/ai/paidCall.test.ts` | Hook and flag tests. Existing tag and suggest tests stay unchanged | F-706 hotspot regression | **High** |
| `server/ai/openai.js` | Export `checkRenderInputs({reference, garments})` (the check now in `buildRenderForm`, lines 87-107, which then calls it). `parseRenderResponse` and `openAiRenderCall` also return `usage` (validated non-negative integers or null) | Pre-check in `getInput` so bad input is `not_sent` (consult F3); usage logging (F-711.2 follow-up) | **High** |
| `server/ai/openai.test.ts` | `checkRenderInputs`, `usage` parse, form size bound | AC 6, R8 | **High** |
| `server/ai/readCapped.js` | Add `readBytesCapped(stream, maxBytes)` → `Uint8Array \| null` (cancels the reader when over the cap) | Garment and reference reads need a byte cap (consult F7) | **High** |
| `server/ai/readCapped.test.ts` (new, or extend an existing test) | Under, at and over the cap; abort mid-stream | R8 | **High** |
| `server/ai/outfitSuggest.js` | Export the existing `arrange` (line 216) unchanged | Server re-check of the outfit shape, which also gives the 4-garment cap (consult F1) | **High** |
| `server/ai/rateLimit.js` | `render` entry in `LIMITS` (lines 13-18) and `GLOBAL_LIMITS` (lines 22-27) | A10 | **High** |
| `server/ai/routes.js` | `AiContext` typedef (line 18): `renderSlots`, limiter kind `"render"` | Types | **High** |
| `server/app.js` | `renderSlots: createInFlight({ perUser: 1, total: 2, exempt: ownerSub })` in `aiContext` (lines 82-100) | Render concurrency limit (F-711.2 follow-up, consult F9) | **High** |
| `server/api.js` | `match`: `POST /api/ai/render` (beside lines 40-42). Dispatch `handleRender(req, res, { ai, pool, drive, folders, userId, id, log })` beside lines 217-219 | Route | **High** |
| `server/ai/cutover.test.ts` | `renderRoute.js` added to the runner test (lines 50-57). New code-path test for AC 6 | AC 6 | **High** |
| `server/README.md` | One paragraph for `POST /api/ai/render` after line 162 | Docs parity with the other AI routes | No |

## Data model / migration
None. The redraw design (A1) works with the existing `unique (user_id, cache_key)` and the gin index on `photo_ids`
(`db/migrations/20261212120000_tryon_renders.sql:29,39`).

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| POST | `/api/ai/render` | Header `Idempotency-Key` (required, `isValidOpKey`). JSON body ≤ 1 KiB, exactly `{ itemIds: uuid[1..5], characterId: "nu"\|"nam", redraw?: boolean }`. Any other key → 400. No photo, Drive or render ids are accepted | 200 `{ renderId: uuid \| null, cached: boolean, stale: boolean, notShown: uuid[] }` (`notShown` is in request order) | 400 `bad_request` (key, body, not a valid outfit), 413, 404 `not_found` (any id missing, foreign, not active or not an outfit category; no charge), 409 `not_configured` (character not generated, or the OpenAI key unset), 402 `credits_exhausted` / `welcome_pending`, 429 `rate_limited`, 503 `ai_busy` (Retry-After 5), `ai_cap_reached`, `server_misconfigured` (no AI context, Drive or price), `db_unavailable`, 502 `provider_unavailable` / `provider_bad_response`, 422 / 429 provider codes, 500 `internal` | Signed-in user. Same-origin write check in `api.js:162-166` |

Cost: 13 credits only when a render is drawn (`cached:false` and `renderId` not null). A replay of a committed key
answers the stored `{renderId}`, presented as `cached:false`.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `renderPlan.test.ts` › "parseRenderBody: valid body; ids lowercased and deduped; 0 or 6 ids, non-uuid, extra key, unknown characterId, non-boolean redraw, non-object → null" | R1 body rules |
| `renderPlan.test.ts` › "planGarments: top+bottom+outer+shoes+accessory → slots main,main,outer,shoes; accessory in notShown" | D59(8), slots |
| `renderPlan.test.ts` › "planGarments: dress/set/ao_dai → main; item without a primary photo or with a photo that has no drive_file_id → notShown; none left → garments []" | AC 5 |
| `renderPlan.test.ts` › "planGarments: 2 tops, top without bottom, dress+top, 2 shoes, 2 outer → null" and › "no valid outfit gives more than 4 garments (all category combinations)" | AC 6 cap |
| `renderPlan.test.ts` › "renderCacheKey: 64 hex; independent of photo order; changes with each photo id, characterRef, styleVersion and model; fixed known vector; no user id input" | D59(4) |
| `renderPlan.test.ts` › "redrawClaimKey(base, rowId): 64 hex, ≠ base, deterministic, differs per rowId and base" | A1 redraw |
| `renderPlan.test.ts` › "renderRequestHash: independent of itemIds order; differs with characterId and redraw" | Replay hash |
| `renderPlan.test.ts` › "isStaleRender: false on equal ref/style/model; true when any one differs" | OQ-22 flag |
| `renderPlan.test.ts` › "GARMENT_READ_DEADLINE_MS + OPENAI_EDITS_TIMEOUT_MS + RENDER_STORE_BUDGET_MS < RENDER_LEASE_MS < RESERVATION_TTL_MS" | Consult F7 timing |
| `openai.test.ts` › "checkRenderInputs: same accept/reject table as buildRenderForm; buildRenderForm returns null exactly when it fails" | Consult F3 |
| `openai.test.ts` › "buildRenderForm with 4 × 2 MiB garments + 400 KiB reference: serialised size ≤ MAX_GARMENTS·GARMENT_MAX_BYTES + RENDER_MAX_BYTES + 64 KiB" | AC 6 size cap (D59(8)) |
| `openai.test.ts` › "parseRenderResponse: usage {input_tokens, output_tokens, input_tokens_details.image_tokens} → integers; missing, negative, float or string → usage null; image still accepted" | F-711.2 follow-up |
| `readCapped.test.ts` › "readBytesCapped: returns bytes ≤ cap; over cap → null and the reader is cancelled; an aborted stream rejects" | Consult F7 |
| `paidCall.test.ts` › "present hook transforms the fresh answer; credits.commit still gets the raw result" | Hotspot |
| `paidCall.test.ts` › "replay: getInput({replay:true}), present(op.result) sent; fresh: getInput({replay:false}); default present is identity (tag and suggest bodies unchanged)" | Hotspot, AC 1 |
| `renders.db.test.ts` › "loadRenderSources: own active outfit-category items with the primary photo only; foreign, archived, bikini ids absent; non-primary photos ignored; character row and cacheRef in the same read-only transaction" | F-711.1 follow-ups |
| `renders.db.test.ts` › "findLatestRender: exact photo set (subset and superset do not match), slug prefix only (nu ≠ nam), newest ready_at, pending ignored, other user's row never returned" | A1 |
| `renders.db.test.ts` › "deleteSupersededRenders: deletes the same user, photo set and slug except keepId; returns {id, drive_file_id}; leaves the other slug, the other user and pending rows" | A5 |
| `renderRoute.db.test.ts` › AC 1–5 tests named in the table above | AC 1–5 |
| `renderRoute.db.test.ts` › "explicit redraw on a ready render → 13 credits, 1 fetch, new renderId; the old row and file stay until the new one is ready, then both are deleted" | Ticket scope, A5 |
| `renderRoute.db.test.ts` › "redraw whose derived key is already ready (raced) → answered as a hit, 0 fetches" | A1 |
| `renderRoute.db.test.ts` › "completeRender returns null (lease lost, simulated by deleting the pending row from the stub fetch) → new Drive file deleted, refunded, spend charged" | Consult F7 |
| `renderRoute.db.test.ts` › "B sends A's item ids → 404 not_found, 0 fetches, 0 Drive reads, no rows" | D32 isolation, F-711.1 follow-up |
| `renderRoute.db.test.ts` › "OpenAI key unset → 409 not_configured, no pending row left, no credit_ops row" | D59(2) |
| `renderRoute.db.test.ts` › "character not generated → 409 not_configured before any claim" | R2 |
| `renderRoute.db.test.ts` › "a second render while one is in flight for the user (same instance) → 503 ai_busy; a cache hit for another outfit still answers 200" | A9 |
| `renderRoute.db.test.ts` › "insufficient credits → 402 credits_exhausted, 0 fetches, pending claim abandoned" | D59(5) |
| `renderRoute.db.test.ts` › "logs: ai_render carries only fixed fields; no cache key, photo id, Drive id or Idempotency-Key in any log line" | Logging rule |
| `cutover.test.ts` › "openAiRenderCall referenced only in openai.js and renderRoute.js; handleRender imported only by api.js; renderRoute.js uses runPaidCall and calls no reserve/commit/refund/settle itself" | AC 6, R1 runner rule |

## Approach
1. **Pure module `renderPlan.js`** (R8, unit tests first):
   - `parseRenderBody(v)` → `{itemIds, characterId, redraw} | null`. Exact keys. Ids are lowercased and deduped
     (reuse the `uuidList` pattern from `outfitSuggest.js:58`). `characterId` is checked with `isCharacterId` from
     `characters.js`.
   - `planGarments(rows, arrange)`:
     - `rows` are `{itemId, category, photoId|null, driveFileId|null}`.
     - Run the exported `arrange`. If it returns null, answer `null` (400).
     - Slots: top, bottom, dress, set, ao_dai → `main`; outer → `outer`; shoes → `shoes`. Accessories go into
       `notShown`, and so do items with no primary photo or no `drive_file_id`.
     - Garments keep the `arrange` order (main, outer, shoes), so the prompt order is stable.
   - `renderCacheKey({photoIds, characterRef, styleVersion, model})` = `hashJson({v:1, photos:[...sorted],
     character, style, model})`, a fixed key order. The user is not hashed: the scope comes from the unique index and
     RLS (consult R3).
   - `redrawClaimKey(baseKey, latestRowId)` = sha256 of `${baseKey}:after:${latestRowId}`.
   - `renderRequestHash({itemIds, characterId, redraw})` hashes the sorted ids.
   - `isStaleRender(row, current)`.
2. **`renders.js` additions** (each one `withUser`, parameterised, scoped by `user_id = $1`):
   - `loadRenderSources(pool, userId, itemIds, characterId)`: one read-only transaction.
     - The items query: `items i left join item_photos p on p.item_id = i.id and p.user_id = $1 and p.is_primary
       where i.user_id = $1 and i.id = any($2::uuid[]) and i.status = 'active' and i.category = any($3)`, with $3 =
       `SUGGEST_CATEGORIES`.
     - In the same transaction, `getCharacterRef(client, characterId)` (`characterStore.js:64`).
     - Returns `{rows, character}`.
   - `findLatestRender(pool, userId, photoIds, slug)`: the newest `state='ready'` row with `photo_ids @> $2 and
     photo_ids <@ $2` and `character_ref_id ~ ('^' || $3 || '-v[0-9]+$')`, ordered by `ready_at desc limit 1`. It
     returns `id, character_ref_id, style_version, model`, never the Drive id.
   - `deleteSupersededRenders(pool, userId, photoIds, slug, keepId)`: deletes ready rows, `returning id,
     drive_file_id`. The Drive ids that `deleteRenderFiles` gets therefore come only from an RLS-scoped row (F-711.1
     🟡).
   - Replace the order comment at lines 4-6 with the order below.
3. **`readBytesCapped`** in `readCapped.js`: reads a web stream into a Uint8Array and cancels the reader once it
   goes past the cap. Caps: garments `GARMENT_MAX_BYTES`, reference `RENDER_MAX_BYTES`. Both reads take one
   `AbortSignal.timeout(GARMENT_READ_DEADLINE_MS = 30_000)`, which is passed to `drive.getMedia` and so aborts the
   body as well (`drive.js:481-505`).
4. **`openai.js`**:
   - Extract `checkRenderInputs` from `buildRenderForm` with no change in behaviour.
   - Add `usage` to the success result of `parseRenderResponse` / `openAiRenderCall`: `{inputTokens, outputTokens,
     imageTokens}` as non-negative safe integers, or `null`. Nothing else in the body is read.
5. **`paidCall.js`** (additive, F-706 hotspot):
   - `present?: (result) => unknown` is applied at the two `sendJson(res, 200, …)` sites. `credits.commit` still
     stores the raw `out.result`.
   - `getInput` receives `{replay}`. Tag and suggest ignore it.
6. **`renderRoute.js` `handleRender`**:
   - It uses `reject`/`fail`/`done` like `suggestOutfits.js:39-52`. `done` logs
     `{event:"ai_render", id, code, ms, cache:"hit"|"stale"|"miss"|"none", garments, notShown, redraw, usage?}`.
   - Steps:
     1. `ai` null → 503 `server_misconfigured`. Idempotency-Key invalid → 400. `readJson` with a limit of 1 KiB, then
        `parseRenderBody`, else 400. `pool` null → 503 `db_unavailable`.
     2. `loadRenderSources`. If fewer rows than ids → 404 `not_found`. If the character is null → 409
        `not_configured`. If `planGarments` returns null → 400 `bad_request`.
     3. No garments → 200 `{renderId:null, cached:false, stale:false, notShown}`. No claim, reserve or op key.
     4. Base key from `photoIds` + `character.cacheRef` + `RENDER_STYLE_VERSION` + `KIND_TARGET.outfit_render.model`.
     5. `latest = findLatestRender(…, slug = characterId)`. On a normal tap with `latest` → 200 hit
        `{renderId: latest.id, cached:true, stale: isStaleRender(...)}`. No slot, limiter or op key is used (A1).
     6. `drive` or `folders` null → 503 `server_misconfigured`. Acquire `ai.renderSlots`, else 503 `ai_busy`
        Retry-After 5. Then `ai.limiter.check(userId, "render")`, else 429.
     7. Claim key: on a redraw with `latest` → `redrawClaimKey(base, latest.id)`; otherwise the base key. Then
        `claimRender` with meta `{cacheKey, photoIds, characterRefId: cacheRef, styleVersion, model}`. `ready` → answer
        as a hit with that row. `busy` (including `row:null`) → 503 `ai_busy` Retry-After 5. No retry inside the
        route.
     8. `runPaidCall({kind:"outfit_render", unread: () => false, present, getInput, call})`:
        - `getInput({replay})` → hash = `renderRequestHash`. When `replay` is true it returns at this point.
          Otherwise it reads the reference (`readCharacterFile`) and the garments (`drive.getMedia`), each through
          `readBytesCapped` under the deadline, then runs `checkRenderInputs`. Any failure → `{ok:false, status:502,
          code:"provider_unavailable"}`, which runPaidCall settles as `not_sent`: refund and spend released (consult
          F3). The log carries `render_input_failed` with the Drive code.
        - `call({key, model})` never throws (try/catch around everything):
          - `openAiRenderCall({fetch: ai.fetch, key, model, reference, garments})`, with no client-close signal.
            `!ok` → return its code.
          - Then `storeRenderFile({drive, folders, userId, renderId: claim.row.id, bytes, mimeType})` →
            `completeRender`. A throw or a null result → `deleteRenderFiles` for the new file only, log
            `render_store_failed` with the code, and return `{ok:false, code:"provider_unavailable"}`. Credits are
            refunded and the estimate stays (A4).
          - Success → `{ok:true, result:{renderId}}`. This is all that `credit_ops.result` holds.
        - `present(result)` → `{renderId: result.renderId, cached:false, stale:false, notShown}`.
     9. `finally`: if a claim was made and not completed → `abandonRender`, with errors logged and swallowed. This
        covers every exit, including replay, 402, cap, key unset, `getInput` failure, provider failure and DB throw.
        Then release the slot.
     10. After `runPaidCall` returns, if this request completed a render and the call did not throw →
         `deleteSupersededRenders(…, keepId = new id)` + `deleteRenderFiles`, best effort and logged (A5).
   - DB errors are handled like `suggestOutfits.js:149-154`.
7. **Wiring**: `rateLimit.js`, `routes.js` typedef, `app.js` `renderSlots`, `api.js` match and dispatch,
   `server/README.md`.

Rules:
- **R1**: the server side only. No client code, so no `WardrobeRepo` change (F-711.6 adds it).
- **R2/D32**: no migration. Every query runs under `withUser` with RLS forced.
- **R3**: the key goes only through `runPaidCall` → `call` → `Authorization`. Nothing secret is logged or returned.
- **R4**: photos are read only through Drive ids from the RLS-scoped query. Renders are written only into the
  caller's folder (`storeRenderFile`).
- **R5**: nothing derived is stored. `stale` is computed.
- **R7**: no serve route, no deletion cascade on item or photo delete, no UI.
- **R8**: unit and DB tests as listed.
- **D48**: no decode or re-encode. Only size and magic checks.
- **D59(2)**: with the key unset, the route answers 409 before anything is sent.

## Specialist input used
`consult-software-architect.md`:
- **Adopted**:
  - R1: the route shape, the code-path test.
  - R2: one read-only load, 404 for a missing or foreign id, `arrange` exported, a free answer when no garment is
    left.
  - R3: the cache-key builder.
  - R4: the fallback lookup, the derived redraw key, a `busy` claim → 503, everything inside `call`, the `finally`
    abandon, the superseded cleanup.
  - R5: the `present` hook, and existing error codes only.
  - R6: usage logging with fixed fields.
  - R7: the size and timing tests.
  - F2/F3: `call` never throws, and input checks run in `getInput`.
  - F5: `row:null` is treated as busy.
  - F6: the comment is fixed.
  - F7: a deadline and a byte cap on the reads.
  - F9: the in-flight limiter.
- **Adjusted**:
  - R4 step 1: the render slot is taken **after** the cache lookup, not before any await. A hit stays free and fast
    while the user has another render in flight. A hit makes no provider call and holds no garment bytes, so it
    needs no slot.
  - R4 step 5: `getInput` also gets `{replay}`, so a replay does not read 5 Drive files just to compare a hash
    (A8).
  - R5: `creditsCharged` is dropped from the response, because the cost follows from `cached` (13 or 0) and the UI
    reads the balance from `/api/ai/credits`.
- **Rejected**: none.
- **Risks carried**:
  - Category change with the same photo → the old render is served (within the letter of D59(4); recorded in A12).
  - Photo deleted mid-render → F-711.5 (A13).
  - Credit commit failure after the row is ready → the user gets a free render, logged by the runner.
  - The in-flight limiter is per process, so correctness rests on the DB claim. That is why the DB test uses two app
    instances.

## Assumptions
Each assumption needs Ming's approval in one round. Each one has a proposed default.

- **A1. Cache lookup, stale and redraw (consult OQ 1; records the F-711.3 A1 decision).**
  - **Default:**
    - The claim and dedupe key is the full D59(4) key (photo ids + `nu-vN` + style version + model).
    - The **lookup** on a normal tap returns the newest ready render for the same photo set and character slug at
      any version, style or model. It answers `cached:true` with `stale:true` when one of those three differs.
    - A new render is drawn only on a normal tap with no render at all, or on an explicit `redraw:true` tap.
    - A redraw claims `sha256(base + ":after:" + latestId)`, so two concurrent redraws of the same render make one
      call. No migration.
    - This follows OQ-22 ("old renders stay until a redraw tap") and D59(4) ("does not regenerate; a new one is drawn
      only on tap").
  - *Alternative:* an exact-key lookup only. Then an owner's character regenerate or a style bump makes the next
    normal tap cost 13 credits without a redraw. That is simpler, but it surprises users and goes against OQ-22.
  - *Alternative:* a slug-only key. A style or model bump would still miss and charge.
- **A2. AI notice gate D59(7) (consult OQ 2).**
  - **Default:** the gate lives in the F-711.6 UI, with no server flag. This is the precedent of the D56 photo-fill
    notice, which is client-side (`src/features/items/useAiFill.ts`).
  - A server-side flag needs a migration (High) and an endpoint, so it would be a separate ticket. F-711.6's
    technical note already says to re-gate if a server flag is wanted.
- **A3. Item status (consult OQ 3).**
  - **Default:** only `active` items in `SUGGEST_CATEGORIES`, the same as suggest (`items.js:209`).
  - Any other id (archived, bikini/other, foreign, missing) → 404 `not_found` for the whole request, with no
    charge. The render never silently shows a different outfit.
- **A4. Error code for a Drive or DB failure after the provider call (consult OQ 4).**
  - **Default:** reuse 502 `provider_unavailable`, and log a separate `render_store_failed` event with the Drive or
    DB code. Credits are refunded and the estimate stays in the meter (ticket technical note).
  - This avoids a new code in `catalog.js`, `src/shared/ai` (parity test) and F-711.6 copy.
  - *Alternative:* a new `render_store_failed` (502) code plus a parity update.
- **A5. Superseded renders on redraw (consult OQ 5).**
  - **Default:** delete them in F-711.4, best effort, **after** the new render is ready and committed.
    - Scope: same user, photo set and character slug; the other character's renders are kept.
    - Order: the row first via `deleteSupersededRenders`, then the Drive file via `deleteRenderFiles`, which logs
      `render_orphan` on failure.
  - Otherwise superseded renders would pile up unseen, because F-711.5 only deletes on an item, photo or account
    delete.
  - *Alternative:* keep them and leave all deletion to F-711.5 (an extra sweep rule there).
- **A6. Response shape.** **Default:** `{renderId, cached, stale, notShown}`.
  - `credit_ops.result` stays `{renderId}` through the additive `present` hook.
  - A replay re-computes `notShown` from the current load.
  - *Alternative:* return `{renderId}` only, with the UI working out `notShown` (duplicates the slot rules on the
    client).
- **A7. Garment input failure before the provider call** (oversized or non-JPEG stored file, Drive read error or
  timeout, a reference read failure).
  - **Default:** answer 502 `provider_unavailable` to the client, settled as `not_sent`: credits refunded, spend
    released, zero fetches.
  - A stored garment over 2 MiB cannot exist for photos uploaded through `photos.js` (`MAX_BYTES`, line 17), but
    legacy or relocated files are not trusted.
- **A8. `getInput({replay})`.** **Default:** an additive argument on `runPaidCall`. On a replay the render route
  computes only the hash and reads nothing from Drive.
- **A9. Concurrency limit.**
  - **Default:** `renderSlots` = 1 per user, 2 in total, with the owner exempt from the total (the same shape as
    `suggestSlots`). This bounds garment memory to about 17 MiB × 3 (consult F9).
  - The slot is taken only on a cache miss.
- **A10. Rate limit.** **Default:** `render` 20 per 24 h per user and 200 per 24 h globally (the owner skips the
  global limit). It is consumed only on a cache miss.
  - Credits (13 each) and the $20 cap remain the real bound.
- **A11. Character reference bytes.** **Default:** read from Drive on every miss. There is no in-memory cache (the
  F-711.3 consult suggested one as optional). Misses are paid and rare, so a cache is not worth the code.
- **A12. Category change with the same photo** serves the old render (the slot is not in the key, per the letter of
  D59(4)). **Default:** accept it. A redraw fixes it.
- **A13. Follow-ups for F-711.5, not in this diff (R7):**
  - A photo deleted while its render is in flight can leave a ready row that points to a deleted photo; the sweep
    should cover it.
  - The serve route needs `nosniff` and the exact Content-Type (F-711.1 / F-711.2 notes).
  - F-711.6 needs the pre-tap cost (13 or 0, F-711.6 AC 2). No read-only lookup endpoint exists after this ticket.
    **Default:** the F-711.5 planner adds a `GET` lookup next to the serve route, or F-711.6 re-gates.
- **A14. Size and split.**
  - The estimate is about 450 production lines plus about 650 test lines, above the ~400-line guide.
  - **Default:** keep one ticket. The pure module, store helpers and runner hook have no consumer without the route,
    and every piece is High anyway.
  - See the split proposal if Ming prefers two PRs.

Hotspots: no other ticket is `IN_PROGRESS`, `REVIEW` or `DONE` (`work/backlog.md:150`). `server/ai/paidCall.js` is the
F-706 runner. F-711.5 will later edit `server/ai/renders.js`, `server/api.js` and `server/README.md`.

## Blocking questions
None.

## Split proposal
None by default (A14). If Ming prefers smaller PRs:
- **F-711.4a:** `renderPlan.js`, `readBytesCapped`, `checkRenderInputs` + usage, the `paidCall` hooks, the
  `renders.js` helpers, with their unit and DB tests. Nothing is reachable from HTTP.
- **F-711.4b:** `renderRoute.js`, the wiring (`api.js`, `app.js`, `rateLimit.js`, `routes.js`), the route DB tests,
  the cutover test and the README.

This plan would then cover F-711.4a first, and AC 1–6 would be verified in F-711.4b.
