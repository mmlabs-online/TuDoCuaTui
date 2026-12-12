# F-711.2: OpenAI image-edits adapter

| Field | Value |
|---|---|
| State | IN_PROGRESS |
| Priority | P1 |
| Size | M |
| Areas | security, architecture |
| Gate | plan-approval |
| Depends on | — |
| Needs Ming | M-57, M-61 |
| Attempts | 0 |
| Created | 2026-12-12 |
| Claimed by | claude@2026-12-12T15:00:00Z |
| PR | — |

## Goal
Call OpenAI `gpt-image-2.6-flare` `/v1/images/edits` once per request with the character reference and garment photos, and return a compressed image within a size bound.

## Scope reference
`docs/feature-list.md` E7 → "AI stylist (F-705 to F-711)" overview and F-711 (split F-711.2); OQ-17 to OQ-22 (answered with defaults by Ming 2026-12-12). Draft decision replacing D58: `work/tickets/F-705/draft-decision-M57.md` (becomes binding once Ming records it, M-57). Applies: D32 (RLS), D48 (no server image dependency), D52 (shared key), D53 (credits, cap, price table), D54/D56 (AI data handling and notice). Evidence: `work/tickets/F-705/result.md`, `security-review.md`.

## Scope
- Server adapter for `/v1/images/edits` (multipart, Node built-ins, pinned host, no redirects), 1024×1536, quality medium, compressed output (WebP or JPEG) requested from the provider; no server re-encode (D48).
- Separate response cap sized for base64 images (the existing 64 KB cap does not fit); decode, magic-byte and dimension checks.
- Generalise the paid-call runner so a kind can use a provider/model other than the shared text model; add the `outfit_render` kind (13 credits, OQ-17) and a priced OpenAI row in the F-706.2 price table (multi-image input ceiling: 1 reference + up to 4 garments, OQ-20).
- Map provider errors through the existing error mapping; no automatic retry.

## Out of scope
- Cache, credits flow and route (F-711.4); storage (F-711.1); the character reference itself (F-711.3).
- Setting the OpenAI shared key or the live price (Ming).

## Acceptance criteria
- [ ] One adapter call makes exactly one provider request; no retry on any error (test with a mocked fetch).
- [ ] The outgoing request contains only the reference image, ≤ 4 garment images within the plan's size cap, and the fixed prompt; no user free text (test).
- [ ] Responses above the image cap or with wrong magic bytes/dimensions are rejected without storing anything (test).
- [ ] Existing text kinds (`photo_fill`, `suggest`) behave exactly as before (regression tests).
- [ ] An unpriced model is refused before any call (D53); the new price row is pessimistic for 1 + 4 input images.

## Technical notes
- High path: `server/**` → plan approval.
- Check on the live OpenAI docs whether this model supports WebP/JPEG output and an idempotency header; if WebP/JPEG is not supported, stop and ask Ming (PNG ~1.7 MB conflicts with the size bound).
- `server/ai/openai.js` exists: the plan checks what it covers before adding a new file.
- No user photo reaches OpenAI until Ming meets the F-711 preconditions (terms and retention checked, console cap, live price, M-58). Tickets may merge before that; the OpenAI shared key stays unset.

## Test plan
- Unit: request builder, response parser, error map, price estimate.
- Regression: text kinds unchanged.

## Notes / answers from Ming
Waiting for Ming: plan approval (High tier) — M-61.
- 2026-12-12 — Ming: Plan approved (M-61), with defaults A1–A8.

## Handoff
### 2026-12-12 — claude — BLOCKED (plan approval)
- Agent calls: 3 (software-architect×1 ~83k, web-fetch×1 ~10k, planner×1); default models.
- Done: consult saved; OpenAI docs fetch failed (platform.openai.com not allowed in this session). Plan READY: KIND_TARGET runner, adapter in `server/ai/openai.js`, `server/ai/imageHeader.js`, `mapOpenAiError`, price row, `CREDIT_PRICES.outfit_render = 13`, migration `20261212130000_outfit_render_kind.sql` (A2).
- In progress / next: Ming approves the plan and assumptions A1–A8 (M-61); then `/run F-711.2` implements.
- Gotchas: output format (WebP/JPEG) unverified (A1): Ming checks the live docs before setting the OpenAI key. F-711.1 PR #133 is open on the same branch; F-711.2 commits ride on it.
