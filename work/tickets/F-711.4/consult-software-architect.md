# Consult: software architect, F-711.4 render route

## Findings
F1. **No server-side outfits exist.** `outfits` and `outfit_items` are still "Backlog (v2)" in `docs/data-model.md:68`, and no migration creates them. An outfit is the `itemIds` list that suggest-outfits returns. So the route takes item ids, not an outfit id, and has to check them again on the server. The rules already exist in `arrange()` in `server/ai/outfitSuggest.js:216-253`: one main piece (a one-piece, or top + bottom), at most 1 outer, 1 shoes and 1 accessory. That function is private today. Once the accessory is dropped, those rules also give the D59(8) cap of 4 garments without any extra code.

F2. **runPaidCall commits credits as soon as `call` returns ok** (`server/ai/paidCall.js:182-185`). So "refund on Drive failure" only works if the Drive write and `completeRender` both run inside `s.call`. `call` must then return `{ok:true, result:{renderId}}` only after the row is ready. If `call` throws, the credit is refunded but `spend.settle` never runs, so the spend op stays `reserved` (`paidCall.js:201-209`). `call` must catch everything and return `{ok:false, code}`.

F3. **Spend semantics.** A failure code that is not in `NO_CHARGE_OUTCOMES` (`server/ai/spendPrices.js:147`) leaves the estimate in the meter. That is the required behaviour after a provider call. There is a trap: when `openAiRenderCall`'s own input check fails it returns `bad_request` with zero fetches (`server/ai/openai.js:180-181`), but `bad_request` would still be recorded as spend. Garment checks therefore belong in `getInput`: `!ok` there leads to `abandon("not_sent")`, which releases the estimate.

F4. **A redraw clashes with `unique (user_id, cache_key)`** (`db/migrations/20261212120000_tryon_renders.sql:29`). When a ready row exists for the key, `claimRender` answers `ready`. A same-key redraw then has no pending row to claim, and the CHECK at lines 30-36 forbids a lease on a ready row.

F5. **`claimRender` can return `{status:"busy", row:null}`** (`server/ai/renders.js:89-93`). That happens when the conflicting row is deleted between the insert and the select.

F6. **The header comment in `renders.js:4-6` gives a different order** (reserve before claim) from the ticket (claim before reserve). The ticket's order is better, see R4.

F7. **Timeouts all fit:** credit reservation TTL 10 min (`creditMath.js:14`) > render lease 5 min (`renders.js:12`) > provider 120 s + Drive. But Drive `getMedia` returns a stream and only the headers are timed (`drive.js:482-494`). Garment reads need their own deadline and a byte cap. Otherwise a slow read could outlive the lease, another request could re-claim the key, and two provider calls would follow.

F8. **`openAiRenderCall` drops `usage`** (`openai.js:138-155`), so nothing can be logged yet (F-711.2 security follow-up).

F9. **Memory is higher than the F-711.2 review assumed** (it said about 1 MiB per render). A render holds up to 4 × 2 MiB of garments plus the reference, and the FormData Blobs copy them, so up to about 17 MiB. No render in-flight limiter exists. The other limiters are in `server/app.js:64-97`.

## Recommendations
R1. **Route shape** (AC 6, explicit tap only).
- `POST /api/ai/render`, matched in `server/api.js` beside suggest-outfits.
- `Idempotency-Key` is required, the same as the other paid routes.
- JSON body with a small limit: `{ itemIds: uuid[1..5], characterId: "nu"|"nam", redraw?: boolean }`.
- The body contains no photo, Drive or render ids, and any extra key is rejected.
- Handler `server/ai/renderRoute.js`, following the pattern of `server/ai/suggestOutfits.js`.
- Add a static code-path test, like `cutover.test.ts`, asserting that `openAiRenderCall` is imported only by this module.

