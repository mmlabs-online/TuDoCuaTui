Status: READY

# Plan — T-033: Move AI calls off the retired Gemini 2.5 models

> Batch 2026-12-11-1. The questions under `## Blocking questions` each have a proposed default, and the plan is
> written so it can be implemented on those defaults. Approving the plan means approving the defaults unless Ming
> answers otherwise. The implementer re-checks the live-doc facts (Q1–Q3) and records them in impl-log.

## Scope summary
Not a feature-list item: this is maintenance of F-701 / F-701.1 / F-704.3 / F-706.2 / F-706.4. Sources:

- Ticket goal: "Keep AI photo fill and AI outfit suggestions working and correctly priced now that Google has shut
  down `gemini-2.5-flash` and `gemini-2.5-pro`, by moving the app and the shared key to current Gemini 3 models
  before the F-706.4 + F-706.7 release."
- D53: "App-wide cap $20/month counted with pessimistic per-model estimates (reservations count before the provider
  call; …); unpriced models are refused".
- D52: "one shared AI key per provider (Gemini for text by default …)".
- Ticket facts (live pages read 2026-12-08):
  - `gemini-2.5-flash` was shut down 2026-12-01 and now routes to `gemini-3.5-flash-lite` ($0.30 / $2.50).
  - `gemini-2.5-pro` was shut down 2026-12-01 and now routes to `gemini-3.8-flash` ($0.75 / $3.75 until 2026-12-31,
    $1.50 / $7.50 from 2027-01-01).
  - `gemini-2.5-flash-lite` is still listed ($0.10 / $0.40).
  - Gemini 3 migration: "remove `temperature`/`top_p`/`top_k` and `candidate_count`; replace `thinking_budget` with
    `thinking_level` (3.5 Flash-Lite default `"minimal"`)".
- Ming, 2026-12-08: "default shared-key model `gemini-3.5-flash-lite` (recommended option)"; "do it before the
  release".
