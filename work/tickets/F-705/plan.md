Status: READY

# Plan — F-705: Sticker spike on 10 hard items

## Scope summary
- `docs/feature-list.md:294-297` (F-705): "Run on the same 10 hard items (including patterned, ao dai and dark items) with Gemini and OpenAI. Spike code stays out of `server/` and production." / "**AC:** each output is scored without the source photo in view; the result records score per provider, cost per image from the live pricing page, and the recommended provider." / "**Gate:** pass if at least 8/10 are recognizable without the source photo. Pass unlocks F-708 and F-709. Fail cancels them and activates F-710."
- `docs/feature-list.md:385-386`: OQ-8 "Default: Ming, blind, viewing stickers only. **Answered:** default." OQ-9 "record a composite on one preset in the spike as a non-gating note. **Answered:** default."
- `docs/feature-list.md:290`: the budget assumption is "the highest sticker price of about $0.04 ... Prices come from search snapshots and must be rechecked against live pricing pages".
- `work/decisions.md` D54: "The shared provider account uses a paid tier whose terms exclude training on inputs ... No automatic image retry; idempotency keys on every paid call." D53: "draw or redraw a sticker 10" credits (the source of the ~$0.04 budget).
- Ticket, Notes from Ming (2026-12-08): items 1–10 as listed; "blur faces in the copy sent to providers and prompt for the garment only (no person, no text or logo)"; "Source sizes are 188–500 px ... never upscale"; "(1) blind sheet delivered as a file in this chat (SendUserFile), not published anywhere; (2) only 20 calls — one budget model per provider (~$0.04/sticker, D53), no premium reference model; (3) the Gemini test key's project has billing enabled (paid tier, D54); (4) one manual resend allowed only for a format/validation rejection that never reached generation (no charge), logged; content refusals count as a fail. Q5 ... left to F-708.2; the spike measures bytes for 1024 px PNG and WebP and a 512 px downscale."