R2. **One read-only `withUser` load** (security F-711.1 🟡 x2).
- In one transaction, load the items with their primary photo and `getCharacterRef(client, characterId)`: `items` joined to `item_photos` on `user_id = $1 and id = any($2) and is_primary`.
- Any id that is not found means 404 `not_found` for the whole request, with no charge. Missing and foreign ids look the same.
- Run the `arrange` rules, exported from `outfitSuggest.js`, and assign slots: top, bottom and one-piece → `main`, outer → `outer`, shoes → `shoes`. Accessories and items without a photo go into `notShown`.
- Photo ids and Drive ids come only from this query.
- A missing character row means 409 `not_configured` (an existing code).
- If no garment is left: answer 200 `{renderId:null, notShown}` before any claim or reserve. No charge, and the op key is not touched (AC 5).

R3. **Cache-key builder** (pure, unit-tested, R8).
- `renderCacheKey({photoIds, characterRef, styleVersion, model})` = sha256 hex of canonical JSON `{"v":1,"photos":[sorted],"character":"nu-vN","style":RENDER_STYLE_VERSION,"model":KIND_TARGET.outfit_render.model}`.
- The user scope comes from the unique index and RLS, so it is not hashed.
- This is D59(4) as amended by M-60, using F-711.3's `characterCacheRef`.

R4. **Order (A1 decided as id-vN plus a component fallback; redraw without a migration).** Recommended steps (AC 1-4):
1. Acquire `renderSlots` before any await: `createInFlight({perUser:1,total:2, exempt: ownerSub})`. If none is free, answer 503 `ai_busy` with Retry-After.
2. **Lookup.** Use a new `findLatestRender(pool, userId, photoIds, slug)`: the newest ready row with `photo_ids @> $ids and photo_ids <@ $ids` and `character_ref_id` starting `slug-v`. This uses the existing gin index.
   - On a normal tap, a found row is a **hit**: 0 credits, no provider call. Answer `cached:true`, plus `stale:true` when the row's character version, style version or model differs from the current ones. This is OQ-22: old renders stay until a redraw tap.
   - A slug-only key does not cover this, because a style or model bump would still miss and charge.
3. **Rate limit on a miss only.** Add a `render` entry to `rateLimit.js` LIMITS and GLOBAL_LIMITS.
4. **Claim key.**
   - Normal miss: the base key.
   - Redraw: `sha256(baseKey + ":after:" + latestRow.id)`, or the base key when no row exists. Two concurrent redraws of the same row compute the same key, and the unique index lets only one through.
   - `claimRender`: `ready` on a non-redraw tap is answered as a hit. `busy`, including `row:null`, is answered 503 `ai_busy` with Retry-After 5, with no reserve and no charge. Do not retry inside the route.
5. **`runPaidCall`** (kind `outfit_render`; abort-on-disconnect stays off).
   - `getInput` returns hash = `hashJson({itemIds sorted, characterId, redraw})`.
   - It then reads the reference and garment bytes: a deadline signal of about 30 s in total, a 2 MiB cap while streaming, and a JPEG magic check.
   - Any failure in `getInput` leads to `not_sent`, which refunds the credits and releases the spend estimate.
6. **Inside `call`**, all wrapped so it never throws:
   - `openAiRenderCall` with no client-close signal.
   - Then `storeRenderFile` → `completeRender`.
   - If either throws or `completeRender` returns null (lease lost), call `deleteRenderFiles` for the new file and return `{ok:false, code:"provider_unavailable"}`. Also log a separate `render_store_failed` event with the Drive or DB code. The credits are refunded and the estimate stays in the meter (ticket technical notes).
   - On success return `{ok:true, result:{renderId}}`. That object is the only thing in `credit_ops.result`.
7. **A `finally` in the route**: if a claim was made and not completed, call `abandonRender`, logging and swallowing any error.
   - This one cleanup covers every exit: replay, insufficient credits, cap, key unset, `getInput` failure, provider failure, DB throw.
   - It is also how a replayed op key gets its stored render id back: the claim goes in, the reserve answers `replay`, runPaidCall returns the stored result, and the claim is abandoned. No provider call is made.
8. **After a successful redraw**: best-effort delete of the superseded ready rows for the same photo set and slug, plus their Drive files (`deleteRender` + `deleteRenderFiles`, which logs `render_orphan`). The old render stays usable until the new one is ready (ticket scope).

Update the order comment in `renders.js:4-6` to match.

