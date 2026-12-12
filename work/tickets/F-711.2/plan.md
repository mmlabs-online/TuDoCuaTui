Status: READY

# Plan — F-711.2: OpenAI image-edits adapter

Gate: plan-approval (High paths `server/**` and `db/migrations/**`). Ming can override any default in
`## Assumptions` (A1–A8) when he approves this plan. None of them blocks planning; see A1 for why the unverified
output format is an assumption with a post-merge check and not a stop.

## Scope summary
- `docs/feature-list.md` F-711.2 (l.355): "**F-711.2 OpenAI image adapter:** `/v1/images/edits` with
  `gpt-image-2.6-flare`; inputs are the character reference and the garment photos; output is 1024x1536 at medium
  quality; a compressed output format comes from the provider (WebP or JPEG), with no server re-encode (D48). Adds a
  priced row to the F-706.2 price table. No automatic retry."
- `docs/feature-list.md` F-711 preconditions (l.353): "F-711 tickets may be built and merged before then, but the
  OpenAI shared key stays unset, so no render route can call the provider."
- D59(1): "Try-on renders use OpenAI `gpt-image-2.6-flare` via `POST /v1/images/edits`, 1024×1536, quality medium,
  one call per outfit; inputs are a shared character reference render plus the outfit's garment photos. Text
  suggestions stay on the current provider; the OpenAI key is a second shared key (D52, OQ-10)."
- D59(2): "(c) confirmed the live price and entered it in the price table (unpriced models are refused, D53). Until
  then the OpenAI shared key stays unset."
- D59(3): "The whole garment photo is sent [...] The prompt tells the model to ignore the person."
- D59(4) (as amended by M-60): renders "stored compressed with no server re-encode (D48)"; the cache key includes the
  "style version + model".
- D59(5): "Drawing or redrawing a render costs 13 credits [...] The spend meter counts the model's pessimistic
  estimate (D53)."
- D59(6): "One provider call per tap, no automatic retry. [...] A failed call refunds the user's credits; its
  estimate stays in the meter unless OpenAI confirms no charge."
- D59(8): "At most 4 garment photos per render (main pieces, outer, shoes) [...] The stored photo is sent as it is,
  with the outgoing size capped by a test."
- D53: "unpriced models are refused"; "App-wide cap $20/month counted with pessimistic per-model estimates".
- D48 (via the ticket): no server image dependency.
- Ticket Scope bullets 1–4 and AC 1–5 (`work/tickets/F-711.2/ticket.md`).

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | One adapter call makes exactly one provider request; no retry on any error (mocked fetch). | `server/ai/openai.test.ts` › "openAiRenderCall: exactly one fetch on 200, 400, 401, 429, 500, throw, timeout, oversize body"; grep shows no loop around `fetch` in `openai.js`. |
| 2 | The outgoing request contains only the reference image, ≤ 4 garment images within the size cap, and the fixed prompt; no user free text. | `openai.test.ts` › "multipart: fields and order are model, prompt, image[] (reference first, then garments), size, quality, n, output_format, output_compression" and "input checks: 0 or 5 garments, non-JPEG garment, garment > 2 MiB, reference > RENDER_MAX_BYTES or not WebP/JPEG → bad_request with zero fetches" and "every possible prompt is built only from module constants" (enumerates the slot alphabet). The function signature has no string parameter that reaches the body except `key` (header) and `model`. |
| 3 | Responses above the image cap or with wrong magic bytes/dimensions are rejected without storing anything. | `openai.test.ts` › "response checks → provider_bad_response: body over MAX_IMAGE_RESPONSE_BYTES, non-JSON, data not length 1, missing/non-string b64_json, invalid base64, decoded > RENDER_MAX_BYTES, PNG/wrong magic, 1024×1024 or unreadable header"; static test "openai.js imports no Drive, renders or DB module" (no storage path exists in the adapter). |
| 4 | Existing text kinds (`photo_fill`, `suggest`) behave exactly as before. | `paidCall.test.ts` › "photo_fill/suggest: open('gemini'), spend.reserve({gemini, SHARED_TEXT.model, kind}), call({model: SHARED_TEXT.model})" and "photo_fill: client close still aborts the provider signal"; all existing `paidCall.test.ts`, `routes.test.ts`, `tagPhoto.test.ts`, `outfitSuggest.test.ts`, `spendPrices.test.ts`, `spend.test.ts`, `creditsRoute.test.ts` pass unchanged except the listed parity edits. `pnpm test`. |
| 5 | An unpriced model is refused before any call (D53); the new price row is pessimistic for 1 + 4 input images. | `paidCall.test.ts` › "outfit_render with spend reserve 'unpriced' → 503 server_misconfigured, call never invoked, credits refunded"; `spendPrices.test.ts` › "openai row prices outfit_render as ceil(image-in) + ceil(text-in) + ceil(out) = 133_000 µUSD", "openai row returns null for photo_fill/suggest; text rows return null for outfit_render; unknown openai model → null", "KIND_CEILINGS.outfit_render.imageInputTokens >= 5 × 2_000 and outputTokens >= 1_132 (F-705 observed)". |

