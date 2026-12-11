Status: READY

# Plan — F-705: Sticker spike on 10 hard items (re-plan 2026-12-11 later: Claude SVG only)

## Scope summary
- `docs/feature-list.md:295-297` (F-705): "Run on the same 10 hard items (including patterned, ao dai and dark items) with Gemini and OpenAI. Spike code stays out of `server/` and production." / "**AC:** each output is scored without the source photo in view; the result records score per provider, cost per image from the live pricing page, and the recommended provider." / "**Gate:** pass if at least 8/10 are recognizable without the source photo. Pass unlocks F-708 and F-709. Fail cancels them and activates F-710."
- `work/decisions.md` D58 (2026-12-11): "The sticker spike runs the same 10 items through (a) Gemini image generation and (b) Claude: Claude looks at the photo and writes an SVG sticker (vector, no image model). OpenAI is dropped. ... the gate (≥ 8/10 recognizable, blind) applies to each."
- **Newest scope change (ticket, Notes from Ming, "2026-12-11 (later)"):** "keep the Gemini key on the free tier (no billing). Probe (text-only prompts, no item photos sent): all 6 Gemini image models return 429 free-tier limit 0 ... Ming's choice: **Claude SVG only** — drop Gemini from the spike, send no photo to the free tier. The spike scores one provider (10 stickers); the gate applies to Claude SVG. M-56 cancelled."
- **Conflict flagged:** the feature list (line 295, "Gemini and OpenAI"), the ticket Goal and AC1 ("both Gemini (image) and Claude (SVG)") and D58 (a)+(b) are all superseded by Ming's newest note, which is not yet a numbered decision in `work/decisions.md`. This plan follows Ming's note; Ming records it (e.g. as an amendment to D58) and updates the feature list and ticket wording. This ticket does not edit them (R7).
- `docs/feature-list.md:385-386`: OQ-8 "Default: Ming, blind, viewing stickers only. **Answered:** default." OQ-9 "record a composite on one preset in the spike as a non-gating note. **Answered:** default."
- `docs/feature-list.md:290`: "at the highest sticker price of about $0.04 ... Prices come from search snapshots and must be rechecked against live pricing pages".
- `work/decisions.md` D54: "The shared provider account uses a paid tier whose terms exclude training on inputs ... No automatic image retry; idempotency keys on every paid call." D53: "draw or redraw a sticker 10" credits (the source of the ~$0.04 budget).
- Ticket note "2026-12-11 (later, new session)": the 10 photos are `/tmp/claude-0/s/453437385070/scratchpad/f705/inputs/1.webp`…`10.webp`, "132–292 px on the long edge (never upscale)"; items 1–10 as listed there; "blur faces and text in the copy sent to providers; prompt for the garment only (no person, no text or logo)"; "Claude key in env var `F705_ANTHROPIC_KEY`".
- Ming's 2026-12-08 answers that still apply: (1) the blind sheet is delivered as a file in chat (SendUserFile), not published; (4) one manual resend only for a request-validation rejection that never reached generation (no charge), logged; content refusals count as a fail. Q5 (stored size) is left to F-708.2.
- State carried over (`impl-log.md`, ticket Handoff 2026-12-11): the previous attempt chose `claude-opus-5-5` at the live price of **$4 / $20 per MTok** (input/output). It prepared the inputs, passed the SVG validator and rasterizer self-tests, and got 200 from both free list calls. It then stopped at the Gemini 429, with no Claude call made. Cumulative spend is about $0.05 (2026-12-08 OpenAI call).

