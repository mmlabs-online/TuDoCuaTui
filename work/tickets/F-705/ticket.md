# F-705: Sticker spike on 10 hard items

| Field | Value |
|---|---|
| State | DONE |
| Priority | P1 |
| Size | M |
| Milestone | M4 |
| Epic | E7 — AI |
| Areas | architecture, security |
| Gate | none |
| Depends on | — |
| Needs Ming | M-41, M-55 |
| Attempts | 1 |
| Created | 2026-11-22 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/132 |

## Goal
Find out, before any production work, whether Gemini or OpenAI can draw a recognizable sticker of a real wardrobe item, so Ming can lock the image provider (pass) or switch to the real-photo collage (fail).

## Scope reference
`docs/feature-list.md` E7 → "AI stylist (F-705 to F-710)" overview and F-705; open questions OQ-8 and OQ-9 (answered by Ming 2026-11-22). Decision D54 (sticker data handling). Dependency line: "F-705 pass → F-708/F-709; F-705 fail → F-710". Architecture consult: `docs/ai-stylist-notes.md` (refs as of commit `41ee069`) (advice, not decisions).

## Scope
- A throwaway spike script (outside `server/` and outside the production bundle, e.g. under `spikes/` or the session scratchpad) that sends each of the 10 items Ming picks to Gemini image generation and to Claude, which writes an SVG sticker from the photo (D58; OpenAI dropped).
- Input downscaled before sending (default: long edge 768 px); output requested/downscaled to 512×512.
- One sticker per item per provider; no automatic retry (D54).
- Blind scoring sheet: stickers shown without the source photo; Ming scores each one recognizable yes/no (OQ-8).
- A non-gating composite of the stickers on one preset avatar, recorded as a note (OQ-9).
- Result write-up in the ticket folder (`result.md`): score per provider, cost per image from the live pricing pages, chosen transparency approach, downscale limits used, recommended provider, pass/fail.

## Out of scope
- Any code in `server/`, `src/`, `db/migrations/` or the production image.
- Avatar preset art (F-709.1), sticker storage (F-708.1), shared key and credits (F-706).
- Locking the provider in `work/decisions.md` (Ming records the spike result as a new decision).

## Acceptance criteria
- [ ] The same 10 hard items (including patterned, áo dài and dark items) are run with both Gemini (image) and Claude (SVG) (D58).
- [ ] Each output is scored without the source photo in view (Ming, blind, OQ-8).
- [ ] The result records the score per provider, the cost per image taken from the live pricing page, and the recommended provider.
- [ ] Gate recorded: pass if at least 8/10 are recognizable without the source photo; pass unlocks F-708 and F-709, fail cancels them and activates F-710.
- [ ] The result records the transparency approach and the input/output size limits that F-708.2 will use.
- [ ] No spike code or test key lands in `server/`, `src/` or any committed file.

## Technical notes
- Spike code stays outside `server/` and production (feature list F-705). Gate `none` because no High path is touched; if the plan needs a High path, stop and re-gate.
- M-41 inputs (Ming): pick the 10 hard items (patterned, áo dài, dark) and provide a Gemini **test** key (network secret) and a Claude API key (environment variable, D58) through the environment's secure credential form, never in chat, tickets or files; Ming scores the stickers blind.
- Transparency (ai-stylist-notes.md:84): the photo pipeline is JPEG-only and D48 avoids a server image dependency. The spike compares (a) native alpha from the provider, (b) a flat key colour removed in the browser, (c) a new image dependency. Option (c) needs Ming's decision.
- Downscale defaults from Ming's 2026-11-22 answers: input long edge 768 px, output 512×512. The spike may recommend other limits; F-708.2 enforces whatever the result records.
- Prices in the feature list are search snapshots; take the cost per image from the live pricing pages (ai-stylist-notes.md:42-44).
- Existing Gemini adapter caps responses at 64 KB and expects JSON text (ai-stylist-notes.md:85, `server/ai/gemini.js:10,116,134`), so the spike calls the image APIs directly.
- Photos of real items go to the providers: use only the 10 items Ming picks, on accounts whose terms exclude training where possible (D54).

