# F-705 result: sticker spike, closed with a direction change

Status: DONE (phase 2). Ming closed the spike without blind scoring and chose a direction.

## Summary and decision
- **Recommended direction (Ming's choice): OpenAI `gpt-image-2.6-flare` full-body 3D character try-on** (stylised 3D character wearing the items, generated per outfit through `/v1/images/edits`, with the first render passed back as a character reference) instead of Claude SVG stickers plus a layered compositor.
- **Gate:** the 8/10 blind-recognizable gate was **not applied** (Ming: "Chốt luôn, không chấm", 2026-12-11). There are no blind scores; `blind-sheet.md` is marked not scored. Claude SVG v0 and v1 were never scored.
- Why: Claude SVG stickers are acceptable flat art but sets, sheer fabrics, scale and layering break in the composite (see Composite); the try-on renders achieved the requested stylised 3D look, one consistent character across outfits, and faithful garments.
- Total spike spend about **$1.75** (0.05 OpenAI 2026-12-08, Claude v0 0.304, v1 0.791, extra 0.426, try-on about 0.17; the cumulative figure in the ticket Notes is 1.75).
- Reverses D58's provider choice; needs a new decision and a re-plan of F-708/F-709 (see "Needs Ming").

## Scope note
Ming (2026-12-11, later) chose Claude SVG only: Gemini image models answer 429 "free tier, limit 0", so Gemini was not run and no photo was sent to it (the only Gemini request that carried an item photo was item 1, rejected with 429 before generation). OpenAI was dropped (D58). The feature list and D58 still say Gemini/OpenAI; Ming records the amendment.

## Claude SVG stickers (v0 and v1, not scored): settings
Two prompt versions were run. v1 (`spike-v1`) was meant to be the scored set but nobody scored it (Ming closed without scoring); v0 (`spike-v0`) is kept as a note only (Ming: "chưa đẹp", wrong shape/details and border/layout) and was not scored.
- Model `claude-opus-5-5`, endpoint `POST https://api.anthropic.com/v1/messages`, no extended-thinking parameter (the model still reported some adaptive thinking tokens on v1: see impl-log), default temperature, one call per item, no retry, skip-if-exists guard. v0 `max_tokens` 16000; v1 `max_tokens` 12000.
- Input: `prepared/{n}.jpg`, JPEG q85, long edge = min(768, source), never upscaled; faces, text and logos blurred; item 8 cropped to the girl on the right.
- Per-item hints (same in v0 and v1; v1 puts the hint first in the user text, v0 put it after the shared text):
  - 1: The item is a dark teal flared A-line midi skirt (ignore the white top).
  - 2: The item is a green-and-white tropical-print long-sleeve blouse (ignore the shorts, hat and bag).
  - 3: The item is a sport set shown together: a white T-shirt with black shoulder stripes and black shorts with white side stripes.
  - 4: The item is a pair of black high-waist tapered trousers (ignore the white shirts; draw one pair).
  - 5: The item is a red off-shoulder tulle mermaid gown with a gold embroidered bodice and a large fabric rose at the waist.
  - 6: The item is a cream ao dai-style gown with a long cape and gold embroidery.
  - 7: The item is a lilac sequined mermaid gown with a tulle train.
  - 8: The item is the red crew-neck sweatshirt with a white collar worn by the person (ignore the green sweatshirt, the bag and the plant).
  - 9: The item is a red velvet Santa dress with white fur trim and a black belt (ignore the hat and the cape if they are separate).
  - 10: The item is a set shown together: a white cartoon-print T-shirt and black joggers with white side stripes.

### Prompt spike-v1 (scored), verbatim
System prompt: `You are an expert vector illustrator who draws faithful, detailed clothing stickers as clean SVG. You study the reference photo carefully before drawing and match the real garment's shape, proportions and print exactly.`

User text = per-item hint + line break + this text:
```
Task: redraw the clothing item in the photo as a die-cut sticker in SVG.
STEP 1 (analysis, written as a short plain-text preamble BEFORE the <svg>, max 12 lines): study the photo and list the garment's silhouette, proportions (length vs width, where the hem falls, sleeve length and shape, neckline/collar, waist position, flare/taper/train), closures and the exact pattern, print, lace, embroidery, sequins and trim colours. Ignore the person, face, hands, background, text and logos.
STEP 2: draw ONE faithful front view of the garment only, flat-lay / ghost-mannequin style, upright, symmetrical unless the garment is not, as if worn by an invisible body. Copy the photo's proportions precisely (do not simplify the shape into a generic icon); keep every distinctive detail (collar, sleeves, belt, rose, fur trim, side stripes, print motifs). Show patterns with <pattern> fills and many small shapes, folds, seams and subtle shading (gradients) rather than flat single colours.
LAYOUT: garment centred on the 512x512 canvas, upright, no distortion or rotation, filling about 80-85% of the canvas (roughly 410-435 px on its longest side, with the longest side not passing the 40 px margin), equal margins left/right and top/bottom.
BORDER: one consistent white die-cut outline about 9 px wide all around the whole garment. Build it like this: first draw a single silhouette path of the entire garment (the union outline), fill white, stroke white with stroke-width 18, stroke-linejoin round, stroke-linecap round, painted BEHIND the garment (so only about 9 px of white shows outside it). Optionally put a copy of that silhouette behind it, offset by (3,4) px, fill black with opacity 0.15, as a soft shadow (no filters). For a SET of two pieces, arrange both pieces as one balanced composition, close enough (gap under 14 px) that they share ONE single white outline that wraps both; never give each piece a separate border.
RULES: Output the short preamble, then exactly one self-contained SVG: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">. Transparent background (no full-canvas background shape). Use only inline vector shapes, paths, <pattern>, gradients and clipPaths referenced by #id; no raster <image>, no <text>, no scripts, no foreignObject, no external references, no event attributes, no CSS imports (do not write these words in comments either). Nothing after </svg>.
```

### Prompt spike-v0 (not scored), verbatim
System prompt: `You are an illustrator who draws clothing stickers as clean, detailed vector SVG artwork.`

User text = shared text + per-item hint + output rule. Shared text: `Draw a die-cut sticker of the clothing item shown in the photo. Show only the garment (item), front view, upright and laid out as if worn by an invisible body: no person, no face, no hands, no mannequin, no hanger, no text, no logo, no watermark. Keep the exact colours, print motifs, lace, embroidery, sequins, buttons and trims, and the silhouette of the garment. The whole garment is centred and fully inside the picture with some margin, with a thick white die-cut sticker border around it.` Output rule: `Output exactly one self-contained SVG and nothing else (no explanation, no code fence): <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">. Transparent background (no full-canvas background shape). Use only vector shapes, paths, gradients and filters defined inline; no <image>, no <text>, no <script>, no <foreignObject>, no external references, no event attributes, no CSS @import.`

## Pricing
- Source: https://docs.claude.com/en/docs/about-claude/pricing and .../models/overview, fetched 2026-12-11. Row: Claude Opus 5.5 $4 / MTok input, $20 / MTok output (Fable 5.2 $8 / $40 was the most capable; its estimated cost of about $0.26 per sticker exceeded the $0.25 threshold, so the next model down was used). Haiku 5.5 (reference, no call): from $0.10 in / $0.50 out per MTok.
- Image input tokens: small images (about 130-290 px) added only a few hundred tokens (input 431 tokens for item 1 including the prompt).
- Anthropic training terms: not verified (see D54 note).

## Inputs
| Item | Source px | Prepared px | Prepared bytes | SHA-256 |
|---|---|---|---|---|
| 1 | 133x199 | 133x199 | 4110 | 804c8df97addbf7f... |
| 2 | 134x201 | 134x201 | 4200 | 7383a04a81ea9c35... |
| 3 | 210x210 | 210x210 | 7368 | 23394290c136dc56... |
| 4 | 210x210 | 210x210 | 11782 | e75d1dbb73d271cc... |
| 5 | 195x292 | 195x292 | 9662 | fa2c361ec73bc2de... |
| 6 | 195x292 | 195x292 | 6522 | a113e01a9e397678... |
| 7 | 195x216 | 195x216 | 5873 | 75a8d5256e1095c5... |
| 8 | 134x180 | 84x170 | 5265 | 74e3892b36484ffa... |
| 9 | 132x180 | 132x180 | 9744 | cca35ab3a99eb770... |
| 10 | 214x214 | 214x214 | 10097 | b9d0c34ca9346194... |

## Calls
### spike-v1 (10 paid calls; unscored)
| Item | Model | HTTP | Latency s | In tok | Out tok | stop_reason | Validation | SVG B | SVG gzip B | PNG512 B | Corner alpha 0 | Elements | Cost $ |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | claude-opus-5-5 | 200 | 27.8 | 1017 | 3325 | end_turn | ok | 4395 | 1172 | 51101 | yes | 57 | 0.0706 |
| 2 | claude-opus-5-5 | 200 | 34.8 | 1029 | 4060 | end_turn | ok | 4679 | 1216 | 81919 | yes | 54 | 0.0853 |
| 3 | claude-opus-5-5 | 200 | 32.8 | 1054 | 3621 | end_turn | ok | 3878 | 1100 | 36817 | yes | 68 | 0.0766 |
| 4 | claude-opus-5-5 | 200 | 26.7 | 1049 | 2811 | end_turn | ok | 3810 | 1096 | 26703 | yes | 47 | 0.0604 |
| 5 | claude-opus-5-5 | 200 | 49.6 | 1072 | 5671 | end_turn | ok | 6907 | 2134 | 62951 | yes | 107 | 0.1177 |
| 6 | claude-opus-5-5 | 200 | 31.9 | 1055 | 3619 | end_turn | ok | 4425 | 1317 | 52773 | yes | 67 | 0.0766 |
| 7 | claude-opus-5-5 | 200 | 25.6 | 1030 | 2868 | end_turn | ok | 3549 | 1078 | 45256 | yes | 62 | 0.0615 |
| 8 | claude-opus-5-5 | 200 | 26.0 | 1019 | 2941 | end_turn | ok | 3438 | 974 | 38539 | yes | 40 | 0.0629 |
| 9 | claude-opus-5-5 | 200 | 36.4 | 1027 | 4123 | end_turn | ok | 4827 | 1266 | 43235 | yes | 60 | 0.0866 |
| 10 | claude-opus-5-5 | 200 | 37.9 | 1049 | 4408 | end_turn | ok | 5671 | 1520 | 49923 | yes | 71 | 0.0924 |

### spike-v0 (not scored, 10 paid calls)
| Item | Model | HTTP | Latency s | In tok | Out tok | stop_reason | Validation | SVG B | SVG gzip B | PNG512 B | Corner alpha 0 | Elements | Cost $ |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | claude-opus-5-5 | 200 | 8.4 | 431 | 870 | end_turn | ok | 1530 | 605 | 30007 | yes | 29 | 0.0191 |
| 2 | claude-opus-5-5 | 200 | 12.7 | 443 | 1336 | end_turn | ok | 2226 | 773 | 54638 | yes | 29 | 0.0285 |
| 3 | claude-opus-5-5 | 200 | 11.0 | 468 | 1363 | end_turn | ok | 2483 | 809 | 29007 | yes | 39 | 0.0291 |
| 4 | claude-opus-5-5 | 200 | 8.5 | 463 | 1099 | end_turn | ok | 1999 | 669 | 14214 | yes | 27 | 0.0238 |
| 5 | claude-opus-5-5 | 200 | 15.3 | 486 | 1848 | end_turn | ok | 3237 | 1115 | 42884 | yes | 57 | 0.0389 |
| 6 | claude-opus-5-5 | 200 | 13.3 | 469 | 1506 | end_turn | ok | 2582 | 931 | 31395 | yes | 42 | 0.0320 |
| 7 | claude-opus-5-5 | 200 | 11.9 | 444 | 1418 | end_turn | ok | 2424 | 825 | 35780 | yes | 35 | 0.0301 |
| 8 | claude-opus-5-5 | 200 | 10.3 | 433 | 1310 | end_turn | ok | 2218 | 728 | 28814 | yes | 24 | 0.0279 |
| 9 | claude-opus-5-5 | 200 | 12.4 | 441 | 1526 | end_turn | ok | 2680 | 973 | 24631 | yes | 40 | 0.0323 |
| 10 | claude-opus-5-5 | 200 | 16.5 | 463 | 2011 | end_turn | ok | 3424 | 1120 | 24865 | yes | 50 | 0.0421 |

## Cost (Claude SVG)
- spike-v1 total $0.7906, average $0.0791 per sticker, maximum $0.1177 (longer prompt, analysis preamble and richer SVG: about 2.6x v0). spike-v0 total $0.3039. Earlier OpenAI call (2026-12-08) about $0.05. Cumulative spike spend about $1.14.
- Comparison with the D53 ~$0.04 assumption: v1 Claude SVG averages about $0.079 per sticker (about double); an OpenAI render is about $0.04-$0.05.

## Scores
None. Ming closed the spike without scoring, so the v1 blind sheet (`blind-sheet.md`) is unanswered and v0 was never scored. The key (`blind/key.json`) stays in the scratchpad and is not needed.

## Gate
Not applied (Ming decided directly from the 3 try-on renders; see Summary). No X/10 is recorded for Claude SVG. Unlocking or cancelling F-708/F-709/F-710 is Ming's decision (see "Needs Ming").

## Transparency
Claude SVG stickers are natively transparent (all 10 v1 rasters and the 5 extra have alpha 0 at the four corners; no soft flags). For the chosen try-on direction transparency is not needed: the output is a full-scene render (opaque background, `background: opaque`).

## Sizes
SVG bytes (raw and gzip) and 512 PNG bytes are in Calls. F-708.4 consequence: planned serving accepts PNG/WebP magic bytes and no SVG, so a Claude-SVG choice needs raster conversion (browser before upload, or a new server dependency, Ming's decision under D48) or a sanitised-SVG serving rule (new decision). Recommended stored form: not applicable under the chosen try-on direction.

## Try-on calls (OpenAI, Ming's decision; orchestrator made the calls)
- Endpoint `POST https://api.openai.com/v1/images/edits`, model `gpt-image-2.6-flare`, size 1024x1536, quality medium, output PNG, opaque background. 4 paid calls, all HTTP 200 (6.6-8.5 s). Inputs were the prepared JPEGs (long edge at most 292 px, never upscaled, faces blurred); outputs 1024x1536 PNG (about 1.65-1.8 MB each).
- Approach: one call per outfit. A = E4 dress photo only (to create the character). B and C pass render A as a character reference plus the garment photos (B = item 2 blouse + item 1 skirt; C = item 8 sweatshirt + item 4 trousers), so the same face, hair and body appear in every render.
- Prompts. First test (E4), verbatim:
```
Create a full-body 3D animated-film style character render (soft stylized 3D, like a modern animated movie still): a friendly young Vietnamese woman with a short dark bob haircut, warm smile, standing upright facing the viewer, arms relaxed, white sneakers. She is wearing EXACTLY the garment shown in the reference photo: copy its colour, fabric sheen, neckline, straps, bow, bodice seams, waist and skirt shape and length faithfully. Ignore the person, face, background and any text in the reference; use only the garment. Plain soft light-blue studio background, gentle shadow under the feet, no text, no logo, no frame.
```
  Style block used for A, B and C (verbatim, `tryon/style.txt`):
```
Stylized 3D animated feature-film character render (Pixar/Disney-like 3D CGI look, NOT a photo, NOT a 2D illustration): smooth soft-shaded 3D skin, slightly stylized proportions (head a bit large, big expressive brown eyes, small nose), soft global illumination with subsurface scattering, gentle rim light, high-quality 3D cloth simulation with visible fabric folds and texture. A friendly young Vietnamese woman with a short dark bob haircut, warm smile, standing upright facing the viewer, full body from head to shoes, arms relaxed at her sides. Background: plain soft pastel light-blue gradient, soft contact shadow under the feet. No text, no logo, no frame, no extra people.
```
  The per-call garment instruction appended to the style block for A, B and C (about 80, 130 and 135 text tokens) was composed by the orchestrator and not saved as a file, so it is not reproduced verbatim here; the call usage below is exact.
- Usage and cost (rates from the 2026-12-08 read: $8 image-in, $5 text-in, $30 out per MTok; NOT verified today, `platform.openai.com` price page not re-read):
| Call | Image in tok | Text in tok | Out tok | Cost $ |
|---|---|---|---|---|
| E4 test | 208 | 121 | 1132 | 0.0362 |
| A (E4 dress, strong 3D prompt) | 208 | 200 | 1132 | 0.0366 |
| B (A ref + blouse + skirt) | 1770 | 253 | 1132 | 0.0494 |
| C (A ref + sweatshirt + trousers) | 1798 | 255 | 1132 | 0.0496 |
Total about $0.172 ($0.036-$0.050 per render; about $0.04-$0.05 compares with the D53 ~$0.04 budget, so a per-outfit render fits it).
- Observations (render `tryon/tryon-3.png`): the first test (E4) was faithful but looked like a semi-realistic illustration with a grey background; the stronger style block gave the requested stylised 3D look. Character consistent across A, B and C with the reference approach. Garments faithful (halter bow and satin sheen; leaf print, collar and teal A-line midi; white collar under the red sweatshirt, ribbed cuffs, tapered black trousers). Misses: footwear was ignored in A and B (heels instead of the requested white sneakers); the leaf print is simplified; the E4 background was grey instead of light blue.

## Needs Ming
1. A new decision in `work/decisions.md` replacing D58 (provider and approach: OpenAI 3D character try-on). This ticket does not write decisions.
2. Re-plan F-708 and F-709: F-708 (sticker generation, transparency, storage) and F-709 (avatar presets, layered compositor, per-garment anchors) are built around stickers and a compositor; with per-outfit full-scene renders they change or fold into a try-on feature. F-710 stays the fallback; the 8/10 gate result is "not applied".
3. Update the feature-list F-705 wording (still names Gemini and OpenAI) and the ticket Goal/AC1; tidy M-41/M-55/M-56 in `work/ming-todo.md`.
4. Confirm the OpenAI account terms exclude training (D54), the live OpenAI price, and the per-outfit budget (a render costs about $0.04-$0.05).
5. Footwear and print simplification: decide whether a shoe photo or a stronger prompt is acceptable.

## F-708 / F-709 / F-710 and F-708.2 limits
- Input size used: prepared JPEGs of at most 292 px on the long edge (below the 768 px default; never upscaled). Output: 1024x1536 PNG, about 1.7 MB, opaque scene, so transparency and background removal are not needed for try-on renders; but 1.7 MB per render needs compression (WebP/JPEG) for storage and serving, which F-708.4 must plan.
- Sticker path (if kept as a fallback): SVG is small (about 3.4-6.9 KB raw, 1.2 KB gzip) but F-708.4 serving accepts PNG/WebP only (see Sizes).

## Gemini
Not run (free tier, 429 limit 0 on image models, Ming's choice; M-56 cancelled). Gemini image quality and price remain untested. `ai.google.dev` was also blocked by the agent proxy, so no Gemini price was read.

## Recommendation and D54 notes
- Recommendation: OpenAI 3D character try-on (Ming's choice, not a measured gate result). Claude SVG stickers remain a viable cheap fallback only for flat single garments.
- D54: item photos (blurred faces and text, up to 292 px) were sent to Claude (Anthropic API, 25 calls: 10 v0, 10 v1, 5 extra) and to OpenAI (E4 and the character-reference try-on calls, plus one call on 2026-12-08). Anthropic and OpenAI training-exclusion terms on the shared account were NOT verified by this spike: check them before any real user photo is sent (D54 requires a paid tier whose terms exclude training). No automatic image retry was used; no idempotency key was available on these calls.

## Extra demo (Ming, 5 items, not scored)
Ming asked (2026-12-11, after v1) for 5 extra items drawn from an app screenshot as a demo. They are not part of the scored 10, not on the blind sheet and not in the gate. Same model `claude-opus-5-5` and prompt `spike-v1` (only the per-item hint differs), one call per item, no retry; photos cropped from the screenshot (about 204x249 px, never upscaled; faces blurred; the bottom ~25 px were cut to drop the "0x chua mac" pill, so some hems are cropped).
- 5 paid calls, all HTTP 200, `end_turn`, valid SVG, corner alpha 0. Cost $0.0584-$0.1054 per sticker, total $0.4255 (ledger entries tagged `extra`). Cumulative spike spend about $1.57.
- Observations: E1 navy set is recognizable (camisole + shorts, shorts slightly squat, top hem flare exaggerated); E2 brown halter dress has the right V neckline and gathered bust but a very narrow top (neck straps merge into a notch); E3 sheer black cardigan is weak: drawn as a dark boxy opaque jacket, the sheerness and the draped batwing sleeves are lost; E4 red satin halter dress is good (bow at the neck, sheen, flared skirt); E5 light blue off-shoulder dress is good but plainer than the photo (pleated skirt, no visible waist seam detail). Scratchpad: `extra-sheet.png`.

## Composite (OQ-9, non-gating, no new paid calls)
Scratchpad `composite/composite.html` rendered to `composite.png` (2x, offline, headless Chrome instead of Playwright because Playwright is not installed in the venv). One neutral inline-SVG avatar with fixed anchors (shoulder y135, waist 265, hip 335, knee 470, ankle 600 in a 300x640 frame). Stickers are scaled uniformly (no distortion) so the garment's non-transparent bounding-box height fits the anchor span (tops shoulder to hip, bottoms waist to ankle or mid-calf, dresses shoulder to above/below knee) and centred on the body axis; layer order bottoms, tops, dresses, outerwear. Outfits: blouse + skirt, sweatshirt + trousers, E4 dress, E1 set, E3 cardigan over E5 dress. Variant (a) as-is, (b) outline removed.
- Border removal works: in all 8 sticker SVGs the shadow and the white outline are the first two drawing elements after `<defs>` (stroke-width 18, fill black 0.15 / white), so dropping them gives a clean no-border garment without a new call.
- Works: the dress (E4), E1 set, blouse + skirt and E5 look like clothes on the avatar in (b); transparent SVG layers stack without halos; bottoms under tops hides the waist seam.
- Breaks: (1) with the border (a), each layer carries a white rim, so top-over-bottom and cardigan-over-dress show white seams and halos: a no-border variant is a must. (2) Garment scale is not comparable between stickers because every sticker is fitted to its own 80-85% canvas: widths vary (sweatshirt 220 px vs blouse 162 px at the same height span; E5 skirt 276 px wide on a 100 px-wide hip), so garments need a per-category fit to anchors, which only works when the sticker's bounding box is a reliable proxy for the garment. (3) Proportions: the trousers and sweatshirt bounding boxes are far wider than the avatar, long sleeves hang beside the arms (arms need to be drawn behind and sleeves reach hand height only if the sticker matches), flared dresses ignore the body width, the sweatshirt hem fell above the trouser waist in (b) leaving a gap/overlap of dark waistband. (4) Sheer E3 is opaque black and covers the dress bodice completely, so layering outerwear over a dress hides it. (5) E1 set has top and shorts in one sticker, so top and bottom cannot be separated or recoloured. (6) Sticker waist/hip/hem positions are not at fixed canvas positions, so garments cannot be aligned by anchors beyond the bounding box.
- For F-709.1/F-709.2 and the prompt: ask for (a) a border-free "wearable" variant (or keep outline and shadow as the first two top-level elements as now, which makes stripping trivial), (b) one garment per sticker (split sets) with a category tag (top/bottom/dress/outer), (c) fixed canvas anchors in the prompt (e.g. top: shoulder line y=40, hem y=472 of the box; bottom: waist y=40; dress: neckline at y=40), garment width tied to a standard body width so scale is consistent across stickers, (d) sleeves/legs drawn straight down, no perspective, (e) real translucency (stop-opacity) honoured for sheer layers, and a z-order contract, (f) the avatar itself must be defined (skin tone variants, arms behind sleeves).