Two phases. Phase 1 ends when the 10-sticker blind sheet is ready for the orchestrator to deliver. Phase 2 (a new implementer attempt, not a rework) starts after Ming pastes back his scores and completes `result.md`.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | The same 10 hard items run with Claude (SVG); Gemini not run per Ming's 2026-12-11 (later) note | `result.md` › "Calls" has 10 rows (items 1–10, provider claude). Each row shows the model id (`claude-opus-5-5`), HTTP status, latency, `usage` input/output tokens, `stop_reason`, SVG byte size and validation result, all from `ledger.jsonl`. A refusal, error, truncated SVG (`stop_reason: max_tokens`) or rejected SVG is a row scored "not recognizable", never a missing row. Any manual resend is marked "validation-only, no charge". "Inputs" lists each `prepared/{n}.jpg` with its size and SHA-256. "Gemini" section states that Gemini was not run and why (free tier, 429 limit 0 on all image models, Ming's choice; no photo sent to Gemini in this or the previous attempt beyond the 2026-12-08/2026-12-11 item-1 requests that were rejected before generation). |
| 2 | Each output is scored blind (Ming, OQ-8) | `blind-sheet.md` lists codes S01–S10 (shuffled order) with the item text name only: no images and no model name. After phase 2 it holds Ming's yes/no answers. `result.md` › "Scores" maps codes to items using `key.json` and includes the key table. |
| 3 | Score, cost per image from the live pricing page, and recommendation | `result.md` › "Pricing" quotes the Anthropic page URL(s), fetch date and the exact `claude-opus-5-5` row ($4 / $20 per MTok), plus the image-token rule. "Cost" gives per-call cost = `usage` × live rates, average and pessimistic cost per sticker, and compares them with the D53 ~$0.04 assumption. Reference only (no call): what the same usage would cost on the cheapest current Claude model. "Recommendation": Claude SVG if PASS, otherwise FAIL → F-710, with the reason. |
| 4 | Gate recorded (≥ 8/10 → F-708/F-709; else F-710) | `result.md` › "Gate" states X/10 for Claude SVG and PASS (≥ 8) or FAIL, plus which tickets are unlocked or cancelled. Nothing is written into `work/decisions.md`. |
| 5 | Transparency approach and input/output size limits for F-708.2 | `result.md` › "Transparency": native (SVG has no background), checked by corner alpha on the 512 raster. Option (b) key colour and option (c) new dependency are not needed for SVG; the note says so. "Sizes": input rule `long edge = min(768, source)`, never upscale, each item's prepared size; SVG bytes (raw and gzip); 512 PNG raster bytes; F-708.4 serving consequence (Approach step 12). |
| 6 | No spike code or test key lands in any committed file | `git diff --name-only main...HEAD` lists only files under `work/tickets/F-705/` (plus board/ticket edits by the orchestrator). Nothing under `server/`, `src/`, `spikes/`, `db/`; no `package.json`/lockfile change; no binary files. `git diff main...HEAD \| grep -nE 'sk-ant-[A-Za-z0-9_-]{10,}\|AIza[0-9A-Za-z_-]{20,}\|x-goog-api-key:\|x-api-key:'` returns nothing. The checks (`pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`) are green (expected unchanged). |

## Ming verification after merge
- Ming scores the 10 stickers blind in the delivered HTML file (between phase 1 and phase 2, not after merge).
- Ming records the Claude-SVG-only change and the gate outcome (pass → lock Claude SVG; fail → F-710) as decisions in `work/decisions.md`, and updates the feature-list F-705 wording.
- Ming closes M-41 / M-55 in `work/ming-todo.md` and may rotate `F705_ANTHROPIC_KEY`.

## Files to create / modify
Committed (repo):
| File | Change | Required because | High path? |
|---|---|---|---|
| `work/tickets/F-705/blind-sheet.md` | Create in phase 1: codes S01–S10, item text name, empty `Recognizable (yes/no)` and `Note` columns. Phase 2 fills in Ming's answers. | AC2 | No |
| `work/tickets/F-705/result.md` | Create in phase 1 as a skeleton (settings, prompt, pricing, inputs, calls, costs, sizes, transparency, "Gemini not run" note; scores "pending Ming"). Phase 2 completes it. | AC1, AC3–AC6 | No |
| `work/tickets/F-705/impl-log.md` | Append a new attempt section. It states that the previous attempt stopped at the Gemini 429 with Claude untouched, and that the scratchpad prep and spike files are reused (step 1). No keys, headers, images or raw responses. | Workflow | No |