## Test plan
- Unit: none required (throwaway spike).
- Manual: Ming scores the blind sheet; the agent records results in `result.md`.

## Notes / answers from Ming
- 2026-12-11 — Ming: use Gemini and Claude, not OpenAI; Claude draws SVG stickers (D58).
- 2026-12-08 — Ming: run the spike now with both Gemini and OpenAI (test keys ready, entered through the secure credential form at spike start); the 10 item photos will be attached in chat and kept only in the session scratchpad (never committed). M-41 stays open until the photos arrive.
- 2026-12-08 — Ming attached the 10 photos in chat (stored only in the session scratchpad `f705/inputs/`, never committed). Items (main item only, Ming's choice): 1 teal áo dài with Christmas print; 2 red lace robe; 3 red Fair Isle sweater; 4 cream sweater with a Christmas tree; 5 red Christmas pinafore dress with a bow; 6 pink flared-sleeve embroidered top; 7 black sleeveless midi dress; 8 olive blazer; 9 white fleece toggle coat; 10 black-and-white checkerboard cardigan. Photos show models and shop watermarks: blur faces in the copy sent to providers and prompt for the garment only (no person, no text or logo) — Ming's choice. Source sizes are 188–500 px on the long edge (below the 768 px input default; never upscale). OpenAI test key saved as a network secret for api.openai.com; the Gemini key needs the `x-goog-api-key` header, so Ming adds it in the environment settings (Network secrets).

- 2026-12-11 — Ming: keep the 10 items recorded on 2026-12-08 (a different set of 10 photos attached this day was discarded, not used); wait for `ANTHROPIC_API_KEY` before running (no subagent-drawn SVG fallback).

- 2026-12-11 (later, new session) — Ming: use the NEW set of 10 photos attached in this session (replaces the 2026-12-08 set; answered in chat). Stored only in the session scratchpad `/tmp/claude-0/s/453437385070/scratchpad/f705/inputs/1.webp`…`10.webp` (never committed). Sources are 132–292 px on the long edge (never upscale). Items (main item chosen by the orchestrator from the photo; Ming may correct): 1 dark teal flared A-line midi skirt; 2 green-and-white tropical-print long-sleeve blouse; 3 white T-shirt with black shoulder stripes + black shorts with white side stripes (sport set); 4 black high-waist tapered trousers (dark item); 5 red off-shoulder tulle mermaid gown with gold embroidered bodice and large fabric rose; 6 cream áo dài-style gown with long cape and gold embroidery; 7 lilac sequined mermaid gown with tulle train; 8 red crew-neck sweatshirt with white collar (girl on the right; ignore the green sweatshirt); 9 red velvet Santa dress with white fur trim and black belt; 10 white cartoon-print T-shirt + black joggers with white side stripes (set). Photos show models, brand logos and shop text/watermarks (items 3, 4, 5, 7, 8): blur faces and text in the copy sent to providers; prompt for the garment only (no person, no text or logo). Keys: Gemini injected as a network secret (free list call 200); Claude key in env var `F705_ANTHROPIC_KEY` (not `ANTHROPIC_API_KEY`; `/v1/models` 200).

- 2026-12-11 (later) — Ming: keep the Gemini key on the free tier (no billing). Probe (text-only prompts, no item photos sent): all 6 Gemini image models return 429 free-tier limit 0; only `gemini-3.5-flash` (text) answers. Ming's choice: **Claude SVG only** — drop Gemini from the spike, send no photo to the free tier. The spike scores one provider (10 stickers); the gate applies to Claude SVG. M-56 cancelled.

- 2026-12-11 (after phase 1) — Ming viewed the 10 Claude SVG stickers (prompt spike-v0): "chưa đẹp" — wrong shape/details and border/layout. Ming's choice: redraw all 10 once more with a better prompt (spike-v1, same model `claude-opus-5-5`, ~$0.3); the blind sheet is rebuilt from the v1 stickers and Ming scores v1. v0 is kept in the scratchpad and recorded in result.md as a note, not scored.

- 2026-12-11 (after v1) — Ming: also try drawing 5 extra items from an app screenshot (stored only in the scratchpad `f705/inputs-extra/`): E1 navy two-piece cami top + shorts set; E2 brown halter V-neck flared mini dress; E3 sheer black chiffon cardigan; E4 red satin halter flared mini dress; E5 light blue off-shoulder midi party dress. Same prompt spike-v1 and model; extra demo only, not part of the scored 10 and not in the gate.

- 2026-12-11 (try-on test) — Ming wants full-body 3D character renders wearing the item (reference: an animated-film style character sheet) instead of flat stickers. Gemini free tier has no image quota, so Ming supplied an OpenAI key (saved as a network secret for api.openai.com; free list call 200, 8 `gpt-image-*` models). Ming approved ONE test call: `gpt-image-2.6-flare` /v1/images/edits, extra item E4 (red satin halter dress, face-blurred crop), 1024×1536, quality medium → HTTP 200 in 6.6 s, usage 208 image + 121 text in / 1132 image out ≈ $0.036 at the 2026-12-08 rates ($8 / $5 in, $30 out per MTok; unverified today). Result (scratchpad `f705/tryon/E4.png`): dress faithful (halter bow, satin, flared mini), character polished but closer to semi-realistic illustration than stylised 3D; background grey, not the requested light blue. Using OpenAI again reverses D58: Ming's decision. Cumulative spike spend ≈ $1.61.

- 2026-12-11 (try-on, 3 outfits) — Ming: try 3 outfits with a stronger 3D prompt. 3 paid calls, `gpt-image-2.6-flare` /v1/images/edits, 1024×1536, quality medium, all HTTP 200 (6.9–8.5 s): A = E4 red satin dress (garment photo only); B = character ref A + item 2 blouse + item 1 skirt; C = character ref A + item 8 sweatshirt + item 4 trousers. Usage A 208+200 in / 1132 out, B 1770+253 / 1132, C 1798+255 / 1132 → ≈ $0.136 total ($0.039–0.049 each; 2026-12-08 rates, unverified today). Result (scratchpad `f705/tryon/tryon-3.png`): stylised 3D look achieved; same face, hair and body across the 3 renders when the first render is passed as the character reference; garments faithful (halter bow and satin; leaf print, collar, teal A-line midi; white collar under red sweatshirt, ribbed cuffs, tapered black trousers). Misses: footwear ignored in A and B (heels instead of the requested white sneakers); leaf print is simplified. Cumulative spike spend ≈ $1.75.

- 2026-12-11 — Ming: **choose the 3D character try-on direction with OpenAI** (full-body stylised 3D character wearing the items, generated per outfit, shared character reference) over Claude SVG stickers + layered compositor. Reverses D58's provider choice and changes F-708/F-709 (sticker storage, avatar presets, compositor): needs a new decision in `work/decisions.md` (Ming) and a re-plan of those tickets.

- 2026-12-11 — Ming: close F-705 now without blind scoring ("Chốt luôn, không chấm"). The 8/10 gate is not applied; Ming decides directly from the 3 try-on renders. Result: recommended direction = OpenAI 3D character try-on. Phase 2 completes result.md accordingly; the v1 sticker blind sheet stays unscored.

## Handoff

### 2026-12-11 — claude — BLOCKED
- Agent calls: 0.
- Done: checked inputs. Gemini key is injected (free list call 200). `ANTHROPIC_API_KEY` is not set in the session. Plan, consult and impl-log from 2026-12-08 are on branch `claude/hopeful-hypatia-4rj79w` (plan still names OpenAI; re-plan for D58 on resume).
- In progress / next: Ming adds `ANTHROPIC_API_KEY` (M-55), starts a new session on the TuDoCuaTui environment, re-attaches the 10 original item photos, then `/run F-705` (re-plan for Gemini + Claude SVG, then implement).
- Gotchas: photos attached today were deleted from the scratchpad, never sent to a provider. No paid calls made.

### 2026-12-11 — claude — BLOCKED
- Agent calls: 2 (planner×1 default model ~56k tokens; implementer×1 default model ~76k tokens). Consult reused from 2026-12-08.
- Done: re-planned for D58 (Gemini image + Claude SVG) on the new 10-photo set; inputs prepared (faces/text blurred, item 8 cropped); SVG validator and rasterizer self-tests passed; free list calls 200 for both providers; Claude model chosen `claude-opus-5-5` (live price $4/$20 per MTok). Gemini item 1 (first paid call, run alone) returned 429 free-tier quota limit 0 → hard stop. No Claude call made. Spend this run $0.00 (cumulative ~$0.05 from 2026-12-08).
- In progress / next: Ming enables billing on the Gemini key's project or supplies a paid-project key (M-56); then `/run F-705` resumes phase 1 in the SAME session if possible (prepared inputs and spike code live only in this session's scratchpad `f705/`); delete `raw/gemini/1.json` first, then Gemini 1 alone, Gemini 2–10, Claude 1–10, blind sheet.
- Gotchas: `ai.google.dev` is blocked by the proxy (403), so today's Gemini price is unverified (last verified $0.0336 per 1K image on 2026-12-08). feature-list F-705 and the ticket Goal still say OpenAI (D58 supersedes). Board row not updated on `main` (session may push only to its own branch).

