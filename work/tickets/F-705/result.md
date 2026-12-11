# F-705 result (skeleton, phase 1) - Claude SVG only

Status: PHASE 1 DONE, waiting for Ming's blind scores. Sections marked "pending" are completed in phase 2.

## Scope note
Ming (2026-12-11, later) chose Claude SVG only: Gemini image models answer 429 "free tier, limit 0", so Gemini was not run and no photo was sent to it (the only Gemini request that carried an item photo was item 1, rejected with 429 before generation). OpenAI was dropped (D58). The feature list and D58 still say Gemini/OpenAI; Ming records the amendment.

## Settings
- Model `claude-opus-5-5`, endpoint `POST https://api.anthropic.com/v1/messages`, `max_tokens` 16000, no extended-thinking parameter (adaptive default), default temperature, one call per item, no retry, skip-if-exists guard (the API offers no idempotency key for this call).
- Input: `prepared/{n}.jpg`, JPEG q85, long edge = min(768, source), never upscaled; faces, text and logos blurred; item 8 cropped to the girl on the right.
- System prompt: `You are an illustrator who draws clothing stickers as clean, detailed vector SVG artwork.`
- User prompt `spike-v1-svg` = shared text + per-item hint + output rule. Shared text: `Draw a die-cut sticker of the clothing item shown in the photo. Show only the garment (item), front view, upright and laid out as if worn by an invisible body: no person, no face, no hands, no mannequin, no hanger, no text, no logo, no watermark. Keep the exact colours, print motifs, lace, embroidery, sequins, buttons and trims, and the silhouette of the garment. The whole garment is centred and fully inside the picture with some margin, with a thick white die-cut sticker border around it.`
- Output rule: `Output exactly one self-contained SVG and nothing else (no explanation, no code fence): <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">. Transparent background (no full-canvas background shape). Use only vector shapes, paths, gradients and filters defined inline; no <image>, no <text>, no <script>, no <foreignObject>, no external references, no event attributes, no CSS @import.`
- Per-item hints:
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

## Pricing
- Source: https://docs.claude.com/en/docs/about-claude/pricing and .../models/overview, fetched 2026-12-11. Row: Claude Opus 5.5 $4 / MTok input, $20 / MTok output (Fable 5.2 $8 / $40 was the most capable; its estimated cost of about $0.26 per sticker exceeded the $0.25 threshold, so the next model down was used). Haiku 5.5 (reference, no call): from $0.10 in / $0.50 out per MTok.
- Image input tokens: small images (about 130-290 px) added only a few hundred tokens (input 431 tokens for item 1 including the prompt).
- Anthropic training terms: pending (read from the live page in phase 2).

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

## Calls (10 paid calls)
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

## Cost
- Total this run $0.3039; average $0.0304 per sticker; maximum $0.0421. Pessimistic at max_tokens 16000: about $0.32. Earlier OpenAI call (2026-12-08) about $0.05. Cumulative about $0.35.
- Comparison with the D53 ~$0.04 assumption: pending (phase 2).

## Scores
Pending Ming (blind sheet `blind-sheet.md`, page delivered separately). Unblinding key table: pending (code to item mapping lives in `blind/key.json` in the scratchpad until phase 2).

## Gate
Pending: X/10 recognizable for Claude SVG; PASS (>= 8/10) unlocks F-708/F-709, FAIL cancels them and activates F-710.

## Transparency
Claude SVG is natively transparent. All 10 rasters have alpha 0 at the four corners (see Calls). Soft flags: none on any item. Pending: clean yes/no per sticker after inspection.

## Sizes
SVG bytes (raw and gzip) and 512 PNG bytes are in Calls. F-708.4 consequence: planned serving accepts PNG/WebP magic bytes and no SVG, so a Claude-SVG choice needs raster conversion (browser before upload, or a new server dependency, Ming's decision under D48) or a sanitised-SVG serving rule (new decision). Recommended stored form: pending.

## Gemini
Not run (free tier, 429 limit 0 on image models, Ming's choice; M-56 cancelled). Gemini image quality and price remain untested. `ai.google.dev` was also blocked by the agent proxy, so no Gemini price was read.

## Recommendation, composite note, D54 notes, AC6 check
Pending (phase 2).
