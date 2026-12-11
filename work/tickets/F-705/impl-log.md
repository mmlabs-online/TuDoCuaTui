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