Scratchpad only (never committed; base `/tmp/claude-0/s/453437385070/scratchpad/f705/`). **Reuse what the previous attempt built**; recreate only what is missing.
| Path | Content |
|---|---|
| `inputs/1.webp`…`10.webp` | Ming's photos. Read-only. |
| `pricing/` | Existing snapshots, `anthropic-models.json` and `pricing-notes.md` (the `claude-opus-5-5` $4/$20 row). Gemini files stay but are unused. |
| `prep/prepare.py`, `prep/boxes.json`, `prepared/{n}.jpg` | Existing: faces/text blurred, item 8 cropped, JPEG q85, no upscale. Reused as they are; do not regenerate. |
| `spike/run.py`, `spike/svgcheck.py` (+ `svg-fixtures/`), `spike/rasterize.*`, prompt file | Existing. Only the Claude path is used; the Gemini path is not invoked. |
| `raw/claude/{n}.json` | Raw Claude responses (expected empty at start). `raw/gemini/1.json` (the 429 body) stays as evidence and is not resent. |
| `stickers/claude/{n}.svg`, `stickers/claude/{n}.png` | Validated SVGs and 512 rasters. |
| `ledger.jsonl` | Append-only (existing lines kept). |
| `blind/index.html`, `blind/key.json` | Scoring page for 10 stickers; key in a separate file. |
| `composite/composite.html` | Phase 2 composite. |

No file under `server/`, `src/`, `db/`, `spikes/`, `public/`, `.github/`, `package.json`, lockfiles or config is touched. No High path, so Gate stays `none`.

## Data model / migration
None.

## API contract
None (no app endpoint). External calls used by the spike only:
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `https://api.anthropic.com/v1/models` | headers `x-api-key` (from env, via stdin), `anthropic-version: 2023-06-01` | model list | 200 | Free; re-check key and `claude-opus-5-5` listed |
| POST | `https://api.anthropic.com/v1/messages` | `model: claude-opus-5-5`, `max_tokens`, `system`, `messages[0].content` = `[{type:"image", source:{type:"base64", media_type:"image/jpeg", data}}, {type:"text", text}]`; no extended thinking | `content[].text` (contains the SVG), `usage`, `stop_reason` | 200 | Paid ×10 |

No call to `generativelanguage.googleapis.com` (no list call, no photo). Key handling: `run.py` reads `F705_ANTHROPIC_KEY` and passes `x-api-key: <key>` to curl through **stdin** (`curl -H @-`), never in arguments, files, the ledger or output. Never `curl -v`, `-D`, `--trace`, header dumps, `env`/`printenv`, or echoing the variable. `--dry-run` shows header values as `[redacted]` and the body without image bytes.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| None in the repo (throwaway spike; ticket Test plan: "Unit: none required") | Manual: Ming's blind scoring. |
| Scratchpad self-checks (re-run before the first paid call; they passed last attempt) | `svgcheck.py --self-test`. Must reject: script, foreignObject, image, external href/xlink:href, `on*` attributes, non-`#` `url(`, `@import`, DOCTYPE/ENTITY, unparseable XML, no `<svg>`. Must pass: a valid fixture with internal `url(#…)`/`href="#…"`. `<text>` is soft-flagged. The rasterizer renders the valid fixture to 512×512 with corner alpha 0. `prepared/*.jpg` are JPEG and not larger than their sources. `run.py --provider claude --item 1 --dry-run`. |

## Approach

### Phase 1: through the blind sheet

1. **Resume.** Check that the scratchpad files above exist. If `prepared/`, `spike/` or `pricing/pricing-notes.md` are missing (e.g. the scratchpad was cleared), rebuild them as in the 2026-12-11 attempt: blur boxes, item 8 crop, q85, no upscale, view every prepared image with the Read tool; validator, rasterizer, prompt. Record "reused" or "rebuilt" in impl-log. Never install anything into the repo. If you hit proxy or TLS errors, read `/root/.ccr/README.md`.

2. **Model and price: keep the earlier choice.** `claude-opus-5-5` at $4 input / $20 output per MTok, as recorded in `pricing/pricing-notes.md` from the live page. Re-fetch the pricing page only if the notes file is missing. If a re-fetch shows a different price, use the live one and record it.

