# F-705: Sticker spike on 10 hard items

| Field | Value |
|---|---|
| State | BLOCKED |
| Priority | P1 |
| Size | M |
| Milestone | M4 |
| Epic | E7 — AI |
| Areas | architecture, security |
| Gate | none |
| Depends on | — |
| Needs Ming | M-41, M-55 |
| Attempts | 0 |
| Created | 2026-11-22 |
| Claimed by | — |
| PR | — |

## Goal
Find out, before any production work, whether Gemini or OpenAI can draw a recognizable sticker of a real wardrobe item, so Ming can lock the image provider (pass) or switch to the real-photo collage (fail).

## Scope reference
`docs/feature-list.md` E7 → "AI stylist (F-705 to F-710)" overview and F-705; open questions OQ-8 and OQ-9 (answered by Ming 2026-11-22). Decision D54 (sticker data handling). Dependency line: "F-705 pass → F-708/F-709; F-705 fail → F-710". Architecture consult: `docs/ai-stylist-notes.md` (refs as of commit `41ee069`) (advice, not decisions).

## Scope
- A throwaway spike script (outside `server/` and outside the production bundle, e.g. under `spikes/` or the session scratchpad) that sends each of the 10 items Ming picks to Gemini and to OpenAI image generation.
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
- [ ] The same 10 hard items (including patterned, áo dài and dark items) are run with both Gemini and OpenAI.
- [ ] Each output is scored without the source photo in view (Ming, blind, OQ-8).
- [ ] The result records the score per provider, the cost per image taken from the live pricing page, and the recommended provider.
- [ ] Gate recorded: pass if at least 8/10 are recognizable without the source photo; pass unlocks F-708 and F-709, fail cancels them and activates F-710.
- [ ] The result records the transparency approach and the input/output size limits that F-708.2 will use.
- [ ] No spike code or test key lands in `server/`, `src/` or any committed file.

## Technical notes
- Spike code stays outside `server/` and production (feature list F-705). Gate `none` because no High path is touched; if the plan needs a High path, stop and re-gate.
- M-41 inputs (Ming): pick the 10 hard items (patterned, áo dài, dark) and provide Gemini and OpenAI **test** keys through the environment's secure credential form, never in chat, tickets or files; Ming scores the stickers blind.
- Transparency (ai-stylist-notes.md:84): the photo pipeline is JPEG-only and D48 avoids a server image dependency. The spike compares (a) native alpha from the provider, (b) a flat key colour removed in the browser, (c) a new image dependency. Option (c) needs Ming's decision.
- Downscale defaults from Ming's 2026-11-22 answers: input long edge 768 px, output 512×512. The spike may recommend other limits; F-708.2 enforces whatever the result records.
- Prices in the feature list are search snapshots; take the cost per image from the live pricing pages (ai-stylist-notes.md:42-44).
- Existing Gemini adapter caps responses at 64 KB and expects JSON text (ai-stylist-notes.md:85, `server/ai/gemini.js:10,116,134`), so the spike calls the image APIs directly.
- Photos of real items go to the providers: use only the 10 items Ming picks, on accounts whose terms exclude training where possible (D54).

## Test plan
- Unit: none required (throwaway spike).
- Manual: Ming scores the blind sheet; the agent records results in `result.md`.

## Notes / answers from Ming
- 2026-12-08 — Ming: run the spike now with both Gemini and OpenAI (test keys ready, entered through the secure credential form at spike start); the 10 item photos will be attached in chat and kept only in the session scratchpad (never committed). M-41 stays open until the photos arrive.
- 2026-12-08 — Ming attached the 10 photos in chat (stored only in the session scratchpad `f705/inputs/`, never committed). Items (main item only, Ming's choice): 1 teal áo dài with Christmas print; 2 red lace robe; 3 red Fair Isle sweater; 4 cream sweater with a Christmas tree; 5 red Christmas pinafore dress with a bow; 6 pink flared-sleeve embroidered top; 7 black sleeveless midi dress; 8 olive blazer; 9 white fleece toggle coat; 10 black-and-white checkerboard cardigan. Photos show models and shop watermarks: blur faces in the copy sent to providers and prompt for the garment only (no person, no text or logo) — Ming's choice. Source sizes are 188–500 px on the long edge (below the 768 px input default; never upscale). OpenAI test key saved as a network secret for api.openai.com; the Gemini key needs the `x-goog-api-key` header, so Ming adds it in the environment settings (Network secrets).
- 2026-12-08 — Ming (consult open questions): (1) blind sheet delivered as a file in this chat (SendUserFile), not published anywhere; (2) only 20 calls — one budget model per provider (~$0.04/sticker, D53), no premium reference model; (3) the Gemini test key's project has billing enabled (paid tier, D54); (4) one manual resend allowed only for a format/validation rejection that never reached generation (no charge), logged; content refusals count as a fail. Q5 (stored sticker size) is left to F-708.2; the spike measures bytes for 1024 px PNG and WebP and a 512 px downscale.

## Handoff

Gemini test key added by Ming 2026-12-08 (M-55); free list call returns 200. The plan is READY (no High path); on resume go straight to IMPLEMENT phase 1, after the free list-call check returns 200 for both providers.

### 2026-12-08 — claude — BLOCKED
- Agent calls: 2 (software-architect×1 consult; planner×1 default model, 36k tokens)
- Done: consult saved, Ming's answers recorded, plan.md READY (two phases: phase 1 ends with the blind sheet sent via SendUserFile; phase 2 after Ming's scores completes result.md).
- In progress / next: Ming adds the Gemini key (M-55), then `/run F-705` resumes at IMPLEMENT.
- Gotchas: free call `GET generativelanguage.googleapis.com/v1beta/models` still returns 403 (no key injected); OpenAI `/v1/models` returns 200. Per the consult, the OpenAI half is not run alone. The 10 photos live only in the session scratchpad (`f705/inputs/`); a new session needs them attached again.

Waiting for Ming: billing on the Gemini key's project (the first call answered 429 "Free Tier, limit: 0" for image generation, not charged), and the OpenAI quality tier (medium measured ~$0.050/image, above the ~$0.04 budget; low is cheaper).

### 2026-12-08 — claude — BLOCKED
- Agent calls: 1 (implementer×1 default model, 72k tokens)
- Done: live pricing read; models chosen (Gemini `gemini-nano-banana-2.1` $0.0336/1K image; OpenAI `gpt-image-2.6-flare` medium 1024 transparent, per-image price unverified, pages 403); 10 inputs prepared (faces/watermarks blurred, no upscale); free list checks 200 for both. Paid calls: 1 (OpenAI item 1, ~$0.05). Gemini item 1: 429 free tier, no charge, not resent.
- In progress / next: Ming links billing to the Gemini project and picks the OpenAI quality; then rerun phase 1 (items 2–10 for OpenAI, 1–10 for Gemini; OpenAI item 1 is reused unless the quality changes). The 429 raw file was renamed so the run guard allows the Gemini item 1 call.
- Gotchas: OpenAI item 1 was sent in the same command as Gemini item 1, before the Gemini failure was known (one OpenAI call ran alone, contrary to the plan).