- Out of scope (ticket): sticker image models (F-705 / F-708.2) and Claude models.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | No request is sent to `gemini-2.5-flash` or `gemini-2.5-pro`; the catalog offers only models listed on the live page | `src/shared/ai/catalog.test.ts › gemini has exactly the current models, 3.5 Flash-Lite default`; `server/ai/parity.test.ts › constants are equal`; `server/ai/gemini.test.ts › retired ids are refused before any fetch`; `server/ai/appKeys.db.test.ts › test(gemini) checks the shared default model`; `tagPhoto.test.ts` / `suggestOutfits.test.ts` URL assertions now expect `gemini-3.5-flash-lite:generateContent`. `rg -n "gemini-2\.5-(flash|pro)\b" server src --glob '!*.test.ts'` matches only the alias map in the two catalog files (and no `-lite` false positive) |
| 2 | Gemini 3 requests carry no `temperature` and use `thinkingLevel` instead of `thinkingBudget` | `gemini.test.ts › tag: request body shape (Gemini 3)`, `› suggest: request body shape (Gemini 3)`, `› per-model params: every Gemini 3 body has no temperature/topP/topK/candidateCount/thinkingBudget`, `› tag on gemini-2.5-flash-lite keeps temperature 0 and thinkingBudget 0` |
| 3 | Every catalog model has a price row; `PRICE_VERSION` is bumped; an unpriced model is still refused | `spendPrices.test.ts › every AI_MODELS id … has a price entry` (existing); `› every gemini price row is a catalog id (no stale rows)`; `› retired ids are unpriced`; `› PRICE_VERSION is the T-033 price read`; `› KIND_CEILINGS output covers MAX_OUTPUT_TOKENS + largest thinking allowance` (rewritten so it fails when an entry has no allowance); `spend.test.ts` unpriced cases (existing, model ids updated) |
| 4 | Users or shared-key rows stored with a retired model id keep working after the change | `catalog.test.ts › currentModelId maps retired ids`; `routes.test.ts › GET: stored retired gemini id is shown as its replacement with modelSupported:true`; `› PUT: a retired id is saved as its replacement`; `tagPhoto.test.ts › stored retired ai_settings.model does not change the shared call`; `suggestOutfits.test.ts › same`; `spend.db.test.ts › an old-model, old-price-version reserved row settles and still counts` (runs where Postgres is available) |
| 5 | A one-off real call with a test Gemini key (photo fill and suggest) returns schema-valid JSON on the new default model, recorded in impl-log | impl-log section "Real call (AC5)" records: date, model `gemini-3.5-flash-lite`, both calls `ok: true`, the parse result (`parseTagSuggestion` / suggest parser accepted), `usageMetadata` (`promptTokenCount`, `candidatesTokenCount`, `thoughtsTokenCount`), and the statement that the key was entered through the secure credential form and is not in the diff. If no key is available during IMPLEMENT, see Q6 |
| 6 | All checks pass | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` all green |

## Ming verification after merge
- On production after deploy: admin, "test shared key" (Gemini) answers OK. Before this change it called
  `GET v1beta/models/gemini-2.5-flash`, which may 404 after the shutdown.
- On production: one AI photo fill and one AI outfit suggestion succeed. The admin spend view shows new rows with
  model `gemini-3.5-flash-lite` and price version `2026-12-08` (or the re-read date, see Approach step 1).
- Optional: the Google AI Studio usage page shows traffic on `gemini-3.5-flash-lite` and none on `gemini-2.5-flash`.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/shared/ai/catalog.ts` (L12-24) | Gemini list becomes `gemini-3.8-flash` ("Gemini 3.8 Flash"), `gemini-3.5-flash-lite` ("Gemini 3.5 Flash-Lite", **default**), `gemini-2.5-flash-lite` ("Gemini 2.5 Flash-Lite"). Add `RETIRED_MODEL_ALIASES` (`gemini-2.5-flash` → `gemini-3.5-flash-lite`, `gemini-2.5-pro` → `gemini-3.8-flash`; `claude: {}`) and `currentModelId(provider, model)`, which uses `Object.hasOwn` and returns the input unchanged otherwise. Update the "confirmed … 2026-11-17" comment to name the 2026-12-08 live-page read (T-033) | AC1, AC4 | No |
| `server/ai/catalog.js` (L11-23, L59-62) | Same changes, JS mirror | AC1, AC4, parity | **Yes** |
| `src/shared/ai/catalog.test.ts` (L21-31) | New Gemini list and default; new `currentModelId` cases | AC1, AC4 | No |
| `server/ai/parity.test.ts` (L16-26) | Deep-equal `RETIRED_MODEL_ALIASES`; `currentModelId` agrees on a fixture list (retired ids, current ids, `toString`, `__proto__`, `""`, other provider) | AC4, parity | **Yes** |
| `server/ai/gemini.js` (L12-19, L96-153, L159-173) | Replace `GEMINI_THINKING` with `GEMINI_PARAMS` (one entry per catalog id: `thinkingConfig`, `allowTemperature`, `maxThinkingTokens`). `geminiJsonCall` sends `temperature` only when `allowTemperature`. It **fails closed**: a model with no entry returns `{ok:false, code:"model_unavailable"}` before `fetch`. Export `MAX_OUTPUT_TOKENS`. Update the doc comment on `suggestWithGemini` / `tagPhotoWithGemini` | AC1, AC2, AC3 | **Yes** |
| `server/ai/gemini.test.ts` (L3-19, L229-239, L271-294, plus the suggest body test) | `MODEL = defaultModelOf("gemini")`; param-map test; body tests per model; fail-closed test | AC1, AC2 | **Yes** |
| `server/ai/appKeys.js` (L7, L196-201) | Gemini check uses `SHARED_TEXT.model` (import from `./shared.js`) instead of the literal `"gemini-2.5-flash"` | AC1 (live bug, consult F2) | **Yes** |
| `server/ai/appKeys.db.test.ts` (after L135) | Gemini check URL equals `GEMINI_BASE + SHARED_TEXT.model` | AC1 | **Yes** |
| `server/ai/routes.js` (L8, L20-31, L65-68) | `toView` shows `currentModelId(provider, row.model)` and computes `modelSupported` from it. PUT normalises `model = currentModelId(provider, model)` before `isAllowedModel` | AC4 | **Yes** |
| `server/ai/routes.test.ts` (L94, GET/PUT blocks) | `GEMINI_MODEL = defaultModelOf("gemini")`; alias GET and PUT tests | AC4 | **Yes** |
| `server/ai/spendPrices.js` (L6, L11-28, L30-59) | `PRICE_VERSION = "2026-12-08"`. Rows: `gemini:gemini-3.5-flash-lite` 300_000 / 2_500_000, `gemini:gemini-3.8-flash` 1_500_000 / 7_500_000 (2027 price, D53), keep `gemini:gemini-2.5-flash-lite` 100_000 / 400_000, remove the `gemini-2.5-flash` and `gemini-2.5-pro` rows. Set `KIND_CEILINGS.*.outputTokens` per Q1. Update the comments (snapshot date, ceiling basis, image-token note) | AC3 | **Yes** |
| `server/ai/spendPrices.test.ts` (L59-67, L90-114) | Rewrite the ceiling test to import `GEMINI_PARAMS` and `MAX_OUTPUT_TOKENS` (no regex). Retired-id and stale-row tests. Replace `gemini-2.5-flash` literals with the default model | AC3 | **Yes** |
| `server/ai/spend.test.ts` (L37-69, L137-141) | Replace the `gemini-2.5-flash` literals with `SHARED_TEXT.model`; add `reserve` on a retired id → `unpriced` | AC3 | **Yes** |
| `server/ai/spend.db.test.ts` (L50-170 literals; new case) | Literals that mean "the shared model" become `SHARED_TEXT.model`. New: a pre-inserted `reserved` row (`gemini-2.5-flash`, `price_version '2026-11-22'`) settles to `charged` and stays in the month's spent total | AC4 (ledger history) | **Yes** |
| `server/ai/paidCall.test.ts` (L115, L187, L290) | `SHARED_TEXT` now equals `{provider:"gemini", model:"gemini-3.5-flash-lite"}`; other literals use `SHARED_TEXT.model` | AC1 | **Yes** |
| `server/ai/tagPhoto.test.ts` (L17, L142-176) | URL constant and reserve assertion use the new default. New retired-stored-row case | AC1, AC4 | **Yes** |
| `server/ai/suggestOutfits.test.ts` (L214, L225) | Same as `tagPhoto.test.ts` | AC1, AC4 | **Yes** |
| `server/ai/creditsRoute.test.ts` (L116) | `capChecks` expects `SHARED_TEXT.model` | AC1 | **Yes** |
| `server/ai/creditAdmin.db.test.ts` (L169) | Change only if the literal goes through `reserve`/pricing; a plain SQL fixture may keep the old id | mechanical | **Yes** |
| `server/README.md` (AI settings section, L154) | One sentence: the shared model is `defaultModelOf("gemini")`, and stored retired Gemini ids are shown and saved as their replacement (`RETIRED_MODEL_ALIASES`) | docs | **Yes** |

