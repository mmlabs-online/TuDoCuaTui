Status: READY

# Plan — T-040: Draw accessories in try-on renders

Gate: **plan-approval** (High paths `server/**` and `db/migrations/**`). Ming approves this plan, including the
assumptions A1–A8 below, before IMPLEMENT.

## Scope summary
- **D64** (work/decisions.md:73, amends D59 and OQ-20): "Accessories (category `accessory`: bags, scarves, hats,
  jewellery…) are sent with the other garment photos and drawn on the character, labelled by category, taking only
  that piece from the photo. An outfit holds at most one accessory (outfit rules), so a render sends at most 5 garment
  photos (main pieces, outer, shoes, accessory) instead of 4; the render spend ceiling grows with it. Items with no
  primary photo are still listed as not shown. The render credit price is unchanged unless Ming changes it in the AI
  settings. A prompt change bumps the render style version, so older renders show as stale."
- **D59(4)**: "Cache key = … the immutable garment photo ids … + character reference id + style version + model … A
  style-version or character change does not regenerate renders; a new one is drawn only on tap (OQ-22)."
- **D59(8)** (now amended by D64): "At most 4 garment photos per render (main pieces, outer, shoes); accessories are
  left out and listed as not shown. The stored photo is sent as it is, with the outgoing size capped by a test."
- **D53** / D59(5): the spend meter counts the model's pessimistic estimate; the credit price (13) is unchanged.
- Ticket scope: `planGarments` sends an accessory with a primary photo, max 5 garments; per-category accessory label;
  `MAX_GARMENTS` 4 → 5; bump `RENDER_STYLE_VERSION`; raise the `outfit_render` ceiling for 1 reference + 5 garments;
  check client copy.
- `docs/feature-list.md:418` (OQ-20 answer, "at most 4 photos … accessories left out") is superseded by D64; this plan
  adds a pointer to D64 there so the source of truth does not contradict the decision log.

Found during planning, **required by AC 2 and not named in the ticket** (see A1, A2):
- The DB check `tryon_renders.photo_ids` is `cardinality(photo_ids) between 1 and 4`
  (`db/migrations/20261212120000_tryon_renders.sql:18`). A 5-garment render would be charged by OpenAI and then fail
  the row insert (23514). It needs a new widening migration.
- The app mirror `checkRenderMeta` has `m.photoIds.length <= 4` (`server/ai/renders.js:31`).

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | [top, bottom, shoes, accessory] sends 4 garment photos plus the reference; `notShown` is empty. | `renderPlan.test.ts` › "T-040: top+bottom+shoes+accessory -> 4 garments (accessory last), notShown []"; `renderRoute.db.test.ts` › "T-040: top+bottom+shoes+accessory -> 5 image[] (reference + 4), notShown [], prompt = buildRenderPrompt([top,bottom,shoes,accessory])". |
| 2 | [top, bottom, outer, shoes, accessory] sends 5 garment photos; none dropped. | `renderPlan.test.ts` › "T-040: top+bottom+outer+shoes+accessory -> 5 garments in order top,bottom,outer,shoes,accessory; notShown []"; `renderRoute.db.test.ts` › "T-040: 5-garment outfit -> 6 image[], notShown [], row ready with 5 photo_ids, 13 credits"; `renders.db.test.ts` › DB check accepts 5 photo ids, rejects 6; `renders.test.ts` › checkRenderMeta accepts 5, rejects 6. |
| 3 | An accessory with no primary photo is still listed in `notShown`. | `renderPlan.test.ts` › "T-040: accessory without a primary photo or drive id -> notShown"; `renderRoute.db.test.ts` (reworded test at :576) and `renderLookup.db.test.ts` (reworded test at :280). |
| 4 | The prompt names the accessory image by category and says to draw only that piece; no item name in the prompt. | `openai.test.ts` › "T-040: the accessory image is labelled by category" (exact line); exhaustive "every possible prompt is built only from module constants" now walks 1..5 garments over 8 categories (37,448 prompts); "extra garment fields never reach the prompt" now uses an accessory with `name: "Túi tote sọc xám"` and asserts the prompt contains neither `Túi`, `tote` nor `sọc`. |
| 5 | `RENDER_STYLE_VERSION` bumped; older renders stale; cache key changes. | `renderPlan.test.ts` › "T-040 style version: RENDER_STYLE_VERSION is 3; a render drawn under style 2 is stale and keyed differently"; `renderLookup.db.test.ts` › "T-040: a ready render drawn under the previous style version -> lookup stale true, cost 0". |
| 6 | The spend ceiling covers 5 garments; the reservation test passes. | `spendPrices.test.ts` › "KIND_CEILINGS.outfit_render covers 1 + MAX_GARMENTS images …" (`imageInputTokens >= (1 + MAX_GARMENTS) * 2_000`) and "openai row prices outfit_render as 96_000 + 7_500 + 48_000 = 151_500 micro-USD"; `openai.test.ts` › "the longest possible prompt fits the outfit_render text ceiling" (walk to MAX_GARMENTS). |
| 7 | All checks pass, including DB tests. | `pnpm format:check`, `pnpm typecheck`, `pnpm test` **with `TEST_DATABASE_URL` set** (DB tests skip otherwise, `server/test/pg.ts:4-11`), `pnpm build`. impl-log records the DB-test run. |

