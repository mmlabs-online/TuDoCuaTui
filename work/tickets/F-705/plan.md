Status: READY

# Plan — F-705: Sticker spike on 10 hard items (re-plan 2026-12-11, Gemini + Claude SVG per D58)

## Scope summary
- `docs/feature-list.md:295-297` (F-705): "Run on the same 10 hard items (including patterned, ao dai and dark items) with Gemini and OpenAI. Spike code stays out of `server/` and production." / "**AC:** each output is scored without the source photo in view; the result records score per provider, cost per image from the live pricing page, and the recommended provider." / "**Gate:** pass if at least 8/10 are recognizable without the source photo. Pass unlocks F-708 and F-709. Fail cancels them and activates F-710."
- **Scope change recorded:** `work/decisions.md` D58 (2026-12-11) amends the feature-list line 295: "The sticker spike runs the same 10 items through (a) Gemini image generation and (b) Claude: Claude looks at the photo and writes an SVG sticker (vector, no image model). OpenAI is dropped. ... the gate (≥ 8/10 recognizable, blind) applies to each. Keys: Gemini as a network secret (`x-goog-api-key`) ...; Claude API key as an environment variable". The feature list still says "OpenAI" and the ticket Goal line still says "Gemini or OpenAI"; D58 wins (CLAUDE.md scope rule). Ming or the orchestrator updates the feature list wording; this ticket does not edit it (R7).
- `docs/feature-list.md:385-386`: OQ-8 "Default: Ming, blind, viewing stickers only. **Answered:** default." OQ-9 "record a composite on one preset in the spike as a non-gating note. **Answered:** default."
- `docs/feature-list.md:290`: "at the highest sticker price of about $0.04 ... Prices come from search snapshots and must be rechecked against live pricing pages".
- `work/decisions.md` D54: "The shared provider account uses a paid tier whose terms exclude training on inputs ... No automatic image retry; idempotency keys on every paid call." D53: "draw or redraw a sticker 10" credits (source of the ~$0.04 budget).
- Ticket, Notes from Ming, "2026-12-11 (later, new session)": the NEW 10 photos in `/tmp/claude-0/s/453437385070/scratchpad/f705/inputs/1.webp`…`10.webp` replace the 2026-12-08 set; "Sources are 132–292 px on the long edge (never upscale)"; items 1–10 as listed there; "blur faces and text in the copy sent to providers; prompt for the garment only (no person, no text or logo)"; "Gemini injected as a network secret ...; Claude key in env var `F705_ANTHROPIC_KEY`".
- Ming's 2026-12-08 answers that still apply (from the previous plan): (1) blind sheet delivered as a file in chat (SendUserFile), not published anywhere; (2) one budget model per image provider, no premium reference model; (3) Gemini paid tier (D54); (4) one manual resend only for a request-validation rejection that never reached generation (no charge), logged; content refusals count as a fail. Q5 (stored size) is left to F-708.2; the spike measures bytes.
- `impl-log.md` attempt 1 (2026-12-08): Gemini returned HTTP 429 "generate_content_free_tier_requests, limit: 0" (free tier, no image generation); about $0.05 was spent on one OpenAI call. That spend counts toward the $5 stop.