Not touched: `server/ai/shared.js`, which already derives from `defaultModelOf`, and the suggestion cache
(`suggestCache.js`, whose key has no model; `SUGGEST_CACHE_VERSION` is not bumped). Also untouched:
`server/rls.db.test.ts` and `server/ai/byokPurge.db.test.ts`, whose literal SQL fixtures with the old id are legal
because `ai_settings.model` and `ai_spend_ops.model` have format checks only. No `db/migrations/**` change.

## Data model / migration
None. Retired ids stored in `ai_settings.model` are mapped in code (`currentModelId`), not migrated. `ai_app_keys`
has no model column. Existing `ai_spend_ops` rows (old model and `price_version '2026-11-22'`) are never rewritten:
`SPENT_SQL` sums stored estimates and `settle()` never reprices (consult F6).

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/ai-settings` | — | Unchanged shape. A stored `gemini-2.5-flash` / `gemini-2.5-pro` now shows as `model: "gemini-3.5-flash-lite"` / `"gemini-3.8-flash"` with `modelSupported: true` | 200, unchanged errors | signed-in user, own row |
| PUT | `/api/ai-settings` | `{provider, model}` unchanged. A retired Gemini id is accepted and stored as its replacement | Unchanged shape | 200; `invalid_model` for any other unknown id | signed-in user, own row |
| POST | admin shared-key test (existing route on `appKeys.test("gemini")`) | unchanged | unchanged | unchanged. The Gemini check now targets the shared default model | owner |

Paid AI routes (photo fill, suggest) keep their contract and now call `gemini-3.5-flash-lite`.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `src/shared/ai/catalog.test.ts › gemini has exactly the current models, 3.5 Flash-Lite default` | Ids are `["gemini-3.8-flash","gemini-3.5-flash-lite","gemini-2.5-flash-lite"]`, one default, `defaultModelOf("gemini") === "gemini-3.5-flash-lite"`, and no catalog id is a key of `RETIRED_MODEL_ALIASES.gemini` (AC1) |
| `catalog.test.ts › currentModelId maps retired ids` | `gemini-2.5-flash` → `gemini-3.5-flash-lite`; `gemini-2.5-pro` → `gemini-3.8-flash`. Current ids, `gemini-2.5-flash-lite`, unknown ids, `toString`, `__proto__`, `constructor` and `""` come back unchanged; a gemini id under `claude` comes back unchanged. Every alias target is a catalog id of the same provider (AC4) |
| `server/ai/parity.test.ts › constants are equal` (extended) | `RETIRED_MODEL_ALIASES` deep-equal; `currentModelId` agrees on the fixture list (parity) |
| `server/ai/gemini.test.ts › per-model params exist for every catalog id` (replaces "thinking config exists…") | `Object.keys(GEMINI_PARAMS)` equals the catalog ids. Each entry has `thinkingConfig` with exactly one of `thinkingBudget` (non-negative integer) or `thinkingLevel` (string), `allowTemperature` boolean, and `maxThinkingTokens` non-negative integer. Every `gemini-3*` entry has `thinkingLevel`, `allowTemperature: false` (AC2, AC3) |
| `gemini.test.ts › tag: request body shape (Gemini 3)` (updates L271-294) | For `gemini-3.5-flash-lite`, `generationConfig` equals `{responseMimeType, responseSchema, maxOutputTokens: 2048, thinkingConfig: {thinkingLevel: "minimal"}}` exactly, so there is no `temperature`/`topP`/`topK`/`candidateCount`/`thinkingBudget` (AC2) |
| `gemini.test.ts › suggest: request body shape (Gemini 3)` | Same check for `suggestWithGemini` (AC2) |
| `gemini.test.ts › per-model params: every Gemini 3 body has no sampling params` | Loops over the catalog ids starting with `gemini-3`, runs tag and suggest with a stub fetch, and asserts that the body has none of the five keys and has a `thinkingLevel` (AC2) |
| `gemini.test.ts › tag on gemini-2.5-flash-lite keeps temperature 0 and thinkingBudget 0` | The legacy path is unchanged for the one 2.5 model kept (AC2 regression guard) |
| `gemini.test.ts › retired or unknown ids are refused before any fetch` | `tagPhotoWithGemini` / `suggestWithGemini` with `gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-x` and `toString` → `{ok:false, code:"model_unavailable"}`, with fetch called 0 times (AC1, fail closed) |
| `server/ai/appKeys.db.test.ts › test(gemini) checks the shared default model` | After `put("gemini", …)`, `test("gemini")` calls `GEMINI_BASE + encodeURIComponent(SHARED_TEXT.model)` with GET, and the URL contains no `2.5` (AC1). Skipped where Postgres is unavailable, like the rest of that file |
| `server/ai/spendPrices.test.ts › every gemini price row is a catalog id (no stale rows)` | `Object.keys(PRICES)` filtered to `gemini:` equals `gemini:` + catalog ids (AC3) |
| `spendPrices.test.ts › retired ids are unpriced` | `estimateMicroUsd("gemini","gemini-2.5-flash"|"gemini-2.5-pro", kind)` is `null` for photo_fill and suggest (AC3) |
| `spendPrices.test.ts › PRICE_VERSION is the T-033 price read` | `PRICE_VERSION === "2026-12-08"` (or the re-read date) and `> "2026-11-22"` (AC3) |
| `spendPrices.test.ts › KIND_CEILINGS output covers MAX_OUTPUT_TOKENS + largest thinking allowance` (rewrites L90-114) | Imports `MAX_OUTPUT_TOKENS` and `GEMINI_PARAMS`. Asserts that every entry has an integer `maxThinkingTokens` (so the test fails on a missing value instead of comparing against `-Infinity`), that `outputTokens >= MAX_OUTPUT_TOKENS + max(maxThinkingTokens)`, and that the Claude `max_tokens` check is kept (AC3, consult F5) |
| `spendPrices.test.ts › gemini-3.8-flash is priced at the 2027 rate` | Row equals 1_500_000 / 7_500_000 (D53 pessimistic) |
| `server/ai/spend.test.ts › reserve on a retired model id → unpriced, pool untouched` | AC3 (refusal stays) |
| `server/ai/routes.test.ts › GET: stored retired gemini id is shown as its replacement with modelSupported:true` | Row `{provider:"gemini", model:"gemini-2.5-flash"}` → view `model:"gemini-3.5-flash-lite"`, `modelSupported:true`; `gemini-2.5-pro` → `gemini-3.8-flash` (AC4) |
| `routes.test.ts › PUT: a retired id is saved as its replacement` | PUT `{provider:"gemini", model:"gemini-2.5-pro"}` → `store.save` gets `gemini-3.8-flash`, 200. `gemini-unknown` is still 400 `invalid_model` (AC4) |
| `server/ai/tagPhoto.test.ts › stored retired ai_settings.model does not change the shared call` | With a store row `{provider:"gemini", model:"gemini-2.5-pro"}`, the fetch URL is `…/gemini-3.5-flash-lite:generateContent` and the reserve is on `SHARED_TEXT.model` (AC4) |
| `server/ai/suggestOutfits.test.ts › stored retired ai_settings.model does not change the shared call` | Same for suggest (AC4) |
| `server/ai/spend.db.test.ts › an old-model, old-price-version reserved row settles and still counts` | Insert a `reserved` row (`gemini-2.5-flash`, `'2026-11-22'`). `settle(id, "charged")` succeeds, and the month's spent total includes its estimate (AC4, ledger) |

Domain focus check: no Vietnamese copy or UI changes (R6 and R9 do not apply). Prototype keys are covered in
`currentModelId` and the param-map lookups. Month boundaries are unchanged (`spendPeriod` is untouched).

## Approach
1. **Re-read the live docs (Q1–Q3).** Read `ai.google.dev/gemini-api/docs/deprecations`, `/pricing`, the Gemini 3
   thinking page and `/whats-new-gemini-3.6`. Record in impl-log, with the read date:
   - the prices of the three catalog models;
   - whether `maxOutputTokens` includes thinking tokens on Gemini 3;
   - which `thinkingLevel` values `gemini-3.5-flash-lite` and `gemini-3.8-flash` accept;
   - any announced shutdown date for `gemini-2.5-flash-lite`.

   If a price differs from the ticket facts, use the live price (pessimistic, the 2027 price where an increase is
   scheduled) and set `PRICE_VERSION` to the read date. If the pages are unreachable, use the ticket facts and the
   defaults below.
2. **Catalog (both copies plus parity).** Make the new list, add `RETIRED_MODEL_ALIASES` and `currentModelId`.
   Update `catalog.test.ts` and `parity.test.ts`.
3. **`gemini.js`.** Replace `GEMINI_THINKING` with `GEMINI_PARAMS`:
   - `gemini-3.5-flash-lite`: `{ thinkingConfig: { thinkingLevel: "minimal" }, allowTemperature: false, maxThinkingTokens: <Q1> }`
   - `gemini-3.8-flash`: `{ thinkingConfig: { thinkingLevel: <Q2, default "minimal" if supported else "low"> }, allowTemperature: false, maxThinkingTokens: <Q1> }`
   - `gemini-2.5-flash-lite`: `{ thinkingConfig: { thinkingBudget: 0 }, allowTemperature: true, maxThinkingTokens: 0 }`

   `geminiJsonCall` looks up the entry with `Object.hasOwn`. With no entry it returns `model_unavailable` (already a
   `NO_CHARGE_OUTCOMES` code, which is correct because nothing was sent) before `fetch`. Otherwise it sends
   `thinkingConfig` and adds `temperature` only when `allowTemperature`. `tagPhotoWithGemini` keeps passing
   `temperature: 0`, which is now applied per model. Keep the `p.thought !== true` text filter: Gemini 3
   `thoughtSignature` fields on parts are ignored. Export `MAX_OUTPUT_TOKENS`.
4. **`spendPrices.js`.** New rows, retired rows removed, `PRICE_VERSION` bumped, `KIND_CEILINGS.outputTokens`
   set to `max(2176, 2048 + max maxThinkingTokens)`, which is 4096 on the Q1 default. `IMAGE_TOKENS_MAX` stays
   10_000. It is still an upper bound if Gemini 3 bills images by `media_resolution`; note the basis in the comment,
   and raise it only if the live page shows a higher per-image figure. Rewrite the ceiling test.
5. **`appKeys.js`.** The Gemini check model becomes `SHARED_TEXT.model`, with a test.
6. **`routes.js`.** `toView` and PUT use `currentModelId`, with tests.
7. **Mechanical test updates.** Wherever a test literal means "the shared model", use
   `SHARED_TEXT.model` / `defaultModelOf("gemini")`. Literal SQL fixtures keep the old id. Update `server/README.md`.
8. **AC5 real call.** Write a scratchpad script (not committed, outside the repo) that imports `tagPhotoWithGemini`
   and `suggestWithGemini` and passes a `fetch` wrapper that clones the response to log `usageMetadata` only (never
   the key or the body). It calls each once with `gemini-3.5-flash-lite`, a small test JPEG and a small fixture
   wardrobe prompt from `buildSuggestPrompt`, then runs `parseTagSuggestion` and the suggest parser on the results.
   The key comes from the secure credential form as an environment variable. Run the tag call 3 times to see how
   much the output varies without `temperature: 0` (consult risk) and note it in impl-log. Check that
   `thoughtsTokenCount + candidatesTokenCount` stays within the ceiling allowance; if it does not, raise
   `maxThinkingTokens` (stay pessimistic).
9. Run the checks: `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

