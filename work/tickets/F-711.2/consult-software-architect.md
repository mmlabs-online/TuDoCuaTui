# Consult: software architect, F-711.2 (OpenAI image-edits adapter)

## Findings
1. **`server/ai/openai.js` only has the key check.** It contains `checkOpenAiKey` (GET `/v1/models`, `redirect: "error"`, pinned host, body cancelled in `finally`). It has no edits call, no error map and no response reading. The pattern to copy is `gemini.js` `geminiJsonCall`: pinned base URL, key only in a header, `redirect: "error"`, `AbortSignal.any([timeout, signal])`, `readCapped` for the body, `finally` cancels the body, and every throw becomes `provider_unavailable`.
2. **The runner is hard-wired to the text provider.** `server/ai/paidCall.js` uses `SHARED_TEXT` three times: `appKeys.open(SHARED_TEXT.provider)` (l.97), `spend.reserve({provider, model})` (l.134-135) and `call({model})` (l.158). Its typedef only allows `kind: "photo_fill" | "suggest"`. Three more points:
   - It aborts the provider call when the client disconnects (l.154-155).
   - It commits `out.result` as JSON into `credit_ops.result` (l.171) and sends that same value as the response body.
   - Its order is provider call → settle spend → commit → `onCommitted`.
3. **Two DB check constraints block a new kind.** `credit_ops.kind` (`db/migrations/20261122120000_credit_ledger.sql:44`) and `ai_spend_ops.kind` (`20261122140000_ai_spend_meter.sql:19`) both allow only `('photo_fill','suggest','sticker')`. F-711.1's `20261212120000_tryon_renders.sql` does not change them. So `outfit_render` needs a new migration (drop and re-add both constraints). That is a High path, and the ticket Scope does not list it.
4. **Credits and spend code only know the old kinds.**
   - `creditMath.js` `CREDIT_PRICES = { photo_fill: 1, suggest: 1, sticker: 10 }` has no `outfit_render`; `credits.reserve` throws on an unknown kind.
   - `spend.reserve` throws unless the kind is in `KIND_CEILINGS`.
   - `estimateMicroUsd` prices text kinds from `inMicroUsdPerMTok` and `outMicroUsdPerMTok`. The only per-image branch is the retired `sticker` (`microUsdPerImage` + `IMAGE_TOKENS_MAX`).
   - `PRICES` has no `openai:` row.
5. **Two places use `USER_KINDS` and `SHARED_TEXT`.** `spend.js` `USER_KINDS = ["photo_fill","suggest"]` feeds `cheapestEstimate`, which `creditsRoute.js:24` uses with `SHARED_TEXT` for the "AI at cap" flag. `appKeys.js:201` also uses `SHARED_TEXT`.
6. **OpenAI is a key provider but not a catalog provider.** `catalog.js` `AI_PROVIDERS = ["claude","gemini"]` is kept equal to the TypeScript tree by `parity.test.ts`. `appKeys.APP_KEY_PROVIDERS` already includes `"openai"`, so `appKeys.open("openai")` works and returns 409 `not_configured` while the key is unset. That 409 is the D59(2) gate.
7. **The error map has no OpenAI function.** `providerErrors.js` has `mapClaudeError` (a generic status map: 401/403/404/429/other) and the Gemini allowlist. `NO_CHARGE_OUTCOMES` releases the spend estimate for `invalid_key`, `key_forbidden`, `model_unavailable`, `provider_rate_limited` and `not_sent`. Every other code, including `provider_bad_response`, stays counted in the meter, which matches D59(6).
8. **The shared response reader cannot take an image.** `readCapped(res, maxBytes)` returns null over the cap, and `gemini.js` caps responses at 64 KiB. F-711.1 already has `renderFiles.js`:
   - `RENDER_MAX_BYTES = 400 KiB` (decoded);
   - `RENDER_MIME_TYPES = [webp, jpeg]`;
   - `checkRenderBytes(bytes, mime)`, which checks size and magic bytes but not dimensions.
9. **A header parser exists, but only in the browser code.** `src/data/imageHeader.ts` `imageDimensions` reads JPEG SOF, PNG and WebP (VP8, VP8L, VP8X) sizes with no dependency. The server cannot import `src/`, which is why `catalog.js` keeps a copy.
10. **F-705 evidence (`work/tickets/F-705/result.md:114-132`):**
    - Medium quality at 1024×1536 gave a constant 1132 output tokens.
    - A reference plus 2 small garments (≤ 292 px) cost 1770–1798 image-input tokens.
    - Rates read 2026-12-08, not re-verified: $8 image in, $5 text in, $30 out per MTok.
    - `platform.openai.com` was blocked by the proxy (403), so WebP/JPEG output support, `output_compression` and an idempotency header were never verified.
    - Production garments are bigger than the spike's: `photoPrep` `ENCODE_STEPS` goes up to 1200 px long edge, and photos are ≤ 2 MiB JPEG.