3. **Settings (unchanged from the prepared prompt; record verbatim in result.md › "Settings").** Prompt `spike-v1-svg`: the item(s) only, front view, upright as if worn by an invisible body, no person/face/hands/text/logo/watermark, exact colours, prints, lace/embroidery/sequins, trims, centred, thick white die-cut border. Output exactly one self-contained `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">`: transparent background, vector shapes, inline defs only; no `<image>`, `<text>`, `<script>`, `<foreignObject>`, external refs, event attributes or `@import`. Per-item hints come from Ming's 2026-12-11 list (sets 3 and 10 drawn together; item 8 = red sweatshirt on the right). `max_tokens` 16000, no extended thinking.
   - Pre-flight bound: 10 × (≈2,000 input × $4/M + 16,000 output × $20/M) ≈ 10 × $0.33 = $3.28, plus $0.05 already spent = $3.33 ≤ $5. Proceed.

4. **Hard stop: key check.** Re-run the free Anthropic `/v1/models` call (stdin header). It must return 200 and list `claude-opus-5-5`; otherwise stop, make no paid call, and report the status and message (no headers). The Gemini-first hard stop is removed: no Gemini call is made at all.

5. **Self-checks and dry run** (Tests to write). All must pass.

6. **Claude item 1 alone, then inspect.** Run `run.py --provider claude --item 1` as its own command.
   - Check the ledger (status, usage, stop_reason, cost).
   - Run validation and rasterization, then view `stickers/claude/1.png` with the Read tool to confirm the pipeline works end to end.
   - A parser, extractor or rasterizer bug is fixed by re-parsing `raw/claude/1.json`, never by resending.
   - A 401/403 or other auth/billing error: stop and report with no further calls. Any other 4xx that never reached generation follows the one-resend rule in step 8.
   - If item 1's actual cost would put the 10-call projection over $5, stop and report.

7. **Claude items 2–10**, one per command, sequential, ledger checked after each. Exactly 10 paid calls in total, plus at most the logged validation-only resends.

8. **Failure rules.** Content refusal, missing SVG, `stop_reason: max_tokens`, or a hard validation reject → "not recognizable", with no resend. The item still appears on the blind sheet as a placeholder card "(no sticker produced)", so there are always 10 entries.
   - The idempotency guard stays: if `raw/claude/{n}.json` or the sticker exists, the script refuses to send. A timeout (curl `--max-time 600`) leaves a raw file, so the call is never resent automatically.
   - At most one manual resend per call, and only for a 4xx request-validation error that never reached generation (no charge). Log it as a "validation-only resend".
   - **$5 stop:** if the cumulative computed cost (including the ~$0.05 from 2026-12-08) would pass $5, stop and report.

9. **Measurements.** Per sticker:
   - SVG bytes, raw and gzip.
   - 512 PNG raster bytes.
   - Corner-alpha transparency check (clean yes/no).
   - Soft flags: `<text>`, a viewBox other than 512, an opaque full-canvas shape.
   - Element count, a rough complexity note for F-708.

10. **Blind sheet.**
   - `blind/index.html` is self-contained. It embeds the 10 rasterized PNGs (not inline SVG) as base64, shuffled under codes S01–S10 with a random seed stored only in `blind/key.json`.
   - Each sticker is shown on a checkerboard and on a dark background with only the item text name.
   - Ming answers "Is this recognizably my item?" yes/no, with an optional note. An Export button produces a JSON/CSV string to paste back.
   - No source photos, model names or revealing file names; no network requests.
   - Write `work/tickets/F-705/blind-sheet.md` (codes, item names, empty columns) and the result.md skeleton.
   - With one provider, blinding means the source photo is out of view (OQ-8). The shuffle stops the sheet order from matching the order of the photos Ming sent.

11. **End of phase 1.**
   - Append to impl-log: the new attempt section (previous attempt stopped at the Gemini 429 with Claude untouched; files reused or rebuilt; calls; spend; deviations).
   - Commit only `blind-sheet.md`, the result.md skeleton and impl-log.
   - Hand back with the absolute path `/tmp/claude-0/s/453437385070/scratchpad/f705/blind/index.html`. The orchestrator delivers it through SendUserFile, and the ticket waits for Ming's scores.

### Phase 2: after Ming's scores (new implementer attempt; not a rework)