### 2026-12-11 — claude — BLOCKED (waiting for Ming: blind scores)
- Agent calls: 4 total today (planner×2 default model ~56k + ~70k tokens; implementer×2 default model ~76k + ~95k tokens).
- Done: Ming kept Gemini on the free tier (no image quota on any model; text-only probe, no photos sent) and chose Claude SVG only. Plan amended. Phase 1 done: 10 Claude calls (`claude-opus-5-5`), all 200 / valid SVG, $0.304 total ($0.019–0.042 per sticker; cumulative spike ~$0.35). Blind page (10 stickers S01–S10) delivered to Ming via SendUserFile; blind-sheet.md and result.md skeleton committed.
- In progress / next: Ming answers yes/no per sticker on the blind page and pastes the Export text back in chat; then phase 2 (unblind with key.json, composite, finish result.md) → review → PR. Must stay in this session: the stickers, key.json and spike files live only in this session's scratchpad.
- Gotchas: prompt asked for a thick white die-cut border; sticker 1 has none (others show it). feature-list F-705, D58 and the ticket Goal/AC1 still name two providers: Ming records the Claude-only amendment as a decision. Board row on `main` not updated (session pushes only to its own branch).

### 2026-12-11 — claude — BLOCKED (waiting for Ming: blind scores on v1)
- Agent calls: 1 (implementer×1 default model ~64k tokens).
- Done: v0 stickers kept in the scratchpad; 10 stickers redrawn with prompt spike-v1 (`claude-opus-5-5`), all 200 / valid; $0.79 this run ($0.060–0.118 per sticker), cumulative spike ≈ $1.14. Blind page rebuilt from v1 (new shuffle) and delivered with a v0/v1 comparison sheet.
- In progress / next: Ming scores v1 on the blind page and pastes the Export text; then phase 2 → review → PR, in this session (scratchpad holds the only copies).
- Gotchas: implementer flags items 1 (reads mermaid, photo is A-line), 6 (paler, cape less distinct) and 9 (drawn sleeveless, photo has short sleeves) as at risk.

### 2026-12-11 — claude — DONE
- Agent calls (whole run today): 8 — planner×2 (~56k, ~70k), implementer×4 incl. resumed continuations (~76k, ~95k, ~64k→108k across v1/extra/composite/phase 2), reviewer×1 (~74k), security-ai-generated-code-auditor×1 (~61k); default models. Orchestrator made the 4 OpenAI try-on calls directly at Ming's request.
- Done: spike closed per Ming — direction OpenAI 3D character try-on; gate not applied; result.md final; review PASS; security PASS (no 🔴). PR https://github.com/mmlabs-online/TuDoCuaTui/pull/132.
- In progress / next: Ming merges; M-57 (new decision replacing D58, terms + spend cap, face handling, cache key, credit price, notice), M-58 (rotate spike keys); then re-plan F-708/F-709.
- Gotchas: board row on `main` not updated (session pushes only to its branch). Scratchpad artifacts (renders, stickers, photos) live only in this session.
