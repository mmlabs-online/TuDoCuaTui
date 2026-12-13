# F-712.3: Dominant colour picker for outfit suggestions

| Field | Value |
|---|---|
| State | DONE |
| Priority | P1 |
| Size | M |
| Areas | ui, ux, data, security |
| Gate | plan-approval |
| Depends on | F-712.2 |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-13 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/155 |

## Goal
Users can pick up to 3 dominant colours, and the suggested outfits try to feature them.

## Scope reference
- `docs/feature-list.md` F-712 (F-712.3).
- `work/decisions.md` D62 (7).

## Scope
- Colour chips next to the occasion picker in the outfits modal; 0–3 selectable; default none ("Tự do").
  Only colours present on active outfit-category items are shown; "Hoạ tiết" is not offered.
- Fixed colour ids only (`COLOR_TO_DB`), no free text. The suggest body gains optional `colors` (1–3 known ids,
  deduped); anything else is 400.
- "Try to include" (soft): the prompt asks that each outfit feature a selected colour in a main piece, preferring
  outfits with more of the selected colours; if none fits, return the best outfits anyway and say so in the reason.
  The server never drops an outfit for missing a colour.
- `candidatePool`: items in a selected colour first, still mixed with neutrals and other colours.
- Same-day cache key includes the sorted colour list.
- Rule-based suggestions apply the same soft preference.

## Out of scope
- Colour tone presets (trung tính, pastel, nổi bật…): not chosen (D62).
- Free-text colours.

## Acceptance criteria
- [ ] The picker shows only colours present in the active wardrobe, allows at most 3, excludes "Hoạ tiết", works at 390px and in dark mode.
- [ ] The server accepts 0–3 known colour ids and rejects unknown ids, more than 3, or non-arrays with 400.
- [ ] The prompt names the selected colours as a soft preference; no user text reaches the prompt.
- [ ] Two requests that differ only in colours do not share a cache entry; the same colours in another order do.
- [ ] With a selected colour, pooled candidates in that colour come before others of the same role.
- [ ] Checks green.

## Technical notes
- Files: `src/features/outfits/OutfitsModal.tsx`, `src/features/outfits/copy.ts`, `src/features/outfits/suggest.ts`,
  `src/data/aiOutfits.ts`, `server/ai/outfitSuggest.js`, `server/ai/suggestCache.js`, `src/constants/`, tests.
- Server colour ids must match `COLOR_TO_DB` (parity test).
- Hotspot: `OutfitsModal.tsx` (also edited by F-711.6.x).

## Test plan
- Unit: body parsing, prompt text, cache key, pool ordering, picker limits.
- Manual: pick Navy + Trắng, run a suggestion, check outfits and reasons at 390px, dark mode.

## Notes / answers from Ming
Waiting for Ming: plan approval (High tier)
- Plan approved (2026-12-13): Ming "duyệt plan F-712.3"; defaults A1–A15 accepted.
- 2026-12-13 (brainstorm): "màu chủ đạo"; "cố gắng có"; multi-select "có"; max 3 "oke".

## Handoff

### 2026-12-13 — claude — BLOCKED
- Agent calls: 3 (frontend-developer×1 default 45k; ux-architect×1 default 34k; planner×1 default 103k; in/out split not reported)
- Done: both consults saved; plan.md written, Status READY.
- In progress / next: Ming approves plan.md and confirms A1–A15 (M-76), then `/run F-712.3` resumes at IMPLEMENT.
- Gotchas: new prompt line must stay inside the worst-case ceiling test; board on `main` not updated.

### 2026-12-13 — claude — DONE
- Agent calls: 3 (implementer×1 default 109k; reviewer×1 default 100k; security-ai-generated-code-auditor×1 default 62k; in/out split not reported)
- Done: implemented per plan; review PASS on attempt 1 (checks green, DB tests 3193/3193 with Postgres 16, 390px light/dark visual check); security PASS; PR https://github.com/mmlabs-online/TuDoCuaTui/pull/155.
- In progress / next: Ming reviews and merges PR 155; after merge, a live run with Navy + Trắng (repeat and reordered pair must be cache hits) and a 390px light/dark look.
- Gotchas: Đen swatch is weak in dark mode (cosmetic follow-up); board on `main` not updated (session pushes only to its own branch).
