## Attempt 1 (phase 1) — 2026-12-08 — STOPPED at call 1

### Steps done
- Live pricing read (Gemini pricing/deprecations/image docs, openai.com/api/pricing). OpenAI developers/platform pages blocked by proxy (403), so OpenAI per-image price per tier is unverified; cost computed from usage x token rates.
- Models chosen: Gemini `gemini-nano-banana-2.1` ($0.0336 per 1K image, 1120 tokens, $30/1M image output); OpenAI `gpt-image-2.6-flare`, quality medium, 1024x1024 (image tokens $8 in / $30 out per 1M).
- Free list calls: Gemini GET /v1beta/models 200 (model listed with generateContent); OpenAI GET /v1/models 200 (model listed).
- 10 prepared copies made (faces and watermarks blurred, no upscale, JPEG q85) and viewed.
- Dry-run of run.py checked for both providers.

### Calls (1 paid call; stopped)
- Gemini item 1: HTTP 429 in 0.3 s: "You exceeded your current quota ... generate_content_free_tier_requests, limit: 0, model: gemini-nano-banana-2.1 ... Free Tier". Never reached generation, no charge. The key's project is on the free tier, which has no image generation, contradicting Ming's answer 3 (billing enabled). Not resent (no retry).
- OpenAI item 1: HTTP 200, 9.4 s, usage input 821 (704 image + 117 text), output 1449 image tokens. Cost = 704x$8/1M + 117x$5/1M + 1449x$30/1M = $0.0497 (above the ~$0.04 budget; the page rate card does not give a per-image price). Output 1024x1024 RGBA, native alpha present (alpha 0..254), 1,241,059 bytes.
- Order slip: Gemini 429 and OpenAI item 1 ran in the same command, so OpenAI item 1 was sent before the Gemini failure was known. No other call made; OpenAI items 2-10 and Gemini items 2-10 NOT run.

### Total estimated spend: about $0.05

### Files touched
| File | Required because |
|---|---|
| work/tickets/F-705/impl-log.md | Workflow log |

blind-sheet.md and result.md skeleton not written: no blind sheet exists because the run stopped.

### Tests added / changed
- None (throwaway spike).

### Checks (actual output summary)
- Not run (markdown-only change).

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- Ming: enable billing on the Gemini project (link a billing account to it) or provide a key from a paid project; re-run phase 1 afterwards.
- Decide whether OpenAI quality medium at about $0.05 per sticker is acceptable (budget ~$0.04) or use quality low.
- Scratchpad (not committed): pricing/, prepared/, spike/run.py, ledger.jsonl, raw/openai/1.json, stickers/openai/1.png. raw/gemini/1.json is the 429 body and must be deleted before a Gemini item 1 resend.

### Scope self-check
- Could the diff be smaller? no
- Diff size: +1 file (this log)

## Attempt 1 (phase 1, re-plan D58) — 2026-12-11 — STOPPED at hard stop 2 (Gemini 429, free tier)

### Steps done
- Scratchpad set up (`/tmp/claude-0/s/453437385070/scratchpad/f705/`), cairosvg in a scratchpad venv (no repo change). Playwright not used.
- Pricing: Anthropic pages (docs.claude.com pricing, models overview, vision) read live today. Claude Fable 5.2 is the most capable ($8 in / $40 out per MTok); estimate for 6,000 output tokens is about $0.26 per sticker, above the $0.25 threshold, so the next model down was chosen: `claude-opus-5-5` ($4 in / $20 out per MTok, adaptive thinking, max output 128K). `max_tokens` 16000; pre-flight worst case about $3.7 including attempt 1's $0.05 (under $5).
- Gemini pricing/models/deprecations/image-generation pages: `ai.google.dev` is blocked by the agent proxy (HTTP 403), so today's Gemini price is unverified. Model `gemini-nano-banana-2.1` is listed in the free `/v1beta/models` call with `generateContent`. Last verified price (attempt 1, 2026-12-08) $0.0336 per 1K image; pessimistic $0.04 used.
- Free list calls: Gemini 200 (model listed), Anthropic `/v1/models` 200 (`claude-opus-5-5` listed). No key value or header printed or written.
- 10 prepared inputs (faces, text and logos blurred; item 8 cropped to the girl on the right; no upscale; JPEG q85) written and viewed.
- `svgcheck.py --self-test` OK (13 reject, 3 pass cases); rasterizer renders the valid fixture with four corners alpha 0; `--dry-run` item 1 both providers OK (key redacted).

