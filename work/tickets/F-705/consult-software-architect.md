# Consult — software-architect (F-705), 2026-12-08

## F-705 consult (software architect, read-only)

Files I read: `work/tickets/F-705/ticket.md`, `docs/ai-stylist-notes.md`, `work/decisions.md` (D52–D56), `work/tickets/T-033/ticket.md`, `docs/feature-list.md` (lines 256–345), and the inputs folder in the session scratchpad (`f705/inputs/`; 1–4 and 6–10 are PNG, 5 is WebP). Model names and prices below are from memory up to mid-2026. Check them all on the live pages before you write the plan.

### Findings
1. **Test the model F-708.2 would actually ship.** The gate decides the provider for production. If you test an expensive model, a pass is misleading: D53 prices a sticker at 10 credits, which assumes about $0.04 or less per image (feature list line 290). The spike should run one model per provider at a quality setting that fits that budget. Running more models or tiers multiplies calls and needs Ming's OK.
2. **Gemini models to look at.** On the live pricing page, `gemini-3.1-flash-image` is the likely candidate. Before choosing, check `/deprecations`:
   - `gemini-2.5-flash-image` belongs to the 2.5 family, which is partly shut down (T-033). Don't make it the production candidate unless the page shows no shutdown date.
   - `gemini-3-pro-image` probably costs several times the D53 assumption.
   - `gemini-nano-banana-2.1` may just be an alias or brand name for one of the others. Check the models page so you don't run the same model twice.
   - Endpoint: `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, with the photo as `inline_data` plus a text part, `generationConfig.responseModalities:["IMAGE"]` and `imageConfig:{aspectRatio:"1:1"}` (plus `imageSize:"1K"` if the model accepts it). The image comes back base64 in `candidates[].content.parts[].inlineData`.
   - Gemini image models do not return an alpha channel, so Gemini needs the key-colour approach.
3. **OpenAI.** Use whatever current `gpt-image-*` model the live pricing page lists, at whichever quality tier fits about $0.04.
   - Endpoint: `POST https://api.openai.com/v1/images/edits`, multipart, with `image` = the prepared photo, `prompt`, `size=1024x1024`, `quality=<tier>`, `background=transparent` and `output_format=png` (or `webp`).
   - Consider `input_fidelity=high` if the model supports it. It costs more input tokens but helps keep prints and lace.
   - The response carries `usage` with image and text token counts. Send a placeholder bearer; the proxy injects the real key.
4. **Neither provider returns 512×512 natively.** The smallest square is 1024 (OpenAI) or "1K" (Gemini). The 512 output default can only be met by downscaling afterwards. D48 rules out an image library on the server, so F-708.2 has three choices: store 1024 as returned, downscale in the browser, or take a new dependency (Ming decides). The spike should measure bytes per sticker so F-708.4 can set its size cap.
5. **Inputs are 188–500 px, below the 768 cap.** The real F-708.2 rule is "long edge = min(768, source), never upscale". Low-resolution sources are a likely reason for failures, so record each item's input size next to its score.
6. **Some items are bad cases for a background key colour.** A white key fails item 9 (white fleece coat) and item 4 (cream sweater). A green key risks spill on item 1 (teal áo dài) and item 8 (olive blazer). Magenta is close to item 6 (pink top) and the red items. Removing every pixel of the key colour globally is not safe for this set.
7. **Gemini's free tier may use inputs for training.** D54 requires a paid tier whose terms exclude training. Confirm the Gemini test key's project has billing on before sending anything. OpenAI API data is not used for training by default.

### Recommendations
- **Calls and cost (AC1, D54).** 20 calls in total: 10 items × 1 model per provider, sent one at a time.
  - Pick the model, quality, size and prompt before the first call, and record them in result.md.
  - The script skips any item whose output file already exists, so a crash never resends a paid call.
  - Write every request and response to an append-only `ledger.jsonl` in the scratchpad: item, provider, model, settings, status, latency, usage, bytes. Never write headers.
  - Save the raw response to disk before parsing it. Use a long timeout (about 180 s) so a call isn't billed and then lost.
  - No automatic retry. If the provider refuses or returns a bad image, that item scores "not recognizable" for that provider. One manual resend is acceptable only for a 4xx request-validation error that never reached generation (no charge), after fixing the script. Log it as such.
  - Worst case is roughly 20 × $0.04–0.20, under $5.