CLAUDE.md rules:
- R1: no client data path changes.
- R2/R4: no schema change and no photos path change.
- R3: no secret in code. The test key exists only in the environment during the scratchpad run and never in
  impl-log or the diff.
- R5: no stored derived value.
- R7: everything else goes to follow-ups. The Claude check model is hard-coded at `appKeys.js:194`; `/test` and
  `PUT` are legacy routes.
- R8: every pure-logic change has unit tests.

High tier: `server/**`, so plan approval is required. No `db/migrations/**` change.

## Specialist input used
From `consult-software-architect.md`:
- **R-a (catalog): adopted.** `gemini-2.5-flash-lite` is kept, because it is listed and priced and removing it would
  leave its stored users unsupported (Q3). `gemini-3.8-flash` is kept as the `gemini-2.5-pro` alias target (Q4).
- **R-b (single per-model param map, fail closed): adopted**, extended with `maxThinkingTokens` so that the price
  ceiling has a numeric basis.
- **R-c (shared-key check uses the shared model): adopted.** This fixes live bug F2.
- **R-d (price rows, 2027 price for 3.8-flash, `PRICE_VERSION = "2026-12-08"`): adopted.**
- **R-e (output ceiling): adopted** in the form "explicit pessimistic allowance per model, test fails without it".
  The default is option (ii) unless the live doc confirms option (i) (Q1).
