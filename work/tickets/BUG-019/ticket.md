# BUG-019: Try-on render draws clothes from the wrong photo and adds pieces that are not in the outfit

| Field | Value |
|---|---|
| Type | bug |
| State | DONE |
| Severity | S2 |
| Priority | P1 |
| Size | S |
| Areas | data, security |
| Gate | plan-approval |
| Found in | production (version unknown), 2026-12-14 |
| Introduced in | dc08f23 (#133, F-711.1 + F-711.2: OpenAI image-edits adapter and render prompt) |
| Depends on | — |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-14 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/169 |

## Report
Ming, 2026-12-14: "ở case này, Vẽ lên character đang sai. Áo phải lấy từ Item áo, quần lấy từ item quần và Túi cũng đang vẽ sai. Lưu ý, nếu item đó được mark là áo thì chỉ lấy áo lúc vẽ và tương tự với các loại khác, ignore các item khác trong ảnh."

Screenshot (described, not committed):
- The outfit has four items:
  - "Áo thun mỏng k…" (Áo): the photo shows a person on a beach in a light yellow top.
  - "váy chữ A nâu" (Quần/váy): the photo shows a cream knit top with a brown A-line skirt, plus several skirts on hangers.
  - "Giày Cao Gót 7…" (Giày/dép): cream heels.
  - "Túi tote kẻ sọc x…" (Phụ kiện): a grey striped tote.
- The render shows the character in a cream collared long-sleeve top (taken from the skirt's photo, not the yellow top), the brown skirt and cream heels (correct), and a beige shoulder bag. That bag is not the grey striped tote. Accessories are never sent, so the model invented it.

## Environment
- Production, try-on render (OpenAI images/edits, `RENDER_STYLE_VERSION` 1); browser unknown.

## Steps to reproduce
1. Use an outfit whose bottom item's photo also shows a top (e.g. a styled photo of a skirt with a top), plus a top item whose photo shows a person.
2. Tap "Vẽ lên nhân vật".
3. The character wears the top from the bottom's photo instead of the top item. A bag or other piece that is not in the outfit may appear.

## Expected
- From each garment photo, only the piece of that item's category is drawn:
  - a top item → only its top;
  - a bottom item → only its bottom;
  - likewise for dress, set, áo dài, outer and shoes.
- Everything else in a photo is ignored: other clothes, people, bags, background.
- Nothing that is not one of the sent garments is added (no invented bag or accessory).

## Actual
- Every main piece is labelled the same way, so the model mixes pieces across photos and takes the more visible top. It also adds a bag that is not in the outfit.

## Root cause
**Confirmed** from the code. The prompt was not run against the live model, which costs credits.
- `server/ai/openai.js:59-63`: `SLOT_LABELS.main` is "a main clothing piece (top, bottom, dress or similar)" for every main item. A top photo and a bottom photo get the same label. The prompt never says which single piece to take from each image.
- `server/ai/renderPlan.js:84-92`: `SLOT_OF` collapses top, bottom, dress, set and ao_dai into `main` before the prompt is built, so the category is lost.
- `server/ai/openai.js:66-70`: `RENDER_PROMPT_BASE` says "Use only the garments" and "Show every garment". It does not say to ignore other clothes in a photo, or to add nothing that is not shown.

## Scope
- Keep the item's category per garment. The prompt names each image's piece by category, using fixed English labels per category and never the item name, which is user text:
  - Image 3 shows a skirt or trousers (bottom): draw only that piece from it.
  - Ignore any other clothing, person, bag or accessory in that photo.
- Add "do not add any garment, bag or accessory that is not in the images" to the base prompt.
- Bump `RENDER_STYLE_VERSION`, so existing renders show as stale (OQ-22) and a redraw uses the new prompt.

## Out of scope
- Drawing accessories: T-040 (D64).
- Cropping or segmenting garment photos.

## Acceptance criteria
- [ ] A regression test reproduces the bug: for garments [top, bottom, shoes], `buildRenderPrompt` names a top for image 2 and a bottom for image 3, and says to draw only that piece from each. It fails on `main`, where both are "a main clothing piece", and passes after. Name: `openai.test.ts` "names each garment by its category".
- [ ] The prompt says to ignore other clothes, people, bags and accessories in garment photos, and to add nothing that is not in the images.
- [ ] No item name or other user text appears in the prompt (test).
- [ ] `RENDER_STYLE_VERSION` is bumped. A render drawn under version 1 is reported stale, and the cache key changes (tests).
- [ ] All checks pass, including DB tests.
- [ ] Manual (Ming, after deploy): redraw the outfit from the report. The top comes from the "Áo thun" item, the skirt from "váy chữ A nâu", and no invented bag appears.

## Technical notes
- Files:
  - `server/ai/openai.js`: `SLOT_LABELS`, `RENDER_PROMPT_BASE`, `buildRenderPrompt`, `RENDER_STYLE_VERSION`.
  - `server/ai/renderPlan.js`: `SLOT_OF`, `planGarments`, which should carry the category.
  - Their tests, plus `renderRoute.db.test.ts` if the slot shape changes.
- The slot type `"main" | "outer" | "shoes"` is used in several places. The plan should decide between keeping the slot and adding a `category`, or replacing the slot.
- Model quality: a prompt can only reduce the mix-up, not guarantee it. A photo that shows several pieces may still confuse the model, so the manual check stays Ming's.
- Test level: unit (Vitest). No live render in CI.

## Notes / answers from Ming
Waiting for Ming: plan approval (High tier) (M-81)
- Plan approved (2026-12-14): Ming "duyệt plan BUG-019"; defaults A1–A7 accepted.
- 2026-12-14: Ming says the bag is also drawn wrong. Under D59(2)/OQ-20 the bag is never sent, so the drawn bag is invented. This ticket stops the model from adding it. Drawing the real tote would change D59 (accessories in renders, the 4-photo cap), so it needs a decision.
- 2026-12-14: Ming chose "Vẽ mọi phụ kiện" (D64). Handled in T-040, after this bug.

## Handoff
- 2026-12-14 — claude — recorded; record PR https://github.com/mmlabs-online/TuDoCuaTui/pull/167

### 2026-12-14 — claude — BLOCKED
- Agent calls: 1 (planner×1 default; tokens not reported in hand-back; no consult: Areas data, security have no consult row)
- Done: plan.md written, Status READY (category per garment instead of slot, per-image labels, ignore/add-nothing base prompt, `RENDER_STYLE_VERSION` 2; regression test first).
- In progress / next: Ming approves plan.md and confirms A1–A7 (M-81), then `/run BUG-019` resumes at IMPLEMENT.
- Gotchas: the longest prompt is about 930 bytes against the 1,000-token text ceiling; T-040's extra accessory line will need the ceiling raised (D64); board on `main` not updated.

### 2026-12-14 — claude — DONE
- Agent calls: 3 (implementer×1 default 60k; reviewer×1 default 61k; security-ai-generated-code-auditor×1 default 52k; in/out split not reported)
- Done: category per garment, per-image labels, ignore/add-nothing base prompt, `RENDER_STYLE_VERSION` 2; review PASS attempt 1 (regression fails on main; 3514/3515 with DB, the 1 is the known TryOnPanel flake); security PASS; PR https://github.com/mmlabs-online/TuDoCuaTui/pull/169.
- In progress / next: Ming merges; after deploy, redraw the reported outfit. Then T-040 (raise the render text ceiling with the accessory line).
- Gotchas: longest prompt ~922 of 1,000 text tokens; board on `main` not updated.
