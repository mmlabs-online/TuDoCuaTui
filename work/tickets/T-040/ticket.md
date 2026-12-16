# T-040: Draw accessories in try-on renders

| Field | Value |
|---|---|
| State | DONE |
| Priority | P2 |
| Size | S |
| Areas | data, security, ui |
| Gate | plan-approval |
| Depends on | BUG-019 |
| Needs Ming | M-83 (after merge, before deploy) |
| Attempts | 1 |
| Created | 2026-12-14 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/170 |

## Goal
Users want to see the bag, scarf or other accessory of an outfit on the character. Today accessories are left out and shown as "Không hiển thị". Draw them from their own photo, as D64 now allows.

## Scope reference
D64 (amends D59 and OQ-20), D59(4) (cache key and style version), OQ-22 (stale renders), D53 (spend ceiling). Ming asked for this in BUG-019 on 2026-12-14 ("Túi cũng đang vẽ sai"; "Vẽ mọi phụ kiện").

## Scope
- `planGarments` (`server/ai/renderPlan.js`): an `accessory` item with a primary photo becomes a garment, at most 5 garments in total. It is no longer listed in `notShown`. Items without a photo still are.
- Prompt (`server/ai/openai.js`): label the accessory image by category ("an accessory such as a bag, scarf, hat or jewellery: draw only that piece from this image"). This uses the per-category labels from BUG-019. `MAX_GARMENTS` goes from 4 to 5. Bump `RENDER_STYLE_VERSION`.
- Spend: raise the `outfit_render` image-input ceiling (`server/ai/spendPrices.js`) to cover 1 reference plus 5 garments, and keep the ceiling test in step.
- Client: the try-on panel and consent text must not claim accessories are left out, if they do today. Check `src/features/outfits/copy.ts`.

## Out of scope
- More than one accessory per outfit (the outfit rules allow one).
- Changing the render credit price.
- Cropping or segmenting photos.

## Acceptance criteria
- [ ] An outfit [top, bottom, shoes, accessory] sends 4 garment photos plus the reference, and `notShown` is empty.
- [ ] An outfit [top, bottom, outer, shoes, accessory] sends 5 garment photos, and none is dropped.
- [ ] An accessory with no primary photo is still listed in `notShown`.
- [ ] The prompt names the accessory image by category and says to draw only that piece (test). No item name is in the prompt.
- [ ] `RENDER_STYLE_VERSION` is bumped. Older renders are stale, and the cache key changes (tests).
- [ ] The spend ceiling covers 5 garments, and the reservation test passes.
- [ ] All checks pass, including DB tests. Manual check by Ming after deploy: the outfit from BUG-019 shows the grey striped tote.

## Technical notes
- Files: `server/ai/renderPlan.js`, `server/ai/openai.js`, `server/ai/spendPrices.js`, `src/features/outfits/copy.ts`, `TryOnPanel.tsx` (maybe), and their tests.
- Hotspot: BUG-019 edits the same prompt and slot code. Land BUG-019 first.
- The OpenAI images/edits input-image limit must allow 6 images. Confirm in the plan from the adapter or the docs.

## Test plan
- Unit: `planGarments` combinations, prompt labels, style version, spend ceiling.
- Manual: redraw the BUG-019 outfit after deploy.

## Notes / answers from Ming
Waiting for Ming: plan approval (High tier) (M-82)
- Plan approved (2026-12-14): Ming "duyệt plan T-040"; defaults A1–A8 accepted.
- 2026-12-14: "Vẽ mọi phụ kiện" (chosen over keeping accessories out, or drawing bags only). Recorded as D64.

## Handoff

### 2026-12-14 — claude — BLOCKED
- Agent calls: 2 (frontend-developer×1 default 27k; planner×1 default 121k; in/out split not reported)
- Done: frontend consult saved (no client change needed); plan.md READY. The plan found two limits the ticket missed: the DB check `tryon_renders.photo_ids` 1–4 (new migration) and `checkRenderMeta` max 4.
- In progress / next: Ming approves plan.md and confirms A1–A8 (M-82), then `/run T-040` resumes at IMPLEMENT.
- Gotchas: 6 input images for the render model not confirmed in the repo (A3, Ming check before release); the new migration needs Ming's apply step before deploy; board on `main` not updated.

### 2026-12-14 — claude — DONE
- Agent calls: 3 (implementer×1 default 75k; reviewer×1 default 66k; security-ai-generated-code-auditor×1 default 61k; in/out split not reported)
- Done: accessory category + label, new base prompt, 5 garments, migration widening photo_ids to 1..5, ceilings 12,000/1,500, style version 3; review PASS attempt 1 (3524/3525 with DB, the 1 is the known TryOnPanel flake); security PASS; PR https://github.com/mmlabs-online/TuDoCuaTui/pull/170.
- In progress / next: Ming merges; M-83 (confirm 6 images, apply migration before deploy, redraw the BUG-019 outfit, check cost).
- Gotchas: deploying before the migration makes 5-photo renders fail before any provider spend; board on `main` not updated.