Checks: `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` all green (R8).

## Ming verification after merge
1. **Before setting the OpenAI shared key** (together with D59(2)(c), the live-price step): read the live
   `/v1/images/edits` reference and image-generation guide for `gpt-image-2.6-flare` and confirm (or paste into this
   ticket, since the agent proxy blocks `platform.openai.com`):
   - `output_format=webp` (or `jpeg`) is supported and `output_compression` is accepted (A1, A8);
   - multiple input images use the field name `image[]`;
   - the image-input token formula and the rates in the new `openai:gpt-image-2.6-flare` row (A3, A4);
   - the 429 `error.code` for a reached console cap / billing limit (`insufficient_quota`, A6);
   - whether an idempotency header exists (A1; not sent by this plan).
   If anything differs, a follow-up ticket fixes the adapter or the row **before** the key is set.
2. Apply the new migration `db/migrations/20261212130000_outfit_render_kind.sql` with the release (Ming's step,
   guardrail: agents never apply migrations to production).
3. After the key is set and F-711.3/F-711.4 exist: the first live render is a WebP of exactly 1024×1536 and ≤ 400 KiB
   (otherwise every call is charged and rejected), and the console cost per render is ≤ the meter estimate
   ($0.133).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `db/migrations/20261212130000_outfit_render_kind.sql` (new) | Drop and re-add `credit_ops_kind_check` and `ai_spend_ops_kind_check` with `'outfit_render'` added; header with expand-only note and manual rollback. | `credit_ops.kind` (`20261122120000_credit_ledger.sql:44`) and `ai_spend_ops.kind` (`20261122140000_ai_spend_meter.sql:19`) reject a new kind; the parity tests (`credits.test.ts:38-47`, `spend.test.ts:96-105`) tie the code tables to the DB list (A2). | **Yes** |