- **R-f (code alias instead of a DB migration): adopted.** It is reversible and stays outside `db/migrations/**`.
  The alias map is parity-tested (Q5).
- **R-g (no suggestion-cache change): adopted.**
- **R-h (mechanical test updates, README): adopted.**
- **Risks.** Thinking cost when `thinkingConfig` is omitted: removed by fail closed. Temperature removal: handled
  by observing 3 real runs (step 8). Possible `gemini-2.5-flash-lite` shutdown: Q3.

## Assumptions
- A1: Paid calls use only `SHARED_TEXT.model` (consult F1, `paidCall.js:97,134,158`). The stored
  `ai_settings.model` only affects the GET view and PUT validation, so the code alias fully covers AC4 for users.
- A2: `ai_app_keys` stores no model id (consult F7), so "shared key rows" need no mapping. The only model reference
  on that path is the check at `appKeys.js:200`, fixed here.
- A3: Gemini 3 still accepts `responseMimeType` + `responseSchema` (OpenAPI dialect) and `finishReason: "STOP"`.
  The AC5 real call confirms this. If it fails, stop and record it in impl-log rather than switching to
  `responseJsonSchema` without a plan update.
- A4: `.db.test.ts` files are skipped when Postgres is unavailable (`dbAvailable`). The reviewer runs them where a
  test DB exists; otherwise the unit tests above carry AC1/AC4.