The work runs in **two phases**. Phase 1 (this implementer attempt) ends when the blind sheet is delivered. Phase 2 (a second implementer attempt) starts only after Ming pastes back his blind scores, and it completes `result.md`.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | The same 10 hard items run with both Gemini and OpenAI | `result.md` › "Calls" table has 20 rows (items 1–10 × 2 providers), each with model id, HTTP status, latency and token usage taken from `ledger.jsonl`. Refusals or errors appear as rows scored "not recognizable", not as missing rows. Any manual resend is marked "validation-only, no charge" with its reason. |
| 2 | Each output is scored blind (Ming, OQ-8) | `blind-sheet.md` lists codes S01–S20 with item text names only (no images, no provider names). Ming's yes/no answers are pasted back after phase 1. `result.md` › "Scores" maps each code to provider/item only after unblinding, and the unblinding key is recorded there. |
| 3 | The result records score per provider, the live-page cost per image, and the recommended provider | `result.md` › "Pricing" quotes page URLs, the fetch date (2026-12-xx) and the exact price rows. "Cost" gives the per-call cost computed from `usage` × live rates, plus the average and pessimistic cost per sticker per provider. "Recommendation" names one provider and says why. A price that could not be read is marked "unverified", never guessed. |
| 4 | Gate recorded (≥ 8/10 → F-708/F-709; else F-710) | `result.md` › "Gate" states X/10 for each provider, PASS or FAIL for the recommended provider, and which tickets are unlocked or cancelled. The decision itself is not written into `work/decisions.md`; Ming records it. |
| 5 | Transparency approach and input/output size limits for F-708.2 | `result.md` › "Transparency" compares (a) native alpha, (b) edge flood-fill key removal in the browser and (c) a new dependency (Ming's decision), with a clean yes/no per sticker and the failure cases. "Sizes" gives the input rule (`long edge = min(768, source)`, never upscale), each item's input size, the native output size, and bytes for 1024 PNG / 1024 WebP / 512 WebP, plus a recommended stored size (left for F-708.2 to choose). |
| 6 | No spike code or test key lands in any committed file | `git diff --name-only main...HEAD` lists only files under `work/tickets/F-705/` (plus any board/ticket edits the orchestrator makes). It contains no files under `server/`, `src/`, `spikes/` or `db/`, and no binary files. `git diff main...HEAD \| grep -nE 'sk-[A-Za-z0-9]{10,}\|AIza[0-9A-Za-z_-]{20,}\|x-goog-api-key:\|Authorization: Bearer [^p]'` returns nothing. The usual checks (`pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`) are green (expected unchanged). |

## Ming verification after merge
- Ming scores the 20 stickers blind in the delivered HTML file (this happens between phase 1 and phase 2, not after merge).
- Ming records the provider decision (pass → lock provider; fail → F-710) as a new decision in `work/decisions.md`.
- Ming closes M-41 in `work/ming-todo.md` and may revoke or rotate the two test keys.

## Files to create / modify
Committed (repo):
| File | Change | Required because | High path? |
|---|---|---|---|
| `work/tickets/F-705/blind-sheet.md` | Create in phase 1: codes S01–S20, item text name, empty `Recognizable (yes/no)` and `Note` columns. Phase 2 fills in Ming's answers. No images, no provider, no model names. | AC2 | No |
| `work/tickets/F-705/result.md` | Create in phase 1 as a skeleton (settings, pricing, calls, costs, sizes, transparency, with scores marked "pending Ming"). Phase 2 completes it (scores, unblinding key, gate, recommendation, composite note, AC6 confirmation). | AC1, AC3–AC6 | No |
| `work/tickets/F-705/impl-log.md` | Standard loop log for both phases (steps, stop points, deviations). No keys, headers or images. | Workflow | No |

Scratchpad only (never committed; base `/tmp/claude-0/s/840362722718/scratchpad/f705/`):
| Path | Content |
|---|---|
| `inputs/` | Ming's 10 photos (already present: `1.png`…`10.png`, `5.webp`). Read-only. |
| `pricing/` | Raw HTML/text snapshots of the live pricing, models and deprecations pages, plus `pricing-notes.md` (chosen rows). |
| `prep/prepare.py`, `prep/boxes.json` | Pillow script: blur face and watermark boxes, convert to RGB JPEG q85, no upscale. |
| `prepared/{n}.jpg` | The copies that are sent to the providers. |
| `spike/run.py` (or `.mjs`) | Sends each item to one provider. Skips any item whose output already exists. Writes the raw response to disk before parsing. Appends to the ledger. |
| `raw/{provider}/{n}.json` | Raw response bodies. |
| `stickers/{provider}/{n}.png` | Decoded outputs, plus `sizes/` with WebP and 512 versions for byte measurement. |
| `ledger.jsonl` | Append-only: item, provider, model, settings, status, latency, usage, bytes. Never headers or keys. |
| `blind/index.html`, `blind/key.json` | Self-contained scoring page; the code→provider key lives in a separate file the page never loads. |
| `composite/composite.html` | Phase 2 composite on an inline SVG silhouette. |

No file under `server/`, `src/`, `db/`, `spikes/`, `public/`, `.github/` or any config is touched. No High path.

## Data model / migration
None.

## API contract
None (no app endpoint). External calls used by the spike only:
| Method | URL | Purpose | Paid? |
|---|---|---|---|
| GET | `https://generativelanguage.googleapis.com/v1beta/models` | Gemini key check and model id check | Free |
| GET | `https://api.openai.com/v1/models` | OpenAI key check and model id check | Free |
| POST | `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` | Gemini sticker (×10) | Paid |
| POST | `https://api.openai.com/v1/images/edits` (multipart) | OpenAI sticker (×10) | Paid |

Keys are injected by the proxy as network secrets: OpenAI as the bearer for api.openai.com, Gemini as the `x-goog-api-key` header. The script sends no key, or a literal placeholder such as `Bearer placeholder`. It never prints headers: no `curl -v`, no header dumps to disk.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| None (throwaway spike; ticket Test plan: "Unit: none required") | Manual: Ming's blind scoring. Scripted self-checks before paid calls: dry-run of `run.py` against one item with `--dry-run`, which prints the request without the image bytes and without sending it. Then `python3 -c` checks that every `prepared/*.jpg` is JPEG and no larger than its source. |

## Approach

### Phase 1: through delivery of the blind sheet

1. **Setup.** Create the scratchpad folders listed above. Do not create `spikes/` in the repo. Check Python 3 and Pillow (`python3 -c "import PIL"`). If Pillow is missing, install it into a scratchpad venv (`python3 -m venv .../f705/venv`), not into the repo. Read `/root/.ccr/README.md` if curl/pip hit TLS or proxy errors. Never disable TLS verification.

2. **Read the live pricing and model pages (mandatory, before choosing anything).** Save each page to `pricing/` with `curl -sSL --max-time 60 -o <file> <url>` (the proxy forwards to these hosts; ai.google.dev redirects to aistudio.google.com):
   - Gemini: `https://ai.google.dev/gemini-api/docs/pricing`, `https://ai.google.dev/gemini-api/docs/models`, `https://ai.google.dev/gemini-api/docs/deprecations`, and the image-generation docs page (`https://ai.google.dev/gemini-api/docs/image-generation`) for request fields (`responseModalities`, `imageConfig.aspectRatio`, `imageSize`).
   - OpenAI: `https://openai.com/api/pricing/`, `https://platform.openai.com/docs/pricing`, `https://platform.openai.com/docs/models`, and the image API reference (`https://platform.openai.com/docs/api-reference/images/createEdit`) for `quality`, `background`, `output_format` and `input_fidelity` support.

   From those pages, choose **exactly one model and one quality tier per provider**. Pick the cheapest current, non-deprecated image model whose per-image cost at 1024×1024 / 1K is at or below about $0.04 (D53, feature list line 290), following consult findings 1–3:
   - Gemini: likely `gemini-3.1-flash-image`. Reject anything with a shutdown date on `/deprecations` (e.g. 2.5-family, T-033). Check that brand names such as "nano banana" are aliases, so the same model is not counted twice.
   - OpenAI: the current `gpt-image-*` model at the tier that fits about $0.04. Add `input_fidelity=high` only if supported and the cost stays inside the budget.

   Write `pricing/pricing-notes.md` with the URL, fetch date and the exact quoted rows. If a page does not render server-side (JS-only), try the other URL in the pair or the docs page's text. If a price still cannot be read, record "unverified" and use the most pessimistic figure available. If no model on a provider fits about $0.04, or the pages disagree in a way that changes the choice, **stop and report** (do not pick a premium model; Ming answer 2).

3. **Prepare inputs** (`prep/prepare.py`). For each `inputs/{n}`:
   - Open and convert to RGB (convert `5.webp`).
   - Blur every face and every shop watermark using hand-set boxes in `prep/boxes.json`, with a strong Gaussian blur or pixelation. Set the boxes by viewing each image with the Read tool.
   - Never upscale: long edge = min(768, source). All sources are 188–500 px, so sizes stay as they are.
   - Save `prepared/{n}.jpg` at q85.
   - **View every prepared image with the Read tool and confirm no face or watermark is readable.** Record each item's source and prepared size (w×h, bytes) for result.md.

4. **Fix the request settings and prompt before any call**, and record them in result.md › "Settings":
   - Prompt style version `spike-v0`, identical for both providers apart from the background sentence. Wording from consult "Preparing inputs": main garment only, front view, upright as if worn by an invisible body, no person/face/hands/text/logo/watermark, keep exact colours, print motifs, lace, embroidery and buttons/toggles, whole garment centred, thick white die-cut sticker border. Add the item's text name as the garment hint (e.g. "the teal áo dài"). Background: OpenAI `background=transparent`; Gemini "solid flat #00FF00 background, nothing else".
   - Gemini body: photo as `inline_data` (image/jpeg) plus a text part; `generationConfig.responseModalities:["IMAGE"]`; `imageConfig:{aspectRatio:"1:1"}` (plus `imageSize:"1K"` if the docs list it).
   - OpenAI multipart: `model`, `image=@prepared/{n}.jpg`, `prompt`, `size=1024x1024`, `quality=<tier>`, `background=transparent`, `output_format=png`, and `input_fidelity` only if chosen in step 2.

5. **Write `spike/run.py`.** Usage: `run.py --provider gemini|openai --item N [--dry-run]`.
   - The script calls `curl` via subprocess (so the proxy and CA bundle apply) with `--max-time 180`, `-o raw/{provider}/{n}.json` and `-w '%{http_code} %{time_total}'`. It never uses `-v` or `-D`.
   - If `stickers/{provider}/{n}.png` or `raw/{provider}/{n}.json` already exists, it refuses to send. This acts as the idempotency guard (D54), so a crash never resends a paid call.
   - The raw body is saved before parsing. The script then decodes base64 from `candidates[].content.parts[].inlineData` (Gemini) or `data[0].b64_json` (OpenAI), writes the PNG and appends one ledger line (item, provider, model, settings, HTTP status, latency, `usage`/`usageMetadata`, output bytes, finish reason/refusal text).
   - No retry loop.

6. **HARD STOP: key check before any paid call.** After steps 2–5 and before the first POST:
   - `curl -sS --max-time 30 -o pricing/gemini-models.json -w '%{http_code}' https://generativelanguage.googleapis.com/v1beta/models`
   - `curl -sS --max-time 30 -H 'Authorization: Bearer placeholder' -o pricing/openai-models.json -w '%{http_code}' https://api.openai.com/v1/models`

   Both must return 200 and list the chosen model id. If **either** fails, **stop phase 1 immediately, send no paid call to either provider, and report**: which key failed, its HTTP status, and the error message without any header. The most likely case is that the Gemini network secret is still missing. Do **not** run OpenAI alone (consult risk: both providers must run in the same session on the same inputs). Billing on the Gemini project cannot be seen from a list call; rely on Ming's answer 3 and note it in result.md.

7. **Dry run, then 20 paid calls, one at a time.** Run `--dry-run` for item 1 on each provider and check the printed request. Then run items 1–10 for Gemini and 1–10 for OpenAI, sequentially, checking the ledger after each call. Exactly 20 paid calls.
   - A content refusal or bad image counts as "not recognizable" for that provider, with no resend.
   - At most one manual resend per call, and only for a 4xx request-validation error that never reached generation (no charge). Fix the script, delete that raw file deliberately, resend once, and log it in the ledger and impl-log as "validation-only resend".
   - If cumulative computed cost passes $5 (consult worst case), stop and report.

8. **Size and transparency measurements** (scratchpad Pillow):
   - For each sticker: native size, alpha present yes/no, bytes as 1024 PNG, 1024 WebP (lossless and q90) and 512 WebP.
   - Gemini outputs: run the edge flood-fill key removal (tolerance plus 1–2 px erosion; the white border stops the fill) in canvas JS inside the blind page, so the sheet shows exactly what the browser approach produces.
   - OpenAI outputs: use native alpha as returned.
   - Record clean yes/no per sticker after Ming views the sheet, or by the implementer's own inspection in phase 2. Note where the key fails: green spill on items 1/8, white/cream items 4/9 against the border.

9. **Build the blind sheet.**
   - `blind/index.html` is self-contained. It embeds all 20 processed stickers as base64 and shuffles them under random codes S01–S20, using a fixed seed stored only in `key.json`.
   - Each sticker is shown on a checkerboard and on a dark background with only the item's text name.
   - Ming answers "Is this recognizably my item?" yes/no with an optional note.
   - An "Export" button produces a JSON/CSV string to paste back.
   - The page has no source photos, no provider or model names, no file names that reveal the provider, and no network requests.
   - Write `blind/key.json` separately.
   - Write `work/tickets/F-705/blind-sheet.md` (codes, item names, empty columns) and the result.md skeleton.
   - Known limit: house style may hint at the provider. Note it in result.md and do not mitigate it.

10. **End of phase 1.** Append to impl-log, then hand back to the orchestrator with the absolute path `/tmp/claude-0/s/840362722718/scratchpad/f705/blind/index.html`. The orchestrator delivers it to Ming through SendUserFile (Ming answer 1; not published as an artifact or anywhere else). The implementer attempt ends here. The ticket waits for Ming's scores; the orchestrator records this in Handoff. Commit only `blind-sheet.md`, the result.md skeleton and impl-log on the branch.

### Phase 2: after Ming pastes back his scores (new implementer attempt; not a rework)

11. Parse Ming's export and fill in `blind-sheet.md`. Unblind with `blind/key.json` and record the key table in result.md.

12. **Composite (OQ-9, non-gating).** In `composite/composite.html`, draw a simple inline SVG preset silhouette. Layer each provider's stickers main → outer (e.g. items 7 + 8, 3 + 9) and inspect them. Write one paragraph on fit and alignment in result.md.

13. **Complete `result.md`** with every item in consult "What result.md must record":
   - pricing URLs, dates and rows
   - per-call tokens, cost and latency
   - average and pessimistic cost per sticker per provider
   - model ids, endpoints and full settings
   - the verbatim prompt `spike-v0`
   - the input rule and per-item input size next to each score (low-resolution note)
   - output size and bytes table, plus the recommended stored size (decision left to F-708.2)
   - transparency approach per provider and failure cases. This includes that F-708.4 sticker serving must accept PNG/WebP magic bytes (no SVG), and that option (c) needs Ming's decision. It also notes that scoring includes transparency damage.
   - score table and totals
   - refusals and errors
   - gate result: X/10 per provider; PASS if the recommended provider ≥ 8/10 → F-708/F-709, else FAIL → F-710
   - recommended provider and why
   - the composite note
   - AC6 confirmation that no key, spike code, image or raw response was committed (with the commands from AC6 run and their output summarized)

14. Run the checks, commit and hand back for review. Leave the scratchpad files in place; they are not committed.

**CLAUDE.md rules:**
- R7: only the ticket folder changes.
- R3 / secrets: keys are proxy-injected only, and nothing secret is written to disk or chat.
- R1, R2, R4, R5, R6, R9: not applicable (no app code).
- R8: checks must be green before PASS; no pure logic is added to the repo, so no unit tests are needed.
- D54: paid tier per Ming's answer, no automatic retry, an idempotency guard on every paid call, only Ming's 10 items sent, faces and watermarks blurred.

## Specialist input used
`consult-software-architect.md`:
- Adopted:
  - Finding 1: one budget model per provider. Confirmed by Ming's answer 2.
  - Findings 2–3: candidate models and endpoints. These are treated as unverified until the live pages are read in step 2.
  - Finding 4: no native 512, so measure bytes. Confirmed by Ming on Q5.
  - Finding 5: per-item input size next to the score.
  - Finding 6: no global colour key; use an edge flood-fill.
  - Finding 7: paid tier. Ming answer 3.
  - The ledger, skip-if-exists guard, raw-before-parse, 180 s timeout and no retry.
  - Input preparation and the `spike-v0` prompt.
  - Transparency options a/b/c.
  - Blind page design with a separate key.json, and blind-sheet.md without images or providers.
  - The composite.
  - The result.md checklist.
- Adjusted:
  - Blind page delivery: through SendUserFile by the orchestrator, not a private artifact. Ming answer 1.
  - Manual resend rule: worded exactly as Ming's answer 4.
- Rejected: none.

## Assumptions
- The 20 calls cost about $0.80 and stay under about $5 even at a pessimistic rate. Above $5, the implementer stops (step 7).
- The proxy injects both keys. The OpenAI secret is already set for api.openai.com. The Gemini `x-goog-api-key` secret may still be missing, which step 6 catches before any spend.
- The live pages are reachable through the proxy with curl (caller confirmed for ai.google.dev → aistudio.google.com, openai.com, platform.openai.com). JS-only pages are handled by the "unverified" rule.
- Pillow is available or installable into a scratchpad venv. Spike-only tools are allowed by the consult and the ticket.
- The implementer subagent may not have SendUserFile, so the orchestrator delivers the HTML file.
- Ticket state between the phases is the orchestrator's call (e.g. waiting on Ming / M-41). Phase 2 does not count as a rework attempt.
- Hotspots: none. Only files under `work/tickets/F-705/` are written; no other open ticket edits them.
- Gate stays `none`: no High path is touched (loop.config.md High paths: `db/migrations/**`, `server/**`, deploy files).

## Blocking questions
None (all consult questions answered by Ming 2026-12-08; Q5 deferred to F-708.2 by Ming).

## Split proposal
None. There are two phases because of Ming's blind scoring, but the repo diff is small: three markdown files.