| `db/migrations/README.md` | One line describing the new migration. | Keeps the migration index current. | **Yes** |
| `server/ai/shared.js` | Add `SHARED_IMAGE = { provider: "openai", model: "gpt-image-2.6-flare" }` and frozen `KIND_TARGET = { photo_fill: SHARED_TEXT, suggest: SHARED_TEXT, outfit_render: SHARED_IMAGE }`. | Scope bullet 3 ("a kind can use a provider/model other than the shared text model"); consult R-a. | **Yes** |
| `server/ai/paidCall.js` | Look up the target from `kind` (l.97, l.133-137, l.156-161 use it instead of `SHARED_TEXT`); unknown kind throws before any I/O; typedef `kind` adds `"outfit_render"`; `ABORT_ON_CLIENT_CLOSE` map (`photo_fill`/`suggest` true, `outfit_render` false) guards l.154-155; header comment updated. | Scope bullet 3; consult R-a, R-b. | **Yes** |
| `server/ai/openai.js` | Add `OPENAI_EDITS_URL`, `OPENAI_EDITS_TIMEOUT_MS = 120_000`, `RENDER_STYLE_VERSION = 1`, `RENDER_PROMPT_BASE`, `GARMENT_SLOTS`, `SLOT_LABELS`, `RENDER_OUTPUT` (`{ format: "webp", mimeType: "image/webp", compression: 75 }`), `GARMENT_MAX_BYTES`, `MAX_IMAGE_RESPONSE_BYTES`, `buildRenderPrompt`, `buildRenderForm`, `parseRenderResponse`, `openAiRenderCall`. `checkOpenAiKey` (l.13-32) unchanged. | Scope bullets 1, 2, 4; ticket note "`server/ai/openai.js` exists: the plan checks what it covers" (it only has `checkOpenAiKey`, consult finding 1). | **Yes** |
| `server/ai/imageHeader.js` (new) | Dependency-free `imageDimensions(bytes)` for JPEG (SOF) and WebP (VP8, VP8L, VP8X), ported from `src/data/imageHeader.ts:21-61` (PNG not needed). | AC 3 dimension check; `checkRenderBytes` (`renderFiles.js:29-44`) checks size and magic only; the server cannot import `src/` (D48: no image library). | **Yes** |
| `server/ai/providerErrors.js` | Add `openAiErrorCodeOf(body)` (allowlisted `error.code`, never `message`) and `mapOpenAiError(status, code)`. | Scope bullet 4; consult R-g. | **Yes** |
| `server/ai/spendPrices.js` | `KIND_CEILINGS.outfit_render = { imageInputTokens: 10_000, textInputTokens: 1_000, outputTokens: 1_600 }`; row `"openai:gpt-image-2.6-flare": { imageInMicroUsdPerMTok: 8_000_000, textInMicroUsdPerMTok: 5_000_000, imageOutMicroUsdPerMTok: 30_000_000 }`; an `outfit_render` branch in `estimateMicroUsd` (l.72-104) before the text branch; comments citing F-705 `result.md:125-131`. `sticker` branch untouched. | Scope bullet 3, AC 5; consult R-h. | **Yes** |
| `server/ai/creditMath.js` | `CREDIT_PRICES` (l.6) adds `outfit_render: 13`. | D59(5), OQ-17; consult R-i. | **Yes** |
| `server/ai/openai.test.ts` | New `describe` blocks for the adapter (see Tests). | AC 1–3. | **Yes** |
| `server/ai/imageHeader.test.ts` (new) | Parser tests plus fixture parity with `src/data/imageHeader.ts`. | AC 3. | **Yes** |
| `server/ai/providerErrors.test.ts` | `mapOpenAiError` / `openAiErrorCodeOf` cases. | Scope bullet 4. | **Yes** |
| `server/ai/spendPrices.test.ts` | Price and ceiling tests for `outfit_render`. | AC 5. | **Yes** |
| `server/ai/paidCall.test.ts` | Per-kind target, abort option, unpriced, timeout bound tests; `fakeRes` gains a real `once`/emit. | AC 4, AC 5. | **Yes** |
| `server/ai/credits.test.ts` | l.38-47: read the **effective** `credit_ops` kind list (latest migration that re-adds `credit_ops_kind_check`, else the original file). | Parity test would otherwise compare against the stale original list. | **Yes** |
| `server/ai/spend.test.ts` | l.96-105: same change for `ai_spend_ops_kind_check`. | Same. | **Yes** |
| `server/ai/creditMath.test.ts` | l.14-16: expected `CREDIT_PRICES` adds `outfit_render: 13`. | Existing equality test. | **Yes** |
| `server/ai/credits.db.test.ts`, `server/ai/spend.db.test.ts` | One case each: a reserve with kind `outfit_render` inserts (runs where the DB tests run). | Proves the constraint names in the migration were right. | **Yes** |

Not changed (deliberately): `server/ai/catalog.js` (`AI_PROVIDERS` stays `["claude","gemini"]`, parity with
`src/shared/ai`), `server/ai/spend.js` (`USER_KINDS` stays text-only), `server/ai/creditsRoute.js` (`costs` stays
text-only, F-711.6), `server/ai/renderFiles.js` (F-711.1, reused not edited), `server/ai/readCapped.js` (already takes
`maxBytes`), `server/ai/appKeys.js` (`"openai"` already in `APP_KEY_PROVIDERS`), `src/**`.

## Data model / migration
`db/migrations/20261212130000_outfit_render_kind.sql`:
```sql
-- F-711.2 (D59(5)): allow the outfit_render kind in the credit ledger and the spend meter.
-- Expand-only: an older image never writes outfit_render, so a rollback to an older image is safe.
-- Manual rollback (never run automatically; only while no outfit_render row exists):
--   alter table credit_ops drop constraint credit_ops_kind_check,
--     add constraint credit_ops_kind_check check (kind in ('photo_fill', 'suggest', 'sticker'));
--   (same for ai_spend_ops / ai_spend_ops_kind_check)
alter table credit_ops drop constraint credit_ops_kind_check;
alter table credit_ops add constraint credit_ops_kind_check
  check (kind in ('photo_fill', 'suggest', 'sticker', 'outfit_render'));
alter table ai_spend_ops drop constraint ai_spend_ops_kind_check;
alter table ai_spend_ops add constraint ai_spend_ops_kind_check
  check (kind in ('photo_fill', 'suggest', 'sticker', 'outfit_render'));
```
- The original column checks are unnamed, so Postgres named them `<table>_<column>_check`. No `if exists`: a wrong
  name must fail the migration, not leave the old check in place. The implementer confirms the names with the DB
  tests (`credits.db.test.ts`, `spend.db.test.ts`).