12. Parse Ming's export, fill in `blind-sheet.md`, unblind with `key.json` (key table in result.md). Composite (OQ-9, non-gating): `composite/composite.html` with an inline SVG preset silhouette, layering Claude stickers main → outer where sensible (e.g. item 8 over item 4; item 2 over item 1; sets 3 and 10 alone). Write one paragraph on fit and alignment.

13. **Complete `result.md`** with the consult checklist, adjusted for Claude SVG only:
   - pricing URL, date and row;
   - per-call tokens, cost and latency;
   - average and pessimistic cost per sticker vs D53 ~$0.04, plus the cheapest-model reference cost;
   - model id, endpoint and full settings;
   - the verbatim prompt `spike-v1-svg`;
   - the input rule and per-item input size next to each score (low-resolution note: 132–292 px inputs);
   - the SVG/raster bytes table and a recommended stored form and size (left to F-708.2);
   - transparency (native SVG), with failure cases;
   - **the F-708.4 consequence:** planned serving accepts PNG/WebP magic bytes and no SVG. Adopting Claude SVG needs either raster conversion (in the browser before upload, or a new server dependency, which is Ming's decision under D48) or a new decision on serving sanitised SVG;
   - the score table and total;
   - refusals and rejected or truncated SVGs;
   - gate X/10 → PASS (≥ 8, F-708/F-709) or FAIL (F-710);
   - the recommendation (Claude SVG, or fail → F-710);
   - the "Gemini not run" section (free tier, 429 limit 0 on all image models, Ming's choice, M-56 cancelled; image-generation quality and pricing for Gemini remain untested);
   - the composite note;
   - D54 notes: Anthropic API terms on training as read from the live page; only Ming's 10 items sent, blurred;
   - AC6 confirmation with the AC6 commands and their output summarised.

14. Run the checks, commit, and hand back for review. Leave the scratchpad files uncommitted.

**CLAUDE.md rules:**
- R7: only the ticket folder changes. The feature-list, ticket and decision wording drift goes to follow-ups.
- R3 / secrets: the Claude key exists only in process memory and on curl's stdin. Nothing secret goes on disk, into logs or into chat.
- R1, R2, R4, R5, R6, R9: not applicable (no app code).
- R8: checks green before PASS. No pure logic is added to the repo, so no unit tests are needed.
- D54: no automatic retry, idempotency guard on every paid call, only Ming's 10 items sent, faces and text blurred. No photo goes to the Gemini free tier.

## Specialist input used
`consult-software-architect.md` (2026-12-08, reused; no new consult):
- Adopted:
  - finding 5 (input size next to the score);
  - ledger, skip-if-exists guard, raw saved before parsing, long timeout, no retry;
  - input preparation and the shared prompt wording;
  - blind page with a separate key.json, and blind-sheet.md without images;
  - composite;
  - result.md checklist;
  - "Sticker scoring includes transparency damage".
- Adjusted:
  - finding 1: the budget model rule is replaced by the caller's "most capable unless clearly out of budget", which gives `claude-opus-5-5`. The cost gap to D53 is recorded, not enforced.
  - transparency options: SVG is native, so (b) and (c) are noted as not needed.
  - blind codes: S01–S10, one provider.
  - delivery: via SendUserFile (Ming answer 1).
- Rejected:
  - findings 2, 4, 6, 7 (Gemini model choice, 1K output, key colour, paid tier): Gemini is not run (Ming 2026-12-11 later).
  - finding 3 (OpenAI): dropped by D58.

## Assumptions
- Spend is about 10 × $0.10–0.33 on `claude-opus-5-5`, under $3.40 including the earlier $0.05. The $5 stop applies.
- The scratchpad files from the previous attempt are still present (orchestrator says they are reused). Step 1 rebuilds them if not.
- `F705_ANTHROPIC_KEY` is present in the implementer's session.
- Ming's "Claude SVG only" note is authoritative even though `work/decisions.md` does not yet record it. The plan treats AC1's "both" as superseded.
- The implementer may not have SendUserFile, so the orchestrator delivers the HTML file.
- Phase 2 does not count as a rework. The ticket state between the phases is the orchestrator's call.
- Hotspots: none. Only `work/tickets/F-705/` files are written.

## Blocking questions
None.

## Split proposal
None. There are two phases because of Ming's blind scoring; the repo diff is three markdown files.