## Ming verification after merge
1. **6 input images (A3).** Before the release is deployed (or at the latest before the first redraw), confirm in the
   live OpenAI `/v1/images/edits` reference that `gpt-image-2.6-flare` accepts 6 images in `image[]` and that a
   ~10.4 MiB multipart body is within its size limits. If not, stop the release; a follow-up lowers the cap.
2. Apply the migration `db/migrations/20261214140000_tryon_renders_five_photos.sql` with the release (the `migrate`
   one-shot; guardrail: agents never apply migrations to production). It must run before the new image serves renders.
3. After deploy: redraw the BUG-019 outfit; the grey striped tote appears on the character, and nothing else is added.
4. Console cost of that render is ≤ the new meter estimate ($0.1515).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/openai.js` | `MAX_GARMENTS` 4→5 (:53); add `"accessory"` to `GARMENT_CATEGORIES` (:58-60) and an `accessory` entry to `GARMENT_LABELS` (:63-77); reword `RENDER_PROMPT_BASE` (:79-84, A4); `RENDER_STYLE_VERSION` 2→3 with comment "3: T-040 accessories" (:42-43); fix the "1..4" doc comments (:101, :213). | AC 2, 4, 5 | **Yes** (`server/**`) |
| `server/ai/openai.test.ts` | Update the tests listed under Tests (BUG-019 accessory-refused cases, walks to 5, 5-garment size cap, category set). | AC 2, 4, 6 | **Yes** |
| `server/ai/renderPlan.js` | No logic change needed (accessory passes the `GARMENT_CATEGORIES` filter at :104 once added); update the doc comment at :85-87 ("caps the garments at 5 … items with no primary photo are not shown"). | AC 1–3 | **Yes** |
| `server/ai/renderPlan.test.ts` | Rewrite the "accessory is not shown" test (:69-84), the "no more than 4" walk (:117-136), the style-version test (:205-216); add T-040 tests. | AC 1–3, 5 | **Yes** |
| `server/ai/renders.js` | Add `export const RENDER_MAX_PHOTOS = 5` ("Mirrors the photo_ids check in db/migrations/20261214140000_tryon_renders_five_photos.sql") and use it instead of `4` at :31. | AC 2 (row insert would fail) | **Yes** |
| `server/ai/renders.test.ts` | Accept 1..5, reject 6; assert `RENDER_MAX_PHOTOS === MAX_GARMENTS`. | AC 2 | **Yes** |
| `server/ai/spendPrices.js` | `outfit_render`: `imageInputTokens` 10_000 → 12_000, `textInputTokens` 1_000 → 1_500; update the comment at :28-29 (1 reference + up to 5 garments; text = longest prompt ≈1,050 bytes rounded up with margin). `character_ref` unchanged. | AC 6 | **Yes** |
| `server/ai/spendPrices.test.ts` | 133_000 → 151_500 (:73-77); ceiling test (:91-98) uses `(1 + MAX_GARMENTS) * 2_000` and `textInputTokens >= 1_500`. | AC 6 | **Yes** |
| `db/migrations/20261214140000_tryon_renders_five_photos.sql` | **New.** Drop and re-add `tryon_renders_photo_ids_check` as `between 1 and 5` (text under Data model). | AC 2 | **Yes** (`db/migrations/**`) |
| `db/migrations/README.md` | One bullet for the new file (expand-only, no rows touched, manual rollback). | Migration convention | **Yes** |
| `server/ai/renders.db.test.ts` | :294-300: 6 photo ids rejected, 5 accepted; exactly one check constraint mentions `photo_ids` cardinality. | AC 2 | **Yes** |
| `server/ai/renderRoute.db.test.ts` | Reword :576-587; add the AC 1 and AC 2 route tests. | AC 1–3 | **Yes** |
| `server/ai/renderLookup.db.test.ts` | Reword :280-285; add the stale-by-style lookup test. | AC 3, 5 | **Yes** |
| `server/migrator.db.test.ts` | Add `const RENDER_FIVE = "20261214140000_tryon_renders_five_photos.sql"` and unlink it in `beforeCredit` (:640-664), next to `TRYON` (that helper removes the table this file alters). | Keeps the migrator tests green | **Yes** |
| `server/README.md` | :208 `POST /api/ai/render`: "caps the garments at 5"; garments are "main pieces, then outer, then shoes, then accessory"; only items with no photo are listed in `notShown`. | Docs match behaviour | **Yes** |
| `docs/feature-list.md` | :418 OQ-20 answer: append "**Amended 2026-12-14 (D64):** accessories are drawn; at most 5 photos." | Source of truth must not contradict D64 | No |

**Not changed (explicit):** `src/features/outfits/copy.ts`, `TryOnPanel.tsx`, `tryOn.ts` and their tests. The
consult found no client claim that accessories are left out (see Specialist input). `server/ai/renderRoute.js`,
`server/ai/renderLookup.js`, `server/ai/outfitSuggest.js`, `server/validate.js`: no change (the route has no cap of its
own, it reads `garments.map(...)` at :190-195; `MAX_ITEMS = 5` in `renderPlan.js:18` already allows 5 items).

## Data model / migration
New file `db/migrations/20261214140000_tryon_renders_five_photos.sql` (forward-only, expand-only; the applied
`20261212120000_tryon_renders.sql` is not edited). The inline column check from the original `create table` has the
Postgres default name `tryon_renders_photo_ids_check`:

```sql
-- T-040 (D64): a try-on render can use 5 garment photos (main pieces, outer, shoes, accessory), so
-- tryon_renders.photo_ids allows 1..5 ids (was 1..4 in 20261212120000_tryon_renders). Widening only: every existing
-- row passes and an older image (at most 4) still writes. No row is read or written; RLS and FORCE are unchanged.
-- Manual rollback (never run automatically; fails while a row holds 5 ids, delete those renders first):
--   alter table tryon_renders drop constraint tryon_renders_photo_ids_check;
--   alter table tryon_renders add constraint tryon_renders_photo_ids_check
--     check (cardinality(photo_ids) between 1 and 4 and array_position(photo_ids, null) is null);
alter table tryon_renders drop constraint tryon_renders_photo_ids_check;
alter table tryon_renders add constraint tryon_renders_photo_ids_check
  check (cardinality(photo_ids) between 1 and 5 and array_position(photo_ids, null) is null);
```
No new table, column or index; RLS (R2) unchanged. If `drop constraint` fails because the name differs, the file fails
loudly in the DB tests; fix the name, never use `if exists`.

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| POST | `/api/ai/render` | unchanged (1–5 item ids) | unchanged shape `{ renderId, cached, stale, notShown }`; an accessory with a photo is now drawn and no longer in `notShown` | unchanged | unchanged |
| GET | render lookup | unchanged | unchanged shape; `cost`/`notShown` follow the same rule | unchanged | unchanged |

Behaviour note: an outfit **with** an accessory now has a different photo set, so the old render is not a stale hit; the
lookup prices a new draw (13). Outfits **without** an accessory hit their old render as `stale: true` for 0 credits.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `renderPlan.test.ts` › "T-040: top+bottom+outer+shoes+accessory -> 5 garments in order top,bottom,outer,shoes,accessory; notShown []" (replaces :69-84) | AC 2 |
| `renderPlan.test.ts` › "T-040: top+bottom+shoes+accessory -> 4 garments, accessory last, notShown []" | AC 1 |
| `renderPlan.test.ts` › "T-040: accessory without a primary photo, or without a drive id -> notShown; dress+accessory(no photo) -> garments [dress]" | AC 3 |
| `renderPlan.test.ts` › "no valid outfit gives more than MAX_GARMENTS garments; some outfit gives exactly 5; any 6 items -> null" (replaces :117-136; walk to 6 picks; import `MAX_GARMENTS`) | AC 2 |
| `renderPlan.test.ts` › "T-040 style version: RENDER_STYLE_VERSION is 3; a render under style 2 is stale and keyed differently" (replaces :205-216 "BUG-019 style version", which pins 2) | AC 5 |
| `openai.test.ts` › "render prompt (BUG-019)" + new "T-040: the accessory image is labelled by category": `buildRenderPrompt(["top","bottom","outer","shoes","accessory"])` line 6 is exactly `Image 6 shows an accessory such as a bag, scarf, hat or jewellery: draw only the accessory from it.` | AC 4 |
| `openai.test.ts` › "every possible prompt is built only from module constants…" (:203-225): walk to `MAX_GARMENTS`, count `8 + 64 + 512 + 4096 + 32768` | AC 4 |
| `openai.test.ts` › "base prompt: take only the named piece, ignore everything else, add nothing" (:227-241): new exact text (A4); still matches `/ignore any person/`, `/other clothing/`, "Do not add any garment, bag or accessory that is not in the images" | AC 4 |
| `openai.test.ts` › "GARMENT_CATEGORIES are exactly the outfit categories" (replaces :243-247 "without accessory"): equals `SUGGEST_CATEGORIES` sorted | AC 2 |
| `openai.test.ts` › "the longest possible prompt fits the outfit_render text ceiling" (:249-257): walk to `MAX_GARMENTS`; also record the max in impl-log | AC 6 |
| `openai.test.ts` › "extra garment fields never reach the prompt; unknown categories are refused" (:259-278, BUG-019): drop `{ category: "accessory" }` from the refused list; add an accepted accessory garment with `name: "Túi tote sọc xám"` whose prompt equals `buildRenderPrompt(["accessory"])` and contains no `Túi`/`tote`/`sọc`; `hat`, `undefined`, `{ slot }` stay refused | AC 4 |
| `openai.test.ts` › "input checks -> bad_request with zero fetches" (:285-308): "5 garments" → "6 garments" (`input(6)`) | AC 2 |
| `openai.test.ts` › "multipart …" : add a case with `input(5)` → 6 `image[]` named reference, garment-1..5 | AC 2 |
| `openai.test.ts` › "outgoing image size is capped: RENDER_MAX_BYTES + MAX_GARMENTS x GARMENT_MAX_BYTES" (:280-283) = `400 KiB + 10 MiB`; and :579-590 builds `MAX_GARMENTS` × 2 MiB garments | AC 2, D59(8) |
| `openai.test.ts` › checkRenderInputs table (:552-577): "5 garments" accepted, "6 garments" refused. `input()` helper (:117-123) cycles 5 categories, so `input(6)` is fine | AC 2 |
| `renders.test.ts` › "accepts 1-5 distinct uuids…" / "rejects 0 or 6 photo ids…"; "RENDER_MAX_PHOTOS equals MAX_GARMENTS" | AC 2 |
| `spendPrices.test.ts` › "openai row prices outfit_render as 96_000 + 7_500 + 48_000 = 151_500 micro-USD, an integer >= 1" | AC 6 |
| `spendPrices.test.ts` › "KIND_CEILINGS.outfit_render covers 1 + MAX_GARMENTS images and the F-705 observed output…": `imageInputTokens >= (1 + MAX_GARMENTS) * 2_000`, `textInputTokens >= 1_500` | AC 6 |
| `renders.db.test.ts` › "DB check rejects … 0 or 6 photo ids …; accepts 5" (:294-307) | AC 2 |
| `renderRoute.db.test.ts` › "T-040: top+bottom+shoes+accessory -> 5 image[] (reference + 4), notShown [], prompt = buildRenderPrompt([top,bottom,shoes,accessory])" | AC 1 |
| `renderRoute.db.test.ts` › "T-040: top+bottom+outer+shoes+accessory -> 6 image[], notShown [], row ready with the 5 photo ids, 13 credits" | AC 2 |
| `renderRoute.db.test.ts` › reword :576: "top+bottom with photos, shoes without, accessory with photo -> 3 garments sent, notShown = [shoes]"; plus "accessory without photo -> notShown = [accessory]" | AC 3 |
| `renderLookup.db.test.ts` › reword :280: "accessory with a photo is not in notShown; priced 13"; add "accessory without a photo is listed in notShown" | AC 1, 3 |
| `renderLookup.db.test.ts` › "T-040: a ready render drawn under the previous style version -> lookup stale true, cost 0" (draw by POST, then `update tryon_renders set style_version = RENDER_STYLE_VERSION - 1`, like the character-bump test at :287-299) | AC 5 |

## Approach
1. `openai.js`: add `"accessory"` as the last entry of `GARMENT_CATEGORIES`; add
   `accessory: Object.freeze({ shows: "an accessory such as a bag, scarf, hat or jewellery", piece: "accessory" })`
   (the line template stays `Image N shows <shows>: draw only the <piece> from it.`, so no item name can enter, R3/D59).
   Set `MAX_GARMENTS = 5`, `RENDER_STYLE_VERSION = 3`. Replace `RENDER_PROMPT_BASE` with the A4 text.
2. `renderPlan.js`: nothing but the doc comment; `arrange` (`outfitSuggest.js:262-299`) already orders main → outer →
   shoes → accessory and allows at most one accessory, so the 5-garment cap holds by construction.
3. `renders.js`: `RENDER_MAX_PHOTOS = 5`, used in `checkRenderMeta`.
4. Migration + README bullet; `migrator.db.test.ts` `beforeCredit` unlinks the new file.
5. `spendPrices.js` ceilings (A5, A6).
6. Tests as listed; docs (`server/README.md:208`, `docs/feature-list.md:418`).
7. Run all checks with `TEST_DATABASE_URL` set; record the longest prompt byte count in impl-log.

Rules: R1 (no client change; the data path is unchanged), R2 (new migration file, never edit the applied one; RLS
unchanged; no `src/types/database.ts` exists for this Postgres schema to regenerate), R3 (prompt built only from module
constants, no item names), R5 (nothing derived stored), R7 (stale-banner wording and test-fixture renames go to
follow-ups), R8 (every changed pure function has tests).

## Specialist input used
- consult-frontend-developer.md rec 1, 3: **adopted**. No change to `copy.ts`, `TryOnPanel.tsx` or the consent text
  (copy.ts:121 says "từng món", which already covers accessories, and it is locked to D59(7) by copy.test.ts:94-97).
  The reviewer should not expect a client diff.
- Rec 2 (rename the "Vòng cổ"/"Túi" fixtures): **rejected for this ticket**, listed as a follow-up (cosmetic, R7).
- Rec 4 (contract unchanged; stale path): **adopted**. `notShown` keeps its shape; a stale-by-style lookup DB test is
  added. Correction: the stale lookup returns cost 0, not 13 (`renderCost` at renderPlan.js:82 returns 0 when a
  ready render exists and redraw is false).
- Risk "stale banner says character version": **follow-up**, not in this diff.
- Open question (name the photo count in the consent): **not adopted**. D64 does not ask for it.

## Assumptions
Defaults that apply unless Ming says otherwise at the plan gate:
- **A1 — DB migration in scope.** `tryon_renders.photo_ids` allows only 1..4, so AC 2 cannot pass without the new
  widening migration (`db/migrations/**`, High). Default: include it in T-040, as planned above. It is expand-only:
  an older image keeps working, and rollback only fails if a 5-photo row exists.
- **A2 — `checkRenderMeta` cap.** `renders.js:31` mirrors the DB check (`<= 4`). Default: raise it to 5 with a
  `RENDER_MAX_PHOTOS` constant tested against `MAX_GARMENTS`.
- **A3 — OpenAI accepts 6 input images: not confirmed from the repo.** No adapter code, doc or spike in the repo states
  a maximum. The F-705 spike sent at most 3 images live (`work/tickets/F-705/result.md:115`). F-711.2 designed for 5
  (1 + 4) and also left "`image[]` field name" to Ming (`work/tickets/F-711.2/plan.md:46-54`). OpenAI's published
  reference for the GPT Image `images/edits` endpoint, as of my knowledge, allows up to 16 input images per request,
  but it is not verified for `gpt-image-2.6-flare`, and no live API was called. Default: proceed; Ming confirms before
  the release (Ming verification step 1). If the model refuses 6, the call fails as `bad_request`/`provider_*`, credits
  are refunded and the spend estimate stays in the meter (existing behaviour). The outgoing body grows to at most
  ~10.4 MiB (5 × 2 MiB + 400 KiB). Same caveat for the provider's body limit.
- **A4 — Base prompt reworded.** The BUG-019 base tells the model to "ignore any … bag, accessory … in that photo",
  which contradicts drawing a bag from its own photo. Default text (exact):
  `"Draw the character in image 1 wearing the pieces shown in the other images, as one full-body picture " +
  "on a plain light background, in the same illustrated style as image 1. Keep the character's face, hair, " +
  "body shape and pose from image 1. Each of the other images names one piece: take only that piece from it, and " +
  "ignore any person, face, other clothing, other bag or accessory, background and text in that photo. Do not add any " +
  "garment, bag or accessory that is not in the images. Show every named piece."`
- **A5 — Accessory label wording.** It keeps the BUG-019 line template ("Image N shows …: draw only the accessory from
  it."), with `shows` = "an accessory such as a bag, scarf, hat or jewellery". It does not use the ticket's literal
  "draw only that piece from this image". This keeps the per-category design (one category + one label) and the
  exhaustive test simple.
- **A6 — Spend ceilings.** `imageInputTokens` 12,000 (6 × 2,000, the F-711.2 per-image assumption) and
  `textInputTokens` 1,500. The longest prompt is estimated at ≈1,050 UTF-8 bytes (≈510 base + 36 reference line +
  5 × ≤100 label lines); the test enforces it exactly. The meter estimate per render goes from 133,000 to 151,500
  micro-USD ($0.133 → $0.1515). The credit price (13) is unchanged (D64, ticket out-of-scope).
- **A7 — Stale vs new draw.** Old renders of outfits without an accessory become `stale: true` (0 credits on a normal
  tap, 13 on redraw). Outfits with an accessory with a photo have a new photo set, so they are a cache miss and a tap
  draws for 13 credits. This follows D59(4) and OQ-22.
- **A8 — Migration timestamp.** `20261214140000` follows the latest file `20261214130000_account_deletions.sql`. If
  another branch lands a later migration first, rename on rebase.
- Hotspots: no other ticket is `IN_PROGRESS`, `REVIEW` or `DONE` on the board (`work/backlog.md`). BUG-019 is merged
  (per the orchestrator; the code has `GARMENT_LABELS`/`category`), but the board row (:166) still shows BACKLOG, so the
  orchestrator should sync it.
- Follow-ups (not in this diff): neutral stale wording (copy.ts:138); rename the "Vòng cổ"/"Túi" `notShown` fixtures
  (TryOnPanel.test.tsx:196-202, copy.test.ts:113).

## Blocking questions
None.

## Split proposal
None. The estimate is about 200–300 changed lines, mostly tests.
