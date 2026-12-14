Status: READY

# Plan — BUG-019: Try-on render draws clothes from the wrong photo and adds pieces that are not in the outfit

## Scope summary
Scope reference: the bug report in `work/tickets/BUG-019/ticket.md`.

- Expected: "From each garment photo, only the piece of that item's category is drawn: a top item → only its top; a bottom item → only its bottom; likewise for dress, set, áo dài, outer and shoes. Everything else in a photo is ignored: other clothes, people, bags, background. Nothing that is not one of the sent garments is added (no invented bag or accessory)."
- Scope: "Keep the item's category per garment. The prompt names each image's piece by category, using fixed English labels per category and never the item name, which is user text ... Add 'do not add any garment, bag or accessory that is not in the images' to the base prompt. Bump `RENDER_STYLE_VERSION`, so existing renders show as stale (OQ-22) and a redraw uses the new prompt."
- Out of scope: "Drawing accessories: T-040 (D64). Cropping or segmenting garment photos."
- `work/decisions.md`:
  - D59(3): "The prompt tells the model to ignore the person." This stays.
  - D59(4): "Cache key = ... + style version + model ... A style-version or character change does not regenerate renders; a new one is drawn only on tap (OQ-22)."
  - D59(8): "At most 4 garment photos per render (main pieces, outer, shoes); accessories are left out and listed as not shown." This stays in this ticket.
  - D64 (accessories, "labelled by category, taking only that piece from the photo") is T-040, which depends on this ticket. The category-carrying garment shape below is built so T-040 only adds one `accessory` entry. This ticket does **not** add it.

### Root cause (confirmed, file:line on `main`)
- `server/ai/openai.js:58-64`: `GARMENT_SLOTS = ["main","outer","shoes"]`. `SLOT_LABELS.main` = "a main clothing piece (top, bottom, dress or similar)", so a top image and a bottom image get the same label.
- `server/ai/openai.js:72-77`: `buildRenderPrompt(slots)` writes `Image N shows <slot label>.` It never says which one piece to take from an image.
- `server/ai/openai.js:66-70`: `RENDER_PROMPT_BASE` says "Use only the garments: ignore any person, face, background and text". It does not say to ignore other clothing, bags or accessories in a photo. It does not forbid adding pieces. "Show every garment, including shoes" invites the model to add shoes even when none are sent.
- `server/ai/renderPlan.js:83-92,113`: `SLOT_OF` collapses top/bottom/dress/set/ao_dai into `main` before the prompt is built, so the category is lost.
- `server/ai/renderRoute.js:195`: passes only `slot` on to `openAiRenderCall`.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Regression test: for [top, bottom, shoes] the prompt names a top for image 2 and a bottom for image 3, and says to draw only that piece from each. It fails on `main` and passes after. | `server/ai/openai.test.ts` › "names each garment by its category". Run it on `main` (with only the test file changed): it fails (`buildRenderPrompt(["top","bottom","shoes"])` gives "Image 2 shows undefined."). It passes on the branch. The implementer records both runs in impl-log. |
| 2 | The prompt says to ignore other clothes, people, bags and accessories in garment photos, and to add nothing that is not in the images. | `openai.test.ts` › "base prompt: take only the named piece, ignore everything else, add nothing". It asserts the exact `RENDER_PROMPT_BASE` text, plus regexes for `ignore any person`, `other clothing`, `bag`, `accessory`, `Do not add any garment, bag or accessory that is not in the images`. |
| 3 | No item name or other user text in the prompt. | `openai.test.ts`: (a) "every possible prompt is built only from module constants" (the exhaustive walk is updated to categories); (b) "extra garment fields never reach the prompt": a garment carrying `name: "váy chữ A nâu"` gives a prompt without that text, and an `accessory` or unknown category gives `bad_request` with 0 fetches. `renderPlan.test.ts` › "planGarments: garment keys are exactly itemId, photoId, driveFileId, category". |
| 4 | `RENDER_STYLE_VERSION` bumped. A version-1 render is reported stale, and the cache key changes. | `renderPlan.test.ts` › "BUG-019: a render drawn under style 1 is stale and keyed differently" asserts `RENDER_STYLE_VERSION === 2`, `isStaleRender({...style_version: 1}, {styleVersion: RENDER_STYLE_VERSION})` is true, and `renderCacheKey(styleVersion: RENDER_STYLE_VERSION) !== renderCacheKey(styleVersion: 1)`. DB: `renderRoute.db.test.ts` › "a render drawn under an older style version -> hit with stale:true, 0 fetches". |
| 5 | The route sends the categories end to end. | `renderRoute.db.test.ts`: the existing "a miss draws once" test gets one more assertion, `fetches[0].form.get("prompt") === buildRenderPrompt(["top","bottom","shoes"])`. |
| 6 | The spend ceiling still covers the longer prompt. | `openai.test.ts` › "the longest possible prompt fits the outfit_render text ceiling": the largest UTF-8 byte length over every sequence of 1..4 categories is ≤ `KIND_CEILINGS.outfit_render.textInputTokens` (1,000). A token is at least one byte, so this is a hard bound. |
| 7 | All checks pass, including DB tests. | `pnpm typecheck`, `pnpm format:check`, `pnpm test`, `pnpm build`, plus the DB test command the repo uses for `*.db.test.ts` (as in previous server tickets). |