The work runs in **two phases**. Phase 1 (this implementer attempt) ends when the blind sheet is ready for the orchestrator to deliver. Phase 2 (a second implementer attempt, not a rework) starts only after Ming pastes back his blind scores, and it completes `result.md`.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | The same 10 hard items run with both Gemini (image) and Claude (SVG) (D58) | `result.md` › "Calls" has 20 rows (items 1–10 × {gemini, claude}). Each row gives the model id, HTTP status, latency, token usage (from `ledger.jsonl`), stop/finish reason, and for Claude the SVG byte size and validation result. A refusal, error, truncated SVG (`stop_reason: max_tokens`) or SVG that fails validation is a row scored "not recognizable", never a missing row. Any manual resend is marked "validation-only, no charge" with its reason. Both providers got the same `prepared/{n}.jpg` (SHA-256 of each prepared file is listed once in "Inputs"). |
| 2 | Each output is scored blind (Ming, OQ-8) | `blind-sheet.md` lists codes S01–S20 with the item text name only (no images, no provider or model names). After phase 2 it holds Ming's yes/no answers. `result.md` › "Scores" maps codes to provider/item only after unblinding and contains the unblinding key table. |
| 3 | Score per provider, cost per image from the live pricing page, recommended provider | `result.md` › "Pricing" quotes the page URLs, fetch date and exact price rows for the chosen Gemini model and Claude model (including the image-token rule used for Claude input). "Cost" gives per-call cost = `usage` × live rates, and the average and pessimistic cost per sticker per provider, compared with the D53 ~$0.04 assumption. "Recommendation" names one provider/technique and says why (score first, then cost, then transparency/size). A price that could not be read is marked "unverified", never guessed. |
| 4 | Gate recorded (≥ 8/10 → F-708/F-709; else F-710) | `result.md` › "Gate" states X/10 for Gemini and Y/10 for Claude SVG, PASS or FAIL for the recommended one, and which tickets are unlocked or cancelled. Nothing is written into `work/decisions.md`. |
| 5 | Transparency approach and input/output size limits for F-708.2 | `result.md` › "Transparency": Gemini = flat key colour removed by edge flood-fill in the browser (option b), Claude = native (SVG has no background), option (c) new dependency needs Ming's decision; clean yes/no per sticker and the failure cases. "Sizes": input rule `long edge = min(768, source)`, never upscale, each item's prepared size; Gemini native output size and bytes for 1024 PNG / 1024 WebP / 512 WebP; Claude SVG bytes (raw and gzip) and 512 PNG raster bytes; the serving consequence for F-708.4 (raster PNG/WebP vs SVG, see Approach step 13). |
| 6 | No spike code or test key lands in any committed file | `git diff --name-only main...HEAD` lists only files under `work/tickets/F-705/` (plus board/ticket edits the orchestrator makes): nothing under `server/`, `src/`, `spikes/`, `db/`, no `package.json`/lockfile change, no binary files. `git diff main...HEAD \| grep -nE 'sk-ant-[A-Za-z0-9_-]{10,}\|AIza[0-9A-Za-z_-]{20,}\|x-goog-api-key:\|x-api-key:'` returns nothing. Checks (`pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`) are green (expected unchanged). |

## Ming verification after merge
- Ming scores the 20 stickers blind in the delivered HTML file (between phase 1 and phase 2, not after merge).
- Ming records the provider/technique decision (pass → lock it; fail → F-710) as a new decision in `work/decisions.md`, and updates the feature-list F-705 wording for D58.
- Ming closes M-41 / M-55 in `work/ming-todo.md` and may revoke or rotate the Gemini test key and `F705_ANTHROPIC_KEY`.

## Files to create / modify
Committed (repo):
| File | Change | Required because | High path? |
|---|---|---|---|
| `work/tickets/F-705/blind-sheet.md` | Create in phase 1: codes S01–S20, item text name, empty `Recognizable (yes/no)` and `Note` columns. Phase 2 fills in Ming's answers. No images, providers or model names. | AC2 | No |
| `work/tickets/F-705/result.md` | Create in phase 1 as a skeleton (settings, prompts, pricing, inputs, calls, costs, sizes, transparency; scores "pending Ming"). Phase 2 completes it. | AC1, AC3–AC6 | No |
| `work/tickets/F-705/impl-log.md` | Append "Attempt 2 (phase 1)" (and later phase 2) below attempt 1. No keys, headers, images or raw responses. | Workflow | No |