### Calls (1 paid-endpoint call, no charge)
- Gemini item 1 (alone, hard stop 2): HTTP 429 RESOURCE_EXHAUSTED in 0.1 s: "Quota exceeded for metric ... generate_content_free_tier_requests, limit: 0, model: gemini-nano-banana-2.1 ... Free Tier". Never reached generation, no charge. The Gemini key's project is still on the free tier (same as attempt 1). Not resent. No Claude call made; Gemini items 2-10 not run.

### Total estimated spend this attempt: $0.00 (cumulative with attempt 1: about $0.05)

### Files touched
| File | Required because |
|---|---|
| work/tickets/F-705/impl-log.md | Workflow log |

`blind-sheet.md`, `result.md` skeleton and `blind/index.html` not produced: the run stopped before any sticker exists.

### Tests added / changed
- None in the repo (throwaway spike).

### Checks (actual output summary)
- Not run (markdown-only change).

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- Ming: enable billing on the Gemini project, or give a key from a paid project (second time the free tier answered). A paid 200 is needed before resuming.
- Proxy blocks `ai.google.dev`; Gemini price stays unverified unless Ming allows the host or pastes the pricing row.
- Resume plan (scratchpad ready): delete `raw/gemini/1.json` (the 429 body), then run Gemini item 1 alone; then Gemini 2-10, Claude 1-10 (model `claude-opus-5-5`), then build the blind sheet.
- Feature-list F-705 wording still says OpenAI (D58 supersedes).

### Scope self-check
- Could the diff be smaller? no
- Diff size: +1 section in this log

### Continuation (plan amended: Claude SVG only, Ming 2026-12-11 later)
The section above stopped at the Gemini 429 (free tier, no image quota). Ming then chose Claude SVG only, so no Gemini call was made after that. Scratchpad prep, spike and pricing files were reused unchanged.

- Key check: Anthropic `/v1/models` 200, `claude-opus-5-5` listed. `svgcheck.py --self-test` OK; item 1 dry-run OK.
- Claude item 1 alone: HTTP 200, valid SVG, rasterized (corner alpha 0), viewed; then items 2-10 one per command. All 10: HTTP 200, `stop_reason: end_turn`, validation ok, no soft flags, no resend, no retry.
- Paid calls: 10 (all Claude). Spend: $0.3039 (per call $0.019-$0.042). Cumulative with the 2026-12-08 OpenAI call: about $0.35, well under the $5 stop.
- Built `blind/index.html` (10 PNGs embedded, shuffled S01-S10, no network requests, no model names; key in `blind/key.json`), `blind-sheet.md`, and the `result.md` skeleton.
- Files touched (this continuation): `work/tickets/F-705/blind-sheet.md`, `work/tickets/F-705/result.md`, this log. Out-of-plan files: none. Checks not run (markdown only). Nothing committed.
- Follow-ups: stickers show no white die-cut border (prompt asked for one); feature-list/D58/ticket wording still names Gemini/OpenAI; Ming records the Claude-only amendment.

#### Phase 1 continuation 2: redraw with prompt spike-v1 (Ming 2026-12-11 "after phase 1")
Ming found the v0 stickers "chưa đẹp" (wrong shape/details; border and layout) and chose one redraw of all 10 with a better prompt, same model `claude-opus-5-5`.