R5. **Response.** 200 `{ renderId, cached, stale, notShown: itemId[], creditsCharged: 0|13 }`.
- runPaidCall sends `out.result` and `op.result` exactly as stored (`paidCall.js:129, 200`).
- Add a small optional `present(result)` hook to `runPaidCall`, used for both the fresh answer and the replay. Default: identity. That way `credit_ops.result` stays `{renderId}` and the route adds `notShown` and the flags from data it has already loaded.
- The other option is to send `{renderId}` only and have the UI work out "not shown" itself. It is simpler but duplicates the slot rules on the client.
- Errors use the existing codes (402 `credits_exhausted` / `welcome_pending`, 503 `ai_cap_reached` / `ai_busy`, 409 `not_configured`), which is what F-711.6 needs.

R6. **Usage logging** (F-711.2 follow-up). Extend `parseRenderResponse` to return `usage` checked to non-negative integers only: input, output and image tokens. Log them in `done()` together with fixed fields: `event:"ai_render"`, id, code, ms, `cache: hit|stale|miss`, garment count, notShown count, redraw. Never log the cache key, photo ids or Drive ids.

R7. **Size and timing tests.**
- The total outgoing size stays ≤ `MAX_GARMENTS*GARMENT_MAX_BYTES + RENDER_MAX_BYTES` plus the envelope.
- An oversized or non-JPEG stored photo leads to `not_sent`, with zero fetches.
- A constant check: garment read deadline + `OPENAI_EDITS_TIMEOUT_MS` + Drive upload timeout < `RENDER_LEASE_MS` < `RESERVATION_TTL_MS`.

## Risks
- **`runPaidCall` is the F-706 hotspot.** The `present` hook, if adopted, needs regression tests for tag-photo and suggest. Keep the change additive.
- **Replay after deletion.** If F-711.5 deletes the render, replaying the op returns a render id that no longer exists, so the serve route answers 404. Acceptable: the UI taps again with a new key.
- **Photo deleted mid-render.** If a photo is deleted while its render is in flight, `completeRender` still marks the row ready with a photo id that no longer exists. Either F-711.5 sweeps for this, or `completeRender` checks that the photos still exist in the same statement. Flag it to F-711.5.
- **Credit commit failure.** If `credits.commit` throws after the render is ready, the user gets the render for free (the failure goes in the user's favour). Log it.
- **Category change with the same photo.** If an item's category changes but its photo does not, the cache key stays the same while the slot (prompt) changes, and the old render is served. This is acceptable under the letter of D59 (photo ids only). Including the slot in the key would be a deviation from D59.
- **Single-instance limits.** The in-flight limiter is per process. Correctness for concurrent requests rests only on the DB unique claim, so the DB test must use two real connections.

## Open questions
1. A1: confirm "id-vN key + newest-ready fallback by slug, `stale` flag, redraw via a derived key" over a slug-only key. This needs Ming or planner sign-off, because it records the F-711.3 A1 decision.
2. D59(7) notice: should the server enforce that the notice was accepted (a stored per-user flag, or a 409 before the first render)? Or is the gate in the F-711.6 UI enough?
3. Item status: allow any owned item in an outfit category, or only `active` items like suggest does?
4. A Drive failure after the provider call: reuse `provider_unavailable`, or add a new code? A new code means a parity update in `src/shared/ai` and UI copy in F-711.6.
5. Should superseded renders be deleted on a redraw in F-711.4 (R4 step 8), or should all deletion be left to F-711.5?

Files consulted: `server/ai/renders.js`, `server/ai/paidCall.js`, `server/ai/openai.js`, `server/ai/renderFiles.js`, `server/ai/characterStore.js`, `server/ai/characters.js`, `server/ai/suggestOutfits.js`, `server/ai/tagPhoto.js`, `server/ai/outfitSuggest.js`, `server/ai/spendPrices.js`, `server/app.js`, `db/migrations/20261212120000_tryon_renders.sql`, `work/tickets/F-711.1/security-review.md`, `work/tickets/F-711.2/security-review.md`, `work/tickets/F-711.3/plan.md`.