- A5: Hotspots: no other ticket is open (`IN_PROGRESS` / `REVIEW` / `DONE`) on the board. Other batch 2026-12-11-1
  tickets that touch `server/ai/catalog.js`, `src/shared/ai/catalog.ts`, `server/ai/gemini.js`,
  `server/ai/spendPrices.js` or `server/ai/appKeys.js` should expect a rebase.
- A6: Release rule (ticket): the F-706.4 + F-706.7 (+ F-706.8, T-031) release waits for this ticket to merge.
- A7: Estimated diff is about 300–400 lines, mostly test literals. That fits one cycle.

## Blocking questions
Each has a proposed default, and the plan is implementable on the defaults. Q1–Q3 are live-doc facts the
implementer re-checks in step 1. Q4–Q6 are Ming's choices.

1. **Does Gemini 3 `maxOutputTokens` include thinking tokens?** This decides the D53 output ceiling.
   **Default:** unless the live doc says explicitly that thinking tokens count toward `maxOutputTokens`, set
   `maxThinkingTokens: 2048` for the Gemini 3 entries, which makes `KIND_CEILINGS.outputTokens` 4096. Effect:
   - photo fill estimate on 3.5 Flash-Lite rises from about 10,240 to about 15,040 micro-USD;
   - suggest estimate rises from about 15,040 to about 19,840 micro-USD;
   - the $20 cap is reached after roughly 25% fewer counted calls.

   If the doc confirms that thinking is included, `maxThinkingTokens: 0` and the ceiling stays 2176.