Scratchpad only (never committed; base `/tmp/claude-0/s/453437385070/scratchpad/f705/`). Old paths under `/tmp/claude-0/s/840362722718/` no longer exist; recreate everything here.
| Path | Content |
|---|---|
| `inputs/1.webp`…`10.webp` | Ming's photos (already present). Read-only. |
| `venv/` | Only if Pillow/cairosvg are missing (`python3 -m venv`). Never install anything into the repo (`pnpm add` forbidden). |
| `pricing/` | Raw snapshots of the live pricing/models/docs pages, `gemini-models.json`, `anthropic-models.json` (list responses, no headers), `pricing-notes.md` (chosen rows, URLs, fetch date, model choice reasoning). |
| `prep/prepare.py`, `prep/boxes.json` | Pillow: blur face/text/logo boxes, optional crop (item 8), RGB JPEG q85, no upscale. |
| `prepared/{n}.jpg` | The exact copies sent to both providers. |
| `spike/prompts.py` (or `.json`) | Verbatim prompts `spike-v1-gemini` and `spike-v1-svg` plus per-item garment hints. |
| `spike/run.py` | One paid call per invocation: `--provider gemini\|claude --item N [--dry-run]`. Guard, raw-before-parse, ledger. |
| `spike/svgcheck.py` | Extract + validate the SVG; self-test fixtures in `spike/svg-fixtures/`. |
| `spike/rasterize.(py\|mjs)` | Validated SVG → 512×512 transparent PNG (Playwright Chromium, network blocked; or cairosvg). |
| `raw/{provider}/{n}.json` | Raw response bodies. |
| `stickers/gemini/{n}.png` (+ `sizes/`), `stickers/claude/{n}.svg`, `stickers/claude/{n}.png` | Outputs and size variants. |
| `ledger.jsonl` | Append-only per call: item, provider, model, settings, HTTP status, latency, usage, stop/finish reason, output bytes, validation result, computed cost. Never headers or keys. |
| `blind/index.html`, `blind/key.json` | Self-contained scoring page; the code→provider key is in a separate file the page never loads. |
| `composite/composite.html` | Phase 2 composite. |

No file under `server/`, `src/`, `db/`, `spikes/`, `public/`, `.github/`, `package.json`, lockfiles or config is touched. No High path (loop.config.md High paths: `db/migrations/**`, `server/**`, deploy files), so Gate stays `none`.

## Data model / migration
None.

## API contract
None (no app endpoint). External calls used by the spike only:
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `https://generativelanguage.googleapis.com/v1beta/models` | none (key injected by proxy) | model list | 200 | Free; key check + model id check |
| GET | `https://api.anthropic.com/v1/models` | headers `x-api-key` (from env, via stdin), `anthropic-version: 2023-06-01` | model list | 200 | Free; key check + model id check |
| POST | `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` | `contents[].parts`: `inline_data` (image/jpeg base64) + text; `generationConfig.responseModalities:["IMAGE"]`, `imageConfig:{aspectRatio:"1:1"}` (+ `imageSize:"1K"` if documented) | `candidates[].content.parts[].inlineData`, `usageMetadata` | 200; 429/403 quota → hard stop | Paid ×10 |
| POST | `https://api.anthropic.com/v1/messages` | `model`, `max_tokens`, `system`, `messages[0].content` = `[{type:"image", source:{type:"base64", media_type:"image/jpeg", data}}, {type:"text", text}]`; no extended thinking | `content[].text` (contains the SVG), `usage.input_tokens/output_tokens`, `stop_reason` | 200 | Paid ×10 |

Key handling: the Gemini key is injected by the proxy as a network secret; the script sends no Gemini key. The Claude key is read from `os.environ["F705_ANTHROPIC_KEY"]` inside `run.py` and passed to curl through **stdin** (`curl -H @- ...` with the line `x-api-key: <key>`), so it never appears in process arguments, files, the ledger or output. Never `curl -v`, `-D`, `--trace`, header dumps, `env`/`printenv`, or echoing the variable. `--dry-run` prints header names with values `[redacted]` and the body without image bytes. Exceptions are caught and printed without the request headers.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| None in the repo (throwaway spike; ticket Test plan: "Unit: none required") | Manual: Ming's blind scoring. |
| Scratchpad self-check `spike/svgcheck.py --self-test` (run before any paid call) | Fixtures that must be rejected: `<script>`, `<foreignObject>`, `<image>`, `href="https://..."`, `xlink:href="http://..."`, `onload=` attribute, `url(http...)` in style/attribute, `@import`, `<!DOCTYPE`/`<!ENTITY`, unparseable XML, no `<svg>` in text. Fixtures that must pass: a minimal valid sticker with `viewBox="0 0 512 512"`, internal `url(#grad)` and `href="#id"`. A fixture with `<text>` is flagged (soft) but not rejected. |
| Scratchpad self-checks (before paid calls) | `run.py --dry-run` for item 1 on both providers; `python3 -c` check that every `prepared/*.jpg` is JPEG, ≤ its source size in both dimensions; rasterizer renders the valid fixture to a 512×512 PNG whose corner pixels have alpha 0. |