- No new table, so RLS is unchanged and the migrator's forced-RLS guard (`server/migrator.js:117-132`) is unaffected.
  `sticker` stays in both lists (it is in `CREDIT_PRICES`/`KIND_CEILINGS`; removing it is out of scope, R7).
- Tables are small (one row per paid call); the check re-validation is a short scan.

## API contract
None. No route changes. The internal adapter contract that F-711.4 will use:

```js
openAiRenderCall({
  fetch, key, model,                       // model comes from the runner's KIND_TARGET, never from a request
  reference: { bytes: Uint8Array, mimeType: "image/webp" | "image/jpeg" },
  garments: Array<{ bytes: Uint8Array, slot: "main" | "outer" | "shoes" }>,  // 1..4, JPEG
  signal?: AbortSignal, timeoutMs?: number,
}) => Promise<
  | { ok: true, bytes: Buffer, mimeType: "image/webp" }
  | { ok: false, code: "bad_request" | "invalid_key" | "key_forbidden" | "model_unavailable"
                    | "provider_rate_limited" | "provider_unavailable" | "provider_bad_response" }
>
```
Boundary for F-711.4 (consult R-c, written down here, built there): image bytes never go into `credit_ops.result` or
a JSON body. The route's `call` callback stores the bytes (`storeRenderFile`) and returns `{ ok: true, result: { renderId } }`.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `openai.test.ts` › "openAiRenderCall: exactly one fetch on 200, 400, 401, 429, 500, network throw, timeout, oversize body" | AC 1 |
| `openai.test.ts` › "POSTs to the pinned OPENAI_EDITS_URL with redirect 'error', Bearer header only, no Idempotency-Key / user / stream / input_fidelity" | AC 1, R3, D59(1) |
| `openai.test.ts` › "multipart: fields and order are model, prompt, image[] ×(1+n) reference first, size=1024x1536, quality=medium, n=1, output_format=webp, output_compression=75" | AC 2, D59(1) |
| `openai.test.ts` › "input checks → bad_request with zero fetches: 0 or 5 garments, non-JPEG garment, garment > GARMENT_MAX_BYTES, empty bytes, reference not WebP/JPEG or > RENDER_MAX_BYTES, unknown slot" | AC 2, D59(8) |
| `openai.test.ts` › "max outgoing image bytes = RENDER_MAX_BYTES + 4 × GARMENT_MAX_BYTES; GARMENT_MAX_BYTES === photos.js MAX_BYTES" | AC 2, D59(8) "size capped by a test" |
| `openai.test.ts` › "every possible prompt is built only from module constants (all slot combinations of 1–4) and tells the model to ignore the person" | AC 2, D59(3) |
| `openai.test.ts` › "MAX_IMAGE_RESPONSE_BYTES >= ceil(RENDER_MAX_BYTES / 3) × 4 + envelope and <= 1 MiB" | AC 3 |
| `openai.test.ts` › "response checks → provider_bad_response: body over cap, non-JSON, data not an array of length 1, missing or non-string b64_json, base64 with junk characters or length % 4 ≠ 0, decoded > RENDER_MAX_BYTES, PNG bytes, JPEG bytes when WebP was asked, WebP 1024×1024, unreadable header" | AC 3 |
| `openai.test.ts` › "200 with a valid 1024×1536 WebP → ok, bytes equal the decoded fixture, mimeType image/webp" | AC 3 |
| `openai.test.ts` › "error status → mapOpenAiError, reading at most 8 KiB, never the message" | Scope bullet 4 |
| `openai.test.ts` › "static: openai.js imports no drive, renders, renderStore or db module; no while/for loop around fetch" | AC 1, AC 3 |
| `openai.test.ts` › existing `checkOpenAiKey` tests unchanged | regression |
| `imageHeader.test.ts` › "JPEG SOF0/SOF2, WebP VP8, VP8L, VP8X → width/height; truncated or garbage → null" | AC 3 |
| `imageHeader.test.ts` › "same results as src/data/imageHeader.ts imageDimensions on the JPEG/WebP fixtures" | port parity |
| `providerErrors.test.ts` › "mapOpenAiError: 401 invalid_key, 403 key_forbidden, 404 model_unavailable, 429 provider_rate_limited, 429 + insufficient_quota → key_forbidden, 400 moderation_blocked / 500 / 503 → provider_unavailable" | Scope bullet 4, A6 |
| `providerErrors.test.ts` › "openAiErrorCodeOf: allowlisted code only; unknown, non-string, message-only, non-object → 'other'; never throws" | R3 log hygiene |
| `spendPrices.test.ts` › "openai row prices outfit_render as 80_000 + 5_000 + 48_000 = 133_000 µUSD, an integer ≥ 1" | AC 5 |
| `spendPrices.test.ts` › "openai row → null for photo_fill, suggest, sticker; every text row → null for outfit_render; unknown openai model → null" | AC 5, fail closed |
| `spendPrices.test.ts` › "KIND_CEILINGS.outfit_render: imageInputTokens ≥ 5 × 2_000, textInputTokens ≥ 1_000, outputTokens ≥ 1_132 (F-705 observed)" | AC 5 pessimism |
| `spendPrices.test.ts` › "the openai row and KIND_CEILINGS.outfit_render are frozen" | consistency with l.24 test |
| `paidCall.test.ts` › "photo_fill and suggest: open('gemini'), spend.reserve({gemini, SHARED_TEXT.model, kind}), call({model: SHARED_TEXT.model})" | AC 4 |
| `paidCall.test.ts` › "outfit_render: open('openai'), spend.reserve({openai, gpt-image-2.6-flare, outfit_render}), call({model: SHARED_IMAGE.model}), credits reserve:outfit_render" | Scope bullet 3 |
| `paidCall.test.ts` › "photo_fill: res 'close' during the call aborts the signal; outfit_render: it does not, and the result is still committed" | AC 4, consult R-b |
| `paidCall.test.ts` › "outfit_render with spend reserve 'unpriced' → 503 server_misconfigured, call never invoked, credits refunded" | AC 5 |
| `paidCall.test.ts` › "outfit_render with appKeys.open 409 not_configured → 409, no reserve, no call" | D59(2) gate |
| `paidCall.test.ts` › "unknown kind throws before appKeys.open" | fail closed |
| `paidCall.test.ts` › "OPENAI_EDITS_TIMEOUT_MS + BODY_TIMEOUTS.totalMs < RESERVATION_TTL_MS" | reservation outlives the call |
| `paidCall.test.ts` › "CREDIT_PRICES.outfit_render === 13 (D59(5))" | Scope bullet 3 |
| `creditMath.test.ts` › existing equality test updated to include `outfit_render: 13` | D59(5) |
| `credits.test.ts` / `spend.test.ts` › "effective migration kind check lists exactly Object.keys(CREDIT_PRICES / KIND_CEILINGS)" | DB/code parity |
| `credits.db.test.ts` / `spend.db.test.ts` › "reserve with kind outfit_render succeeds" | migration correctness |