- v0 preserved in the scratchpad: `stickers/claude-v0/`, `raw/claude-v0/`, `blind-v0/` (also `spike/prompts-v0.py`). v1 went to fresh `stickers/claude/`, `raw/claude/`, `blind/`, so the skip-if-exists guard applied.
- Prompt `spike-v1` (verbatim in `result.md`): short plain-text analysis preamble before the `<svg>` (silhouette, proportions, closures, pattern); faithful flat-lay front view with `<pattern>` fills and shading; garment centred at about 80-85% of the canvas; one white die-cut outline built from a union silhouette path stroked 18 px white (about 9 px visible) behind the garment, optional offset 15% black shadow copy (no filters, since the rasterizer ignores blur); sets in one shared outline. Same validator rules. `max_tokens` lowered 16000 to 12000 (worst case 10 x about $0.25 kept far under the $5 stop). The extractor already takes the `<svg>...</svg>` span, so the preamble needs no code change.
- Item 1 run alone, viewed next to v0 and the photo: border and layout fixed, shape still a little more mermaid-like than the photo's A-line; judged not clearly wrong, prompt not changed, item 1 not redrawn. Items 2-10 one command each (items 5-10 ran in a background loop and finished). All 10: HTTP 200, `stop_reason: end_turn`, validation ok, corner alpha 0, no retry, no resend.
- Paid calls this run: 10. Spend this run $0.7906 (per call $0.0604-$0.1177; average $0.079, about 2.6x v0). Cumulative about $1.14 (0.05 OpenAI + 0.3039 v0 + 0.7906 v1), under the $5 stop.
- Observation: although no extended thinking was requested, the model reported adaptive thinking tokens (563 on item 1; about 7.9k across the ten), which is part of the higher cost.
- Built `compare-v1.png` (scratchpad, v0 above v1 per item), rebuilt `blind/index.html` + `blind/key.json` from v1 (new shuffle, S01-S10; no network requests, key outside the page). Rewrote `blind-sheet.md` (new code to item names, empty answers) and updated `result.md` (both prompts verbatim, v1 calls table plus v0 table, v1 is the scored set, v0 a note).
- Files touched: `work/tickets/F-705/blind-sheet.md`, `result.md`, this log. Out-of-plan files: none. Checks not run (markdown only). Nothing committed. No key or header printed or written.
- Correction to the earlier follow-up: v0 sticker 1 did have a border; the v0 border width and shape varied between items.
- Follow-ups: v1 weaknesses (see report): item 9 drawn sleeveless/pinafore instead of short-sleeved; item 10 T-shirt small; item 1 skirt mermaid-like; item 6 loses the cape-sleeve shape.

#### Extra demo (Ming, 2026-12-11 after v1): 5 items from a screenshot, not scored
- Cropped 5 photos from `inputs-extra/screenshot.png` into `prepared-extra/E1..E5.jpg` (inside the card border, pill cut off, faces blurred; viewed; E5 blur redone after the first box missed the face). Ran `spike/run_extra.py` (copy of `run.py` with extra paths and hints; same model, prompt `spike-v1`, `max_tokens` 12000), one call per item, no retry; outputs in `stickers/extra/`, `raw/extra/`, ledger entries tagged `extra`. Not on the blind sheet or in the gate.
- Paid calls 5, spend $0.4255 ($0.058-$0.105 each); cumulative about $1.57. Per-item notes are in `result.md` "Extra demo". Weakest: E3 sheer cardigan (loses translucency and sleeve drape). Sheet: `extra-sheet.png` (scratchpad). Files touched: `result.md`, this log. Nothing committed.

#### Composite (OQ-9), no paid calls
Built `composite/composite.html` and `composite.png` in the scratchpad (headless Chrome, 2x; avatar with fixed anchors; 5 outfits, variants (a) with border and (b) with the first two SVG elements, shadow and white outline, removed). Findings are in `result.md` "Composite (OQ-9)": borders removable (first two elements), scale and sets and sheer outerwear are the main breaks. Files touched: `result.md`, this log. Nothing committed.

### Phase 2 (close without scoring; Ming 2026-12-11)
- No paid call by me. The orchestrator made 4 OpenAI try-on calls (`gpt-image-2.6-flare`); I read their usage from `tryon/*.json` and recorded settings, prompts, usage, cost (2026-12-08 rates, unverified today: about $0.172 total) and observations in `result.md`. The per-call garment instructions for A/B/C were not saved as files, so only the shared style block is verbatim; noted in result.md.
- `result.md` rewritten into a final report: summary/decision (OpenAI 3D try-on, Ming's choice; gate not applied; no scores), Claude SVG v0/v1 (unscored), extra demo, composite, try-on, Gemini not run, spend about $1.75, F-708/F-709/F-710 and size limits, D54 note, "Needs Ming". `blind-sheet.md` marked not scored.
- AC6: `git diff --name-only origin/main...HEAD` lists only `work/ming-todo.md` and files under `work/tickets/F-705/` (blind-sheet, consult, impl-log, plan, result, ticket); nothing under `server/`, `src/`, `db/`, no package or lockfile change, no binaries. Secret grep (`sk-`, `sk-ant-`, `AIza`, `x-api-key:`, `x-goog-api-key:`, `Authorization: Bearer`) over the branch diff and working tree: only two hits, both in `plan.md` prose that names the header (no values).
- Repo checks (after `pnpm install --frozen-lockfile`, exit 0): `pnpm format:check` exit 0 ("All matched files use the correct format", 407 files); `pnpm typecheck` exit 0; `pnpm test` exit 0 (vitest 5.1.0); `pnpm build` exit 0 ("built in 399ms").
- Files touched in phase 2: `result.md`, `blind-sheet.md`, this log. Out-of-plan files: none. Nothing committed.