## Approach

### Phase 1: through the blind sheet

1. **Setup.** Create the scratchpad folders above under `/tmp/claude-0/s/453437385070/scratchpad/f705/`. Check `python3`, Pillow with WebP support (`python3 -c "from PIL import features; print(features.check('webp'))"`), and a rasterizer: Playwright Chromium (check Python `import playwright` or Node `playwright` from a scratchpad dir, never via the repo's package.json), else `cairosvg` in the scratchpad venv. If pip/curl hits TLS or proxy errors, read `/root/.ccr/README.md`; never disable TLS verification.

2. **Read the live pricing and model pages (mandatory, before choosing).** Save each with `curl -sSL --max-time 60 -o pricing/<file> <url>`:
   - Gemini: `https://ai.google.dev/gemini-api/docs/pricing`, `.../docs/models`, `.../docs/deprecations`, `.../docs/image-generation`. Choose exactly one current, non-deprecated image model whose per-image cost at 1K is ≤ about $0.04 (consult findings 1–2; attempt 1 chose `gemini-nano-banana-2.1` at $0.0336 per 1K image — re-verify on today's pages, check it is not an alias of another listed model and has no shutdown date). If none fits about $0.04, **stop and report** (no premium model; Ming answer 2).
   - Claude: `https://www.anthropic.com/pricing` (or `https://claude.com/pricing`), `https://docs.claude.com/en/docs/about-claude/pricing`, `https://docs.claude.com/en/docs/about-claude/models/overview`, and the vision page `https://docs.claude.com/en/docs/build-with-claude/vision` (image-token rule, about w×h/750). If a URL redirects or 403s, try the pair and the `docs.anthropic.com` equivalents.
   - **Claude model choice (D58 caller rule):** default to the current most capable model on the models page. Estimate cost per sticker = (prompt ≈ 1,000 text tokens + image tokens for the largest prepared input) × input rate + 6,000 output tokens × output rate. Use the most capable model unless that estimate exceeds **$0.25 per sticker** (the spike treats this as "clearly out of budget": above it 10 calls approach half the $5 stop at typical length); then use the next model down in capability and record why. In either case, record in result.md the gap to the D53 ~$0.04 assumption and, as a reference only (no call), what the same measured usage would cost on the cheapest current Claude model.
   - Confirm the chosen Claude model id appears in the `/v1/models` response (step 6). Write `pricing/pricing-notes.md` with URLs, fetch date, exact rows and the choice. Unreadable price → "unverified" and use the most pessimistic figure available.

3. **Prepare inputs** (`prep/prepare.py`). For each `inputs/{n}.webp`:
   - Convert to RGB. View each source with the Read tool and set hand boxes in `prep/boxes.json` for every face and every brand logo, shop text or watermark (Ming: items 3, 4, 5, 7, 8 have logos/text; faces wherever visible). Apply strong Gaussian blur or pixelation.
   - Item 8: the target is the red sweatshirt on the girl on the right; crop to the right-hand person if the green sweatshirt would otherwise dominate (record the crop box). Cropping is allowed; upscaling is not.
   - Long edge = min(768, source); all sources are 132–292 px, so sizes stay as they are. Save `prepared/{n}.jpg` at q85.
   - **View every prepared image with the Read tool; confirm no face, logo or text is readable.** Record source and prepared size (w×h, bytes) and SHA-256 of each prepared file for result.md.

4. **Fix prompts and settings before any call**; record them verbatim in result.md › "Settings".
   - Shared garment description (consult "Preparing inputs"): the item(s) only, front view, upright as if worn by an invisible body, no person/face/hands/text/logo/watermark, keep exact colours, print motifs, lace/embroidery/sequins, buttons and trims, whole garment centred, thick white die-cut sticker border. Per-item hint from Ming's 2026-12-11 list (e.g. item 3 "a sport set: white T-shirt with black shoulder stripes and black shorts with white side stripes, shown together"; item 8 "the red crew-neck sweatshirt with white collar worn by the person on the right; ignore the green sweatshirt"; item 10 "white cartoon-print T-shirt with black joggers with white side stripes, shown together").
   - `spike-v1-gemini`: shared description + "solid flat #00FF00 background, nothing else". Body as in API contract.
   - `spike-v1-svg` (Claude): system prompt says it is an illustrator producing a sticker; user text = shared description + "Output exactly one self-contained SVG and nothing else: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">`, transparent background (no full-canvas background shape), only vector shapes, paths, gradients and filters defined inline; no `<image>`, no `<text>`, no `<script>`, no `<foreignObject>`, no external references, no event attributes, no CSS `@import`." `max_tokens`: 16000 (≤ the non-streaming limit; check the models page); no extended thinking; default temperature.
   - Pre-flight cost bound: worst case = Gemini 10 × pessimistic per-image price + Claude 10 × (input estimate + `max_tokens`) × rates + $0.05 (attempt 1). If > $5, lower `max_tokens` (not below 8000) or move to the next Claude model; record.

5. **Write `spike/run.py`, `spike/svgcheck.py`, `spike/rasterize.*`.**
   - `run.py` calls `curl` via subprocess (proxy and CA bundle apply), `--data-binary @<request file>` (request file in the scratchpad contains no key), `-o raw/{provider}/{n}.json`, `-w '%{http_code} %{time_total}'`, `--max-time 180` (Gemini) / `--max-time 600` (Claude, long SVG output). Never `-v`/`-D`/`--trace`.
   - **Idempotency guard (D54):** if `raw/{provider}/{n}.json` or the sticker output already exists, refuse to send. A timeout leaves a raw file, so it is never resent automatically; that item scores as fail. Neither API offers an idempotency-key header for these calls; the guard is the mechanism and result.md says so.
   - Raw body saved before parsing. Parsing is a separate function that can re-run on the raw file without a new call (a parser bug is fixed by re-parsing, never by resending).
   - Gemini: decode `inlineData` → `stickers/gemini/{n}.png`. Claude: join `content[].text`, then `svgcheck.py`: take the first complete `<svg ...>…</svg>` (strip code fences/prose); reject `<!DOCTYPE`/`<!ENTITY` before parsing; parse with `xml.etree.ElementTree`; root must be `svg`; hard reject `script`, `foreignObject`, `image`, any `on*` attribute, any `href`/`xlink:href` not starting with `#`, any `url(` not `url(#...)`, `@import`; soft flags (recorded, still rendered): `<text>`/`<tspan>`, viewBox not `0 0 512 512`, a full-canvas opaque first shape. Write `stickers/claude/{n}.svg`, record bytes (raw and gzip). Hard reject or `stop_reason: max_tokens` → no sticker; scored "not recognizable".
   - Rasterize only validated SVGs to `stickers/claude/{n}.png` at 512×512 with a transparent background (Playwright: load the SVG from a local file with all network requests aborted, `omit_background=True` screenshot; or cairosvg). Record whether the four corner pixels have alpha 0 (transparency clean check).
   - Ledger line per call (fields above), with computed cost from usage × the live rates in `pricing-notes.md`. No retry loop anywhere.

6. **HARD STOP 1: key and model check before any paid call.**
   - `curl -sS --max-time 30 -o pricing/gemini-models.json -w '%{http_code}' https://generativelanguage.googleapis.com/v1beta/models`
   - Anthropic: via `run.py --check-anthropic` (same stdin header method) → `pricing/anthropic-models.json`.
   Both must return 200 and list the chosen model ids. If either fails, **stop, send no paid call to either provider, and report** the provider, HTTP status and error message (no headers). Do not run one provider alone.

7. **Self-checks and dry runs** (see Tests to write): `svgcheck.py --self-test`, rasterizer on the valid fixture, prepared-file check, `--dry-run` item 1 for both providers. All must pass.

8. **HARD STOP 2: the first paid call is Gemini item 1, alone in its own command.** Check status and ledger before anything else runs. If it returns 429, a quota/`free_tier` message, or a billing/permission 403: **stop phase 1 immediately, make no further paid call (no Claude calls either), and report** the status and error message (no headers). Ming then fixes billing (attempt 1 showed the project on the free tier, limit 0). A 200 from an image model also confirms the project is not on the free tier (free-tier image limit is 0), which result.md notes for D54. Any other 4xx that never reached generation follows the one-manual-resend rule (step 10).

9. **Remaining calls, one per command, sequential:** Gemini items 2–10, then Claude item 1. After Claude item 1, validate, rasterize and view the PNG with the Read tool to confirm the pipeline works (a script bug is fixed by re-parsing the raw file). Then Claude items 2–10. Check the ledger after each call. Exactly 20 paid calls (plus at most the logged validation-only resends).

10. **Failure rules.** Content refusal, empty image, missing SVG, truncated or invalid SVG → "not recognizable" for that provider, no resend; still listed on the blind sheet as a placeholder card "(no sticker produced)" so the count stays 20 and blinding holds as far as possible. At most one manual resend per call, only for a 4xx request-validation error that never reached generation (no charge): fix the script, delete that raw file deliberately, resend once, log "validation-only resend" in ledger and impl-log. **$5 stop:** if cumulative computed cost (including attempt 1's ~$0.05) would pass $5, stop and report.

11. **Size and transparency measurements** (Pillow):
   - Gemini: native size, alpha present yes/no, bytes as 1024 PNG, 1024 WebP (lossless and q90), 512 WebP; a 512 PNG downscale is what the blind page embeds. Key removal (option b) runs as canvas JS inside the blind page: edge flood-fill from the borders with a tolerance on #00FF00 plus 1–2 px erosion; the white border stops the fill. Watch item 2 (green tropical print) and item 1 (dark teal) for spill or leaks.
   - Claude: SVG bytes (raw, gzip), 512 PNG raster bytes, corner-alpha check, soft flags from validation.
   - Clean yes/no per sticker is filled by the implementer's inspection in phase 2 (or Ming's notes).

12. **Build the blind sheet.**
   - `blind/index.html` is self-contained: all 20 entries embedded as base64 **PNG** (Claude as the rasterized PNG, not inline SVG, so no SVG markup is in the page), shuffled under codes S01–S20 with a random seed stored only in `key.json`. Each shown on a checkerboard and on a dark background with only the item text name. Question: "Is this recognizably my item?" yes/no + optional note; an "Export" button produces a JSON/CSV string to paste back. No source photos, no provider/model names, no revealing file names, no network requests.
   - `blind/key.json` written separately. `work/tickets/F-705/blind-sheet.md` (codes, item names, empty columns) and the result.md skeleton written.
   - Known limit, recorded and not mitigated: the vector (flat) look of Claude SVG versus raster Gemini output will likely reveal the technique; blinding still hides which item-sticker pairs Ming is scoring in order and keeps the source photo out of view (OQ-8 requirement).

13. **End of phase 1.** Append "Attempt 2 (phase 1)" to impl-log (calls, spend, stops, deviations). Commit only `blind-sheet.md`, the result.md skeleton and impl-log on the branch. Hand back to the orchestrator with the absolute path `/tmp/claude-0/s/453437385070/scratchpad/f705/blind/index.html`; the orchestrator delivers it to Ming via SendUserFile (Ming answer 1; not published anywhere). The ticket waits for Ming's scores.

### Phase 2: after Ming pastes back his scores (new implementer attempt; not a rework)

14. Parse Ming's export, fill in `blind-sheet.md`, unblind with `blind/key.json`, record the key table in result.md.

15. **Composite (OQ-9, non-gating).** `composite/composite.html`: a simple inline SVG preset silhouette; layer each provider's stickers main → outer where it makes sense (e.g. item 8 sweatshirt over item 4 trousers; item 2 blouse over item 1 skirt; sets 3 and 10 alone). One paragraph on fit and alignment per provider in result.md.

16. **Complete `result.md`** with the consult checklist ("What result.md must record"), adjusted for D58: pricing URLs/dates/rows; per-call tokens, cost, latency; average and pessimistic cost per sticker per provider vs D53 ~$0.04; Claude model choice and reason (and the cheapest-model reference cost); model ids, endpoints, full settings; verbatim prompts `spike-v1-gemini` and `spike-v1-svg`; input rule and per-item input size next to each score (low-resolution note: 132–292 px inputs may cause failures independent of the provider); output size and bytes table and a recommended stored size (left to F-708.2); transparency per provider and failure cases; **F-708.4 consequence**: the planned sticker serving accepts PNG/WebP magic bytes and no SVG, so a Claude-SVG choice needs either raster conversion (in the browser before upload, or a new server dependency — Ming's decision under D48) or a sanitized-SVG serving rule (new decision); scoring includes transparency damage; score table and totals; refusals, invalid/truncated SVGs and errors; gate X/10 and Y/10 and PASS/FAIL of the recommended one → F-708/F-709 or F-710; recommended provider/technique and why; composite note; D54 notes (Gemini paid tier evidence, Anthropic API terms on training as read from the live page, only Ming's 10 items sent, blurred); AC6 confirmation with the AC6 commands run and their output summarized.

17. Run the checks, commit and hand back for review. Leave scratchpad files in place, uncommitted.

**CLAUDE.md rules:**
- R7: only the ticket folder changes; the feature-list wording drift goes to follow-ups.
- R3 / secrets: Gemini key proxy-injected; Claude key only in process memory and curl stdin; nothing secret on disk, in logs or in chat.
- R1, R2, R4, R5, R6, R9: not applicable (no app code).
- R8: checks green before PASS; no pure logic added to the repo, so no unit tests.
- D54: paid tier (hard stop 2), no automatic retry, idempotency guard on every paid call, only Ming's 10 items sent, faces/text blurred.
- D58: Gemini + Claude SVG, no OpenAI call.

## Specialist input used
`consult-software-architect.md` (2026-12-08, reused; no new consult):
- Adopted: finding 1 (one budget model per image provider, for Gemini); finding 2 (Gemini candidates, endpoint, deprecation check, no alpha → key colour); finding 4 (no native 512 from Gemini; measure bytes); finding 5 (per-item input size next to the score — even more relevant now at 132–292 px); finding 6 (no global key; edge flood-fill); finding 7 (paid tier; now enforced by hard stop 2); ledger, skip-if-exists guard, raw-before-parse, long timeout, no retry; input preparation and shared prompt wording; transparency options a/b/c; blind page with separate key.json; blind-sheet.md without images/providers; composite; result.md checklist.
- Adjusted: finding 1 for Claude — D58 makes Claude a different technique, and the caller rule is "most capable model unless clearly out of budget" (threshold $0.25/sticker defined above), with the production cost gap recorded rather than enforced. Option (a) native alpha is now Claude SVG (inherently transparent) instead of OpenAI `background=transparent`. F-708.4 "PNG/WebP, still no SVG" becomes an explicit open consequence if Claude SVG wins. Blind page delivery via SendUserFile (Ming answer 1). Resend rule as Ming's answer 4.
- Rejected: finding 3 (OpenAI) — dropped by D58.

## Assumptions
- Spend: Gemini 10 × ~$0.034 ≈ $0.34; Claude 10 × (~1–2k input + ~4–8k output tokens) on the most capable model, roughly $0.10–0.40 each; total well under $5 including attempt 1's ~$0.05. Step 4's pre-flight bound and the $5 stop enforce it.
- The $0.25/sticker threshold for "clearly out of budget" is the planner's reading of the caller's instruction; the orchestrator or Ming may change it before implement without re-planning.
- Ming has fixed Gemini billing since attempt 1, or hard stop 2 catches it after one free 429 and no other spend.
- The live pages are reachable through the proxy (attempt 1 read the Gemini pages; Anthropic pages untested). JS-only or blocked pages are handled by the "unverified" rule; the `/v1/models` list confirms model ids.
- `F705_ANTHROPIC_KEY` and the Gemini network secret are present in the implementer's session (orchestrator confirmed both free list calls returned 200).
- Playwright Chromium (preinstalled) or cairosvg is usable from the scratchpad without touching repo dependencies.
- The implementer subagent may not have SendUserFile, so the orchestrator delivers the HTML file.
- Ticket state between the phases is the orchestrator's call; phase 2 does not count as a rework attempt.
- Item main-garment choices are the orchestrator's (Ming may correct before phase 1 starts; a correction changes only the per-item hint).
- Hotspots: none. Only files under `work/tickets/F-705/` are written; no other open ticket edits them.

## Blocking questions
None. D58 and the 2026-12-11 notes answer the provider, input set and key questions; the 2026-12-08 answers still cover delivery, call count, paid tier and resends; Q5 stays with F-708.2.

## Split proposal
None. Two phases because of Ming's blind scoring; the repo diff is three markdown files.