## Approach
1. **Migration** (High). Write the file above. Update `credits.test.ts:38-47` and `spend.test.ts:96-105` to take
   the kind list from the latest migration that contains `add constraint <table>_kind_check check (kind in (...))`,
   falling back to the original file. Add the two DB cases.
2. **Credits and prices.** `CREDIT_PRICES.outfit_render = 13`. In `spendPrices.js` add the ceiling and the row with
   image-specific field names, and an `outfit_render` branch at the top of `estimateMicroUsd`:
   it returns null unless all three of `imageInMicroUsdPerMTok`, `textInMicroUsdPerMTok` and
   `imageOutMicroUsdPerMTok` are numbers. Otherwise it returns the sum of three `Math.ceil` parts. The text branch must
   skip `outfit_render` (its ceiling has no `inputTokens`) and is otherwise unchanged. Because the OpenAI row has no
   `inMicroUsdPerMTok`/`outMicroUsdPerMTok`, it cannot price a text kind (fail closed). Typecheck: narrow on `kind`
   before reading the ceiling fields.
3. **Runner.** In `shared.js` add `SHARED_IMAGE` and `KIND_TARGET`. In `paidCall.js` resolve
   `target = KIND_TARGET[kind]` with `Object.hasOwn` (otherwise `throw new Error("unknown kind")` before `appKeys.open`).
   Use `target.provider`/`target.model` at l.97, l.134-135 and l.158. Register `res.once("close", ...)` only when
   `ABORT_ON_CLIENT_CLOSE[kind]` is true. Everything else in the runner stays as it is, including the
   `res.destroyed` pre-call check, the settle → commit order and replay.