## Ming verification after merge
- After deploy, redraw the outfit from the report (tap "Vẽ lại", since the old render shows as stale). Check that the top comes from "Áo thun mỏng…", the skirt from "váy chữ A nâu", the heels are the cream heels, and no bag appears. The striped tote stays in "not shown" until T-040.
- A prompt can only reduce the mix-up. It cannot guarantee it (ticket technical notes). If a photo with several pieces still confuses the model, record it as a follow-up; T-040 or a cropping ticket can pick it up.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/openai.js` (lines 42-43, 58-77, 82-142, 194-216) | Set `RENDER_STYLE_VERSION` to 2. Replace `GARMENT_SLOTS` / `SLOT_LABELS` with `GARMENT_CATEGORIES` / `GARMENT_LABELS` (per category: `shows` and `piece`). Change `RENDER_PROMPT_BASE` and `buildRenderPrompt(categories)`. Rename `slot` to `category` in `checkRenderInputs`, `buildRenderForm`, `openAiRenderCall` (JSDoc + checks). | Root cause (labels, base prompt); style bump | Yes (`server/**`) |
| `server/ai/renderPlan.js` (lines 83-119) | Delete `SLOT_OF`. `planGarments` keeps the item's category when `GARMENT_CATEGORIES` (imported from `openai.js`) contains it; the garment shape becomes `{ itemId, photoId, driveFileId, category }`. | Category was lost here | Yes |
| `server/ai/renderRoute.js` (line 195) | `garments.map((g, i) => ({ bytes: files[i], category: g.category }))` | Pass the category to the adapter | Yes |
| `server/ai/openai.test.ts` (imports 6-23, helper 115-121, tests 153-237, 480-515) | Regression test, base-prompt test, exhaustive-walk update, no-user-text test, byte-ceiling test. `slot` → `category` in fixtures; the "unknown slot" cases become "unknown category" and "accessory category". | AC 1-3, 6 | Yes |
| `server/ai/renderPlan.test.ts` (68-130, 132-156, 187-196) | `planGarments` tests assert categories instead of slots; garment key-set test; style-version stale/cache-key test. | AC 3, 4 | Yes |
| `server/ai/renderRoute.db.test.ts` (240-272, 352-360) | One prompt assertion in "a miss draws once"; new test "older style version -> stale:true", modelled on the character-bump test at 352-360. | AC 4, 5 | Yes |
| `server/README.md` (line 208, one sentence) | After "The garments are the items' primary photos (main pieces, then outer, then shoes)", add: "the prompt names each image's piece by its category with a fixed English label (never the item name), tells the model to take only that piece and to add nothing that is not in the images". | Keep the route docs true | Yes |

No other file. `server/ai/renderLookup.js` needs no edit: it only spreads `planGarments` output and reads `photoId`.

## Data model / migration
None. `tryon_renders.style_version` already exists. The bump is a constant.

## API contract
None. Request and response of `POST/GET /api/ai/render` do not change. Only the outgoing provider prompt changes.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/openai.test.ts` › "names each garment by its category" (**regression; first; fails on `main`**) | `buildRenderPrompt(["top","bottom","shoes"]).split("\n")` checks: line 2 = `Image 2 shows a top (shirt, blouse, T-shirt or similar): draw only the top from it.`; line 3 = `Image 3 shows a bottom (skirt, trousers or shorts): draw only the bottom from it.`; line 4 = `Image 4 shows a pair of shoes: draw only the shoes from it.`; lines 2 and 3 differ; the prompt does not contain `main clothing piece`. |
| `openai.test.ts` › "base prompt: take only the named piece, ignore everything else, add nothing" | AC 2 (exact base text, see Approach step 2) |
| `openai.test.ts` › "every possible prompt is built only from module constants and tells the model to ignore the person" (update the existing test at 186-207) | Walk all sequences of 1..4 over `GARMENT_CATEGORIES` (7 + 49 + 343 + 2401 = 2800). Each line = `` `Image ${i+2} shows ${L.shows}: draw only the ${L.piece} from it.` ``. Keys of `GARMENT_LABELS` equal `GARMENT_CATEGORIES`. |
| `openai.test.ts` › "GARMENT_CATEGORIES are the outfit categories without accessory" | Equals `SUGGEST_CATEGORIES` minus `accessory` (imported from `outfitSuggest.js`). Guards the T-040 boundary: T-040 changes this test when it adds `accessory`. |
| `openai.test.ts` › "extra garment fields never reach the prompt; accessory and unknown categories are refused" | Through `openAiRenderCall` with a mock fetch: a garment `{ bytes, category: "bottom", name: "váy chữ A nâu" }` gives a prompt without `váy` or `nâu`, and the prompt equals `buildRenderPrompt(["bottom"])`. `category: "accessory"`, `"hat"`, `undefined` and `slot: "main"` (old shape) each give `bad_request` with 0 fetches. |
| `openai.test.ts` › "the longest possible prompt fits the outfit_render text ceiling" | AC 6: max `Buffer.byteLength(buildRenderPrompt(seq), "utf8")` over the same walk is ≤ `KIND_CEILINGS.outfit_render.textInputTokens`. |
| `openai.test.ts` (existing at 153-184, 214-237, 480-515) | Fixtures `slot` → `category`. The multipart test expects `buildRenderPrompt(["top","bottom","shoes"])` (the `input()` helper cycles `GARMENT_CATEGORIES`; use an explicit `["top","bottom","shoes"]` list so the fixture is a real outfit). |
| `server/ai/renderPlan.test.ts` › "top+bottom+outer+shoes+accessory -> categories top,bottom,outer,shoes; accessory is not shown" (update 69-84) | Order and category kept per garment |
| `renderPlan.test.ts` › "dress/set/ao_dai keep their own category; ..." (update 86-99) | `dress`→`dress`, `set`→`set`, `ao_dai`→`ao_dai`; no-photo rules unchanged |
| `renderPlan.test.ts` › "planGarments: garment keys are exactly itemId, photoId, driveFileId, category" | No user text can travel with a garment (AC 3) |
| `renderPlan.test.ts` › "BUG-019: a render drawn under style 1 is stale and keyed differently" | AC 4. The "fixed known vector" test (151-155) stays unchanged: it passes `styleVersion: 1` explicitly. |
| `server/ai/renderRoute.db.test.ts` › "a render drawn under an older style version -> hit with stale:true, 0 fetches" | First tap draws. Then `update tryon_renders set style_version = style_version - 1`. A normal tap answers `{ renderId: first.renderId, cached: true, stale: true }` with `fetches` still 1. |
| `renderRoute.db.test.ts` › "a miss draws once ..." (extra assertion) | The route sends categories (AC 5) |

## Approach
1. **Write the regression test first** (`openai.test.ts` › "names each garment by its category"). Run it against the unchanged `openai.js`, confirm it fails, and note the failure in impl-log.
2. **`openai.js`: categories, labels, prompt.** Decision on the slot type: **replace `slot` with `category`**. Do not keep both. The slot was only used for the label and the allow-list, so keeping it would leave a second field that can drift. T-040 then only adds `"accessory"` to `GARMENT_CATEGORIES` and one `GARMENT_LABELS` entry, and changes nothing else in the shape.
   ```js
   export const GARMENT_CATEGORIES = Object.freeze(/** @type {const} */ (["top","bottom","dress","set","ao_dai","outer","shoes"]));
   /** @typedef {(typeof GARMENT_CATEGORIES)[number]} GarmentCategory */
   /** @type {Readonly<Record<GarmentCategory, Readonly<{ shows: string, piece: string }>>>} */
   export const GARMENT_LABELS = Object.freeze({
     top:    Object.freeze({ shows: "a top (shirt, blouse, T-shirt or similar)", piece: "top" }),
     bottom: Object.freeze({ shows: "a bottom (skirt, trousers or shorts)", piece: "bottom" }),
     dress:  Object.freeze({ shows: "a dress", piece: "dress" }),
     set:    Object.freeze({ shows: "a matching set (top and bottom made as one set)", piece: "set" }),
     ao_dai: Object.freeze({ shows: "an ao dai (Vietnamese long tunic with its trousers)", piece: "ao dai" }),
     outer:  Object.freeze({ shows: "an outer layer (jacket, coat or similar)", piece: "outer layer" }),
     shoes:  Object.freeze({ shows: "a pair of shoes", piece: "shoes" }),
   });
   export const RENDER_PROMPT_BASE =
     "Draw the character in image 1 wearing the garments shown in the other images, as one full-body picture " +
     "on a plain light background, in the same illustrated style as image 1. Keep the character's face, hair, " +
     "body shape and pose from image 1. Each garment image names one piece: take only that piece from it, and " +
     "ignore any person, face, other clothing, bag, accessory, background and text in that photo. Do not add any " +
     "garment, bag or accessory that is not in the images. Show every named piece.";
   ```
   `buildRenderPrompt(categories)` builds the lines as `` `Image ${i + 2} shows ${GARMENT_LABELS[c].shows}: draw only the ${GARMENT_LABELS[c].piece} from it.` ``. The first line ("Image 1 is the character reference.") and the join stay as today. The labels are ASCII ("ao dai", not "áo dài"). This keeps the byte bound simple; English code and copy follow R6.
   `checkRenderInputs` uses `GARMENT_CATEGORIES.includes(g.category)` in place of `GARMENT_SLOTS.includes(g.slot)`. Update the JSDoc types at 85, 114 and 200 to `{ bytes: Uint8Array, category: string }`, and line 123 to `garments.map((g) => g.category)`. Set `RENDER_STYLE_VERSION = 2`, and add to its comment: "2: BUG-019 per-category labels".
3. **`renderPlan.js`**: import `GARMENT_CATEGORIES` from `./openai.js` (no import cycle: `openai.js` does not import `renderPlan.js`). Delete `SLOT_OF`. In `planGarments`, skip an item whose category is not in `GARMENT_CATEGORIES` (today that only skips `accessory`, as before) or that has no photo, and push `{ itemId, photoId, driveFileId, category }`. Update the JSDoc return type to use `import("./openai.js").GarmentCategory`. The order still comes from `arrange` (main → outer → shoes).
4. **`renderRoute.js:195`**: `category: g.category`.
5. **Tests** as listed. Then the README sentence.
6. **Spend ceiling check** (asked by the orchestrator). With the text above, the base is about 490 bytes and the reference line 36. The longest garment line (ao_dai) is about 100 bytes, so the worst sequence of 4 is about 930 bytes. That is at most 1,000 tokens, since a token is at least one byte. `KIND_CEILINGS.outfit_render.textInputTokens` (1,000, `server/ai/spendPrices.js:30-34`) therefore still covers it, and `spendPrices.js` is **not** changed. The AC 6 test pins this. If the implementer's final wording goes over 1,000 bytes, shorten the labels; do not raise the ceiling (that is a price-table change outside this ticket). T-040 adds a fifth line (about 90 bytes) and already plans to grow the render ceiling under D64. Note this in that ticket's follow-up.
7. Run all checks, including the DB tests.

Rules:
- R7: only the files above change.
- R8: pure logic changed (prompt, plan) and gets unit tests.
- R3/D59(3): no secret and no user text is added. The prompt is built only from module constants, and the "ignore any person" instruction stays.
- R1, R2, R4, R5, R6 and R9: not affected (no client, schema or photo-path change).

## Specialist input used
None (no consult files for BUG-019).

## Assumptions
- A1 (default: replace, not add): `slot` is replaced by `category` in the garment shape (`planGarments` → route → `openAiRenderCall`). No external caller uses `slot`; grep finds only `server/ai/openai.js`, `renderPlan.js`, `renderRoute.js` and their tests.
- A2 (default: the wording in Approach step 2): the exact English labels and base text are proposed here. Ming can change the wording at approval. The tests pin the text, so a change only means editing the constants and the expected strings.
- A3 (default: drop "including shoes"): "Show every garment, including shoes" becomes "Show every named piece". Shoes get their own named line now, and the old phrase pushes the model to invent shoes when none are sent, which conflicts with "add nothing". Without this change, it would stay as a known contradiction.
- A4 (default: one "ignore" sentence in the base, not repeated per image): this keeps the prompt within the 1,000 text-token ceiling without a price-table change. The ticket's example puts the ignore line per image. The model sees the same instruction in both forms, and each image line still says "draw only the X from it".
- A5 (default: `set` and `ao_dai` mean both pieces): a `set` or an `ao_dai` item is one item covering top and bottom, so its label says so, and "draw only the set" keeps both pieces of that set.
- A6 (default: bump to 2 only): `RENDER_STYLE_VERSION` goes 1 → 2. Existing renders show as stale and are not regenerated (D59(4), OQ-22). Cached hits still cost 0 until the user taps redraw.
- A7: no live model run in CI or by the implementer, because it spends credits (ticket technical notes). Ming checks the visual result after deploy.
- Hotspots: no ticket is `IN_PROGRESS`, `REVIEW` or `DONE` on the board. T-040 (BACKLOG, depends on BUG-019) will edit the same `openai.js` / `renderPlan.js` / `spendPrices.js` lines after this merges. BUG-018 (BACKLOG) touches the suggestion code (`outfitSuggest.js`), which this plan only imports from in a test.

## Blocking questions
None.

## Split proposal
None. About 60 lines of source and about 120 of tests, one cycle.