## Recommendations
- **R-a (AC 1, 4). Pick provider and model per kind on the server, not per caller.** Add `SHARED_IMAGE = { provider: "openai", model: "gpt-image-2.6-flare" }` and a frozen `KIND_TARGET = { photo_fill: SHARED_TEXT, suggest: SHARED_TEXT, outfit_render: SHARED_IMAGE }` to `shared.js`. `runPaidCall` looks the target up from `kind` and passes the same pair to `open`, `spend.reserve` and `call`.
  - Option B is an optional `target` parameter on `PaidCall`. It is more flexible, but a route could pass the wrong pair. Prefer A.
  - Do not add `openai` to `catalog.js` `AI_PROVIDERS`: that is the BYOK/settings list, and it would break the parity with `src/shared/ai`.
  - Regression tests: for `photo_fill` and `suggest`, assert `appKeys.open("gemini")`, `spend.reserve({gemini, SHARED_TEXT.model, kind})` and `call({model})`, with the existing `paidCall.test.ts` and `routes.test.ts` passing unchanged.
- **R-b. Make abort-on-disconnect a per-kind option on the runner.** Default `true` keeps text kinds unchanged; use `false` for `outfit_render`. Once the edit request is sent OpenAI bills it, so aborting wastes about $0.05 and loses the render that D59(6) replay depends on. F-711.4 owns the route, but the runner change belongs here. It must not change text behaviour.
- **R-c (scope, D59(6)). Never put image bytes in `credit_ops.result` or the JSON body.** The adapter returns `{ ok: true, bytes, mimeType }` to the route's `call` callback. In F-711.4 that callback stores the file and returns `{ renderId }` as `result`. The current runner order (call → settle → commit) already lets a storage failure refund credits while the spend stays charged. Write this boundary into the plan so the F-711.4 route has a clear interface to use.
- **R-d. Put the adapter in `server/ai/openai.js`** (one module per provider host, as the ticket note asks), next to `checkOpenAiKey`:
  - `OPENAI_EDITS_URL = "https://api.openai.com/v1/images/edits"`, `POST`, `redirect: "error"`, timeout about 120 s combined with the caller's signal, Bearer header only.
  - Multipart via the global `FormData` and `Blob` (Node 22 built-ins, D48).
  - Fields: `model`, `prompt` (a module constant plus a `RENDER_STYLE_VERSION` that F-711.4's cache key uses), `image[]` with the reference first and then up to 4 garments, `size=1024x1536`, `quality=medium`, `n=1`, `output_format=webp` (or `jpeg`), `output_compression` (about 75, tuned so the output fits 400 KiB).
  - Do not send `user`, `input_fidelity`, `stream`, or any idempotency header unless the live docs confirm one.
  - No loop and no retry. Test that a mocked fetch is called exactly once on 200, 4xx, 5xx, a thrown error, timeout and an oversize body.
- **R-e (AC 2). Check inputs inside the adapter before any fetch** (defence in depth; F-711.4 checks again before the reserve):
  - reference is WebP or JPEG and ≤ `RENDER_MAX_BYTES`;
  - 1–4 garments, each JPEG (`FF D8 FF`) and ≤ 2 MiB (`photos.js` `MAX_BYTES`);
  - total outgoing bytes ≤ 0.4 + 4 × 2 MiB;
  - otherwise return `{ ok: false, code: "bad_request" }` with zero fetches.
  - Test: build the multipart and assert the field names and order. The only text field is the constant prompt; there is no free-text parameter in the signature.
- **R-f (AC 3). Response handling:**
  - Error bodies use the 8 KiB cap.
  - Success cap `MAX_IMAGE_RESPONSE_BYTES`, derived from `RENDER_MAX_BYTES`: `ceil(400 KiB / 3) × 4 ≈ 546 KB` of base64 plus envelope, so about 640 KiB. Export it and test the relation.
  - Require `data` to be an array of length 1 with a string `b64_json`.
  - Validate base64 strictly (regex and length % 4) before `Buffer.from`, because Node's decoder accepts junk silently.
  - Then call `checkRenderBytes(bytes, mimeFor(output_format))` (reuse it, do not duplicate it) and check dimensions are exactly 1024×1536.
  - Every failure returns `provider_bad_response`, so the spend stays charged and credits are refunded. The adapter has no storage access, which by construction gives "rejected without storing anything".
  - For dimensions, add a small server-side parser covering JPEG and WebP (for example `server/imageHeader.js`, ported from `src/data/imageHeader.ts`), with optional fixture parity tests. Do not change `checkRenderBytes` itself: F-711.1 tests depend on it.
- **R-g (error mapping). Add `mapOpenAiError(status, code)` in `providerErrors.js`,** reading only an allowlisted `error.code` and never `message`:
  - 401 → `invalid_key`, 403 → `key_forbidden`, 404 → `model_unavailable`, 429 → `provider_rate_limited`, anything else → `provider_unavailable`.
  - 429 with `insufficient_quota` (console cap or billing): see Open questions.
  - 400 `moderation_blocked` stays `provider_unavailable` (charged, pessimistic) unless the docs say it is free.
  - No new `AiErrorCode`: that would need the `src/shared/ai/errors.ts` parity change and is out of scope (R7).
- **R-h (AC 5, D53). Price table:**
  - Add a `KIND_CEILINGS.outfit_render = { imageInputTokens, textInputTokens, outputTokens }` entry and an `outfit_render` branch in `estimateMicroUsd`. It requires image-specific fields: `imageInMicroUsdPerMTok`, `textInMicroUsdPerMTok`, `imageOutMicroUsdPerMTok`.
  - Name the OpenAI row's fields differently from the text fields, so `estimateMicroUsd("openai", m, "suggest")` returns null and a text model row cannot price a render (fail closed both ways). Leave the `sticker` branch alone (R7).
  - Example pessimistic ceiling until live docs give a formula: 5 images × 2,000 = 10,000 image-in, 1,000 text-in, 1,600 out. That is about $0.080 + $0.005 + $0.048 ≈ $0.133 per render.
  - Test that an unpriced model returns `unpriced` → 503 `server_misconfigured` before `call` runs; the runner already does this.
  - Do not add `outfit_render` to `USER_KINDS`. `creditsRoute`'s cap flag is text-only, and changing it belongs to F-711.4 or F-711.6.
- **R-i (credits).** Add `CREDIT_PRICES.outfit_render = 13` (D59(5)). Do not add it to `creditsRoute`'s `costs` (F-711.6).
- **R-j (D48).** No image library: base64 and header parsing are pure JS, and the provider does the compression.

## Risks
- **The migration is High and not in the ticket's Scope.** Without it the first `outfit_render` reserve fails on the check constraint. Either add it here (expand-only, rollback note) or move the new kind to F-711.4. Ming must apply it.
- **The output format is unverified.** If `gpt-image-2.6-flare` cannot return WebP/JPEG or ignores `output_compression`, the output is a PNG of about 1.7 MB, which the cap and `checkRenderBytes` reject on every call: a guaranteed charge with no result. The ticket says to stop and ask Ming. The proxy may block the docs again (it did in F-705), so Ming may have to paste them.
- **The pessimistic estimate is much higher than the credit price.** About $0.13 in the meter against 13 credits ($0.052) cuts the $20/month cap to roughly 150 renders, shared with text. Too low a ceiling breaks D53's "pessimistic"; too high starves the cap.
- **The row uses unverified rates.** A row with 2026-12-08 rates under `PRICE_VERSION "2026-12-08"` makes the model "priced" before Ming confirms the live price (D59(2c)). Today the unset key is the only remaining gate.
- **A disconnect aborts a billed call** if R-b is skipped: wasted spend and no replay.
- **Base64 on the heap:** about 640 KiB string plus about 400 KiB buffer per call. That is fine at one render per user in flight, but F-711.4 should cap concurrency (slots, like `tagSlots`).
- **Faces in garment photos** can trigger moderation 400s, counted as charged (pessimistic).

## Open questions (for the planner, Ming where noted)
1. Does the `credit_ops`/`ai_spend_ops` kind migration belong in F-711.2 (makes it High with a migration) or in F-711.4? (Ming)
2. Should the price row ship now with the 2026-12-08 rates, or be left out (unpriced, so refused) until Ming enters the live price? The AC wants a row; D59(2c) says Ming enters the live price. (Ming)
3. What per-image input-token ceiling? Is the OpenAI image-token formula for 1200 px JPEGs and a 1024×1536 reference readable live? If not, is the about $0.13 pessimistic estimate acceptable against the cap? (Ming)
4. Should 429 `insufficient_quota` (console cap reached) map to `provider_rate_limited` (retry-looking UX) or `key_forbidden` (owner-fixable)? Both count as no-charge.
5. Prompt: purely fixed, or fixed plus server-generated slot labels from category enum ids (for example "image 4 = shoes"; F-705 saw footwear ignored)? The AC says "fixed prompt, no user free text", and enum-derived labels arguably fit.
6. WebP or JPEG, and which `output_compression` keeps 1024×1536 under 400 KiB? This needs one live sample after Ming sets the key, so the cap is checked after merge.

Files: `server/ai/openai.js`, `server/ai/paidCall.js`, `server/ai/shared.js`, `server/ai/spendPrices.js`, `server/ai/spend.js`, `server/ai/creditMath.js`, `server/ai/providerErrors.js`, `server/ai/readCapped.js`, `server/ai/renderFiles.js`, `server/ai/creditsRoute.js`, `server/ai/catalog.js`, `src/data/imageHeader.ts`, `db/migrations/20261122120000_credit_ledger.sql`, `db/migrations/20261122140000_ai_spend_meter.sql`, `work/tickets/F-705/result.md`.

## Orchestrator note (2026-12-12)
A web-fetch of `platform.openai.com/docs/api-reference/images/createEdit` and `/docs/guides/image-generation` failed (host not allowed in this session), so WebP/JPEG output, `output_compression` and an idempotency header are still unverified.