2. **Thinking level per Gemini 3 model.** **Default:** `"minimal"` for `gemini-3.5-flash-lite` (the ticket fact
   says it is its default). For `gemini-3.8-flash`, `"minimal"` if the live page lists it for that model, else
   `"low"`. Only the default model is called today, so the 3.8 value matters only if it ever becomes the shared
   model.
3. **Keep `gemini-2.5-flash-lite` in the catalog?** **Default:** keep it, because it is listed and priced, and
   removing it would make stored users show `modelSupported:false`. If the deprecations page announces a shutdown
   date for it, still keep it in this ticket and open a follow-up.
4. **Offer `gemini-3.8-flash` at all,** given that model choice no longer changes calls? **Default:** yes, as the
   catalog entry and alias target for `gemini-2.5-pro` (Google's own reroute), priced at the 2027 rate.
5. **Code alias instead of migrating `ai_settings.model`?** **Default:** code alias (`RETIRED_MODEL_ALIASES`).
   There is no DB migration, it is reversible, and stored rows keep the old id until the user's next PUT.
6. **No test Gemini key available during IMPLEMENT (AC5).** **Default:** the implementer asks for the key through
   the secure credential form. If none is provided, AC5 is recorded as "pending" in impl-log and moved to
   `## Ming verification after merge` as a precondition of the release, which waits for this ticket anyway. The
   other ACs can still PASS.

## Split proposal
None.