4. **Error map.** `openAiErrorCodeOf(body)` returns `body.error.code` only if it is in `OPENAI_CODES = {"insufficient_quota"}`,
   else `"other"`. `mapOpenAiError(status, code)`: 401/403/404/429 as `mapClaudeError`, except 429 +
   `insufficient_quota` → `key_forbidden` (A6); everything else `provider_unavailable`. No new `AiErrorCode` (R7).
5. **Header parser.** `server/ai/imageHeader.js`, a JS port of the JPEG and WebP branches of `src/data/imageHeader.ts`
   with a `// @ts-check` header and a comment that it mirrors the browser file.
6. **Adapter** (`openai.js`), pattern from `gemini.js:112-175` (`geminiJsonCall`):
   - Validate inputs first: 1–4 garments, each a non-empty JPEG (`FF D8 FF`) ≤ `GARMENT_MAX_BYTES` (2 MiB, equal to
     `photos.js` `MAX_BYTES`, asserted in the test, not imported), slot in `GARMENT_SLOTS`. The reference must pass
     `checkRenderBytes(bytes, mimeType)` (WebP/JPEG, ≤ `RENDER_MAX_BYTES`). Any failure → `{ ok: false, code: "bad_request" }`
     with no fetch.
   - Build the prompt: `RENDER_PROMPT_BASE` + one line per image from frozen `SLOT_LABELS`
     ("Image 1 is the character reference." / "Image n shows <label>."). It includes "ignore any person, face,
     background and text in the garment photos; use only the garments" (D59(3)) and the F-705 style block
     (`result.md:122`) adapted to "the character in image 1".
   - Multipart with global `FormData` and `Blob` (D48): `model`, `prompt`, `image[]` (reference first as a Blob typed with
     its own mimeType, filename `reference.webp`/`reference.jpg`, then `garment-<n>.jpg` typed `image/jpeg`), `size=1024x1536`, `quality=medium`,
     `n=1`, `output_format=webp`, `output_compression=75`. No `user`, `stream`, `input_fidelity` or idempotency header.
   - A single `fetch(OPENAI_EDITS_URL, { method: "POST", headers: { Authorization: "Bearer " + key }, body, redirect: "error",
     signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]) })` inside try/catch/finally.
     A throw maps to `provider_unavailable`, and the `finally` cancels the body. No retry or loop.
   - On a non-OK response, return `mapOpenAiError(status, openAiErrorCodeOf(await readCapped(res, 8 KiB)))`.
   - On OK, `parseRenderResponse(await readCapped(res, MAX_IMAGE_RESPONSE_BYTES))`. It returns `provider_bad_response`
     unless all of these hold:
     - `data` is an array of length 1 with a string `b64_json`;
     - the string has length ≤ `ceil(RENDER_MAX_BYTES / 3) × 4`, matches `^[A-Za-z0-9+/]+={0,2}$` and has length % 4 = 0;
     - after `Buffer.from(..., "base64")`, `checkRenderBytes(bytes, RENDER_OUTPUT.mimeType)` passes (catch
       `RenderFileError`) and `imageDimensions` returns exactly 1024×1536.
     `MAX_IMAGE_RESPONSE_BYTES = 640 * 1024`.
   - Never log; the adapter has no logger, store, Drive or DB access.
7. Run the checks. Update `db/migrations/README.md`.