- **Preparing inputs (Ming's choice, D54).** Do this in scratchpad Python/Pillow; spike-only tools are fine.
  - Blur faces using a hand-set box per image. Also blur shop watermarks.
  - Never upscale. Convert 5.webp, and send everything as JPEG at about q85 to match the production photo pipeline.
  - Look at every prepared image before sending; no visible face goes out.
  - Use the same prompt for both providers and record it verbatim as style version "spike-v0": the main garment only, front view, upright as if worn by an invisible body, no person, face, hands, text, logo or watermark, keep the exact colours, print motifs, lace, embroidery and buttons/toggles, whole garment centred, a thick white die-cut sticker border. Background: "transparent" for OpenAI; "solid flat #00FF00, nothing else" for Gemini.
- **Transparency (AC5).** Compare three options:
  - **(a) Native alpha:** OpenAI `background=transparent`.
  - **(b) Key colour removed in the browser:** don't do a global colour key. Flood-fill from the image edges with a tolerance and erode by 1–2 px. The white sticker border stops the fill, so interior regions in a similar colour survive (teal, olive). Implement this in canvas JS inside the scoring HTML page. Store PNG (or WebP), not JPEG, because JPEG artefacts break keying.
  - **(c) New dependency** (e.g. `sharp` or a background-removal model): fallback only, needs Ming's decision.
  - Record per sticker whether transparency is clean (yes/no). This column does not count toward the gate.
  - Consequence for F-708.4: sticker serving must accept PNG/WebP magic bytes (still no SVG), unlike the JPEG-only photo path.
- **Blind scoring sheet (AC2, OQ-8).**
  - Build a self-contained HTML page in the scratchpad (`f705/blind/index.html`) with stickers embedded as base64, shown after transparency processing on a checkerboard and on a dark background.
  - Shuffle all 20 across providers under random codes S01–S20. Show only the item's text name, never the source photo or the provider.
  - Ming answers "Is this recognizably my item?" yes/no, plus an optional note. The page exports a JSON/CSV string to paste back.
  - Keep the code→provider key in a separate `f705/blind/key.json` that the page never loads.
  - In the ticket folder, commit only `blind-sheet.md` with codes, item names and empty yes/no columns: no images, no provider.
- **Composite (OQ-9, non-gating).** After unblinding, draw a simple preset silhouette as inline SVG and layer each provider's stickers main → outer. Record one paragraph on fit and alignment problems. Not a gate.
- **What result.md must record for F-708.2 (AC3–AC5).** Pricing page URLs/dates and exact rows; per-call tokens, cost, latency; average and pessimistic cost per sticker per provider; model ids, endpoints and full request settings; verbatim prompt and style version; input rule and each item's input size (blur is spike-only); output size, bytes per sticker (PNG vs WebP), recommended downscale/storage size; transparency approach and failure cases; score table and totals with the unblinded key; refusals and errors; gate result (≥ 8/10 for the recommended provider → F-708/F-709, else F-710); recommended provider and why; composite note; confirmation that no key or spike code was committed (AC6).

### Risks
- Ming may not be able to open a scratchpad HTML file; publishing the page as a private artifact uploads drawings of personal items to an outside host and needs Ming's explicit OK.
- Low-resolution sources (188 px) may fail the gate on both providers because of the input, not the model; record this.
- Gemini key not added yet; don't start with only OpenAI (providers would be compared on different days).
- Content refusals (e.g. item 2, red lace robe) count as a fail with no retry.
- Sticker scoring includes transparency damage (intended; say so in result.md).
- The pricing page may not render server-side; if a price can't be read, record "unverified".
- The spike calls the image APIs directly; keys stay proxy-injected; never write a key or header to any file or log.

### Open questions (for Ming)
1. How to view the blind sheet: a private artifact link (uploads the stickers off the machine), or another channel?
2. One model per provider at the budget quality tier (20 calls), or also a premium Gemini model as a reference (+10 calls)?
3. Is the Gemini test key's project on a paid tier with billing enabled (D54)?
4. May a validation-only rejection (no charge) be resent once manually?
5. Accept 1024 px stored as returned (WebP), or require 512 (browser resize or a new dependency)?