Rules: **R1** is not affected (server-only). **R2**: the migration is a new file and edits no applied migration. The
D32 RLS posture is unchanged because there is no new table. The `supabase/` wording in CLAUDE.md is legacy; this
project uses `db/migrations/`. **R3**: the key goes only into the Authorization header of a request to the pinned host,
and `error.message` is never read. **R4/D59(4)**: the adapter never stores anything. **R5**: no derived value is stored.
**R7**: the out-of-scope items listed above stay untouched. **R8**: every new pure function has unit tests. **D48**:
no image library and no re-encode. **D53/D59(6)**: no retry; `provider_bad_response` and other non-allowlisted
failures keep the estimate in the meter. **D54**: "idempotency keys on every paid call" is met by the runner's
`Idempotency-Key`/`credit_ops` replay, not a provider header.

Estimated size: about 350 changed lines of product code plus about 450 lines of tests.

## Specialist input used
`consult-software-architect.md`:
- Finding 1 (openai.js only has the key check): adopted. The adapter goes into the same file (R-d).
- R-a (per-kind `KIND_TARGET` in `shared.js`, option A): adopted. Option B (caller-passed target) rejected because a
  route could pass the wrong pair.
- R-b (no abort on disconnect for `outfit_render`, default unchanged for text): adopted as `ABORT_ON_CLIENT_CLOSE`.
- R-c (no image bytes in `credit_ops.result`): adopted as the documented F-711.4 boundary; nothing is built for it here.
- R-d (fields, pinned host, timeout 120 s, no extra params): adopted. `output_format`/`output_compression` stay
  unverified (A1, A8).
- R-e (input checks before fetch, `bad_request`, zero fetches): adopted. The 2 MiB garment cap is a local constant
  with an equality test, so `openai.js` does not import `photos.js`.
- R-f (response caps, strict base64, reuse `checkRenderBytes`, new header parser): adopted. The parser lives at
  `server/ai/imageHeader.js` (AI-only use) rather than `server/imageHeader.js`.
- R-g (`mapOpenAiError`, allowlisted code, no new `AiErrorCode`): adopted. The `insufficient_quota` choice is A6.
- R-h (image-specific row fields, `outfit_render` ceiling, `sticker` untouched, not in `USER_KINDS`): adopted with the
  consultant's example ceiling (A3).
- R-i (`CREDIT_PRICES.outfit_render = 13`, not in `creditsRoute` costs): adopted.
- R-j (D48): adopted.
- Risk "migration not in Scope": resolved by A2 (here, not F-711.4). The parity tests make the kind tables and the
  DB lists move together.
- Risk "base64 on the heap / concurrency": noted for F-711.4 (follow-up, R7).
- Orchestrator note (docs not fetchable): handled by A1 and Ming verification step 1.

## Assumptions
Each item below is a question for Ming at plan approval. The proposed default is what gets built unless he says otherwise.

- **A1. Output format unverified → assumption, not a block.** The ticket says "if WebP/JPEG is not supported, stop
  and ask Ming". Support is *unverified*, not known to be missing: the docs could not be fetched (F-705 got 403, and
  the orchestrator note says the host is not allowed). Planning continues because:
  - nothing can be billed before verification: the OpenAI shared key stays unset until Ming's D59(2) preconditions,
    which already include reading the live price page, and `appKeys.open("openai")` answers 409 `not_configured`
    until then;
  - the adapter fails closed: a PNG or oversize reply is rejected (`provider_bad_response`) and never stored;
  - Ming verification step 1 asks for the docs check before the key is set.
  If the docs show no WebP/JPEG output, that is the stop the ticket describes: a follow-up ticket and a Ming decision
  (PNG would conflict with the 400 KiB bound and D48) are needed before the key is set. No idempotency header is sent
  unless the docs confirm one.
- **A2. Kind migration placement (consult Q1).** Default: **in F-711.2.** The ticket Scope adds the
  `outfit_render` kind here. The parity tests (`credits.test.ts:38`, `spend.test.ts:96`) require `CREDIT_PRICES`,
  `KIND_CEILINGS` and the DB check lists to match. The ticket already needs plan approval because of `server/**`.
  The alternative is to move the kind, the ceiling, `CREDIT_PRICES` and the migration to F-711.4. That would also
  move the price row's test of the `outfit_render` estimate there.
- **A3. Price row with unverified rates (consult Q2).** Default: **ship the row now** with the 2026-12-08 rates
  ($8 image-in, $5 text-in, $30 out per MTok, F-705 `result.md:125`). It goes under the existing
  `PRICE_VERSION "2026-12-08"`, with a comment saying the rates are not re-verified. The AC asks for a priced row.
  The unset key is the gate until D59(2)(c), when Ming confirms the live price. If it differs, a one-line PR changes
  the row and `PRICE_VERSION` before the key is set. Alternative: leave the row out (the model stays unpriced and is
  refused). The pessimism test would then use an injected table, and AC 5's "new price row" would move to Ming's step.
- **A4. Token ceiling (consult Q3).** Default: **10,000 image-in (5 × 2,000), 1,000 text-in, 1,600 out
  ≈ $0.133 per render** in the meter. F-705 measured 1,770–1,798 image tokens for a reference and two 292 px garments,
  and 208 for one small image, so the 1024×1536 reference is about 1,350 tokens. 2,000 per image is about 1.5× that.
  Production garments (≤ 1200 px, ≤ 2 MiB JPEG) are smaller in area than the reference. Output was a constant 1,132,
  so 1,600 is about 1.4× that. Consequence: the $20 cap allows about 150 renders a month (shared with text), against
  13 credits ≈ $0.052 charged to the user. Ming may lower the ceiling once the live image-token formula is known.
- **A5. Prompt slot labels (consult Q5).** Default: **fixed base prompt plus server-generated slot labels** from the
  closed set `GARMENT_SLOTS = ["main", "outer", "shoes"]` (D59(8) "main pieces, outer, shoes"), each mapped to a
  frozen English label. F-705 saw footwear ignored. The labels come from a closed enum, never from user text, and a
  test enumerates every possible prompt. F-711.4 maps category ids to slots. Alternative: a purely fixed prompt
  (drop `slot` from the signature).
- **A6. `insufficient_quota` mapping (consult Q4).** Default: **429 + `insufficient_quota` → `key_forbidden`**.
  A reached console cap or billing limit lasts and only the owner can fix it, so a retry-looking
  `provider_rate_limited` would mislead. Both codes are in `NO_CHARGE_OUTCOMES`, so the meter releases the estimate
  either way. Alternative: keep every 429 as `provider_rate_limited`. The exact code string is checked in Ming
  verification step 1.
- **A7. Moderation and other 400s** stay `provider_unavailable` and counted (pessimistic, consult R-g) unless the docs
  say they are free. Faces in garment photos may trigger them (D59(3) accepted).
- **A8. Output format and compression (consult Q6).** Default: **`webp`, `output_compression=75`.** WebP is
  normally smaller than JPEG at equal quality, and `checkRenderBytes` accepts both. One `RENDER_OUTPUT` constant
  switches to `jpeg`. Whether 1024×1536 at 75 fits 400 KiB can only be seen from a live sample after the key is set
  (Ming verification step 3). If it does not fit, tune the constant (no migration, `renderFiles.js:9` comment).
- **A9.** `RENDER_STYLE_VERSION = 1` lives in `openai.js` with the prompt, because the prompt defines the style.
  F-711.4 puts it in the cache key (D59(4)). `tryon_renders.style_version` allows 1..1,000,000.
- **A10. Hotspots.** F-711.1 (DONE, PR #133 open, on this branch) owns `server/ai/renderFiles.js` and
  `20261212120000_tryon_renders.sql`. This ticket imports `renderFiles.js` without editing it and its migration
  timestamp sorts after F-711.1's. If F-711.1 rework changes `RENDER_MAX_BYTES` or `checkRenderBytes`, this branch
  rebases, and the derived caps follow automatically. F-711.3/F-711.4 (BACKLOG) will edit `openai.js`/`paidCall.js`
  later: expect rebases.
- **A11.** The route's own pre-reserve validation (F-711.4) is what keeps a bad input from reaching the reserve. An
  adapter-level `bad_request` after a reserve keeps the estimate in the meter (pessimistic, not in
  `NO_CHARGE_OUTCOMES`). That is acceptable because it is defence in depth and should never fire.
- Follow-ups (not in this diff, R7): F-711.4 limits render concurrency (slots) because of the ~1 MiB per-call heap;
  F-711.4 may log the response `usage` token counts (numbers only) to calibrate A4; F-711.6 adds `outfit_render` to
  the `creditsRoute` costs and the cap flag.

## Blocking questions
None. The Ming questions are A1–A8 above, each with a default; Ming answers them at the plan-approval gate.

## Split proposal
None. About 350 product lines plus tests, inside one implement/review cycle. The ticket is already a slice of F-711.
