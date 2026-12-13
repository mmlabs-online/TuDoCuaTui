# F-712.1: Style-first outfit suggestions (drop wear signals, styling rules, rule check)

| Field | Value |
|---|---|
| State | DONE |
| Priority | P1 |
| Size | M |
| Areas | data, security |
| Gate | plan-approval |
| Depends on | — |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-13 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/147 |

## Goal
Outfit suggestions (AI and rule-based) are chosen only for how well the pieces go together and suit the day, so
users stop getting ugly or unreasonable combinations.

## Scope reference
- `docs/feature-list.md` F-712 (F-712.1); amends F-704 ("stale items first") and the F-707 candidate pool.
- `work/decisions.md` D62 (1), (2).

## Scope
- Remove every wear signal from suggestions: `wearCount` and `daysSinceWorn` are no longer sent to the model; the
  "prefer never worn / long unworn" rule is removed from the prompt.
- `candidatePool` (`src/features/outfits/suggest.ts`): no never-worn / longest-unworn ordering. Order: occasion-tagged
  first, then a seeded shuffle (so "đổi bộ khác" gives other items). Season/weather/occasion eligibility unchanged.
- Rule-based `suggestOutfits`: drop the wear tiers; pair pieces with the colour rules below instead of top[k] + bottom[k].
- Remove the `neverWorn` and `stale` outfit reasons and their UI copy.
- New style-first prompt (`server/ai/outfitSuggest.js`), provider-neutral: harmony and appropriateness are the only
  priority; at most 3 colours with neutrals (đen, trắng, xám, kem, be, nâu, navy) as the base and at most 1 strong
  accent; at most 1 patterned item (`hoatiet`); same formality across pieces; shoes match the occasion; Vietnam
  climate and today's weather; consider about 6 outfits and return the best 3; the Vietnamese reason says why the
  pieces work together.
- Server check in `validateSuggestions`: drop an outfit with 2+ `hoatiet` items or more than 3 non-neutral colours.

## Out of scope
- Provider/model change, candidate cap, credit price (F-712.2).
- Dominant colour picker (F-712.3).
- New item attributes from photos (formality, pattern, style): future work.

## Acceptance criteria
- [ ] The outgoing suggest prompt contains no `wearCount`, `daysSinceWorn` or wear-based instruction (test on the built prompt).
- [ ] `candidatePool` output does not depend on `wearCount` / `lastWorn` (same items with different wear data give the same pool for the same seed).
- [ ] The prompt contains the styling rules listed in Scope.
- [ ] The server drops an outfit with 2+ `hoatiet` items or more than 3 non-neutral colours; valid outfits pass unchanged.
- [ ] Rule-based suggestions never combine 2 `hoatiet` items or more than 3 non-neutral colours when a valid pairing exists.
- [ ] The `neverWorn` / `stale` reasons no longer appear in the UI.
- [ ] Checks green.

## Technical notes
- Files: `server/ai/outfitSuggest.js`, `src/features/outfits/suggest.ts`, `src/features/outfits/copy.ts`, tests beside them.
- The neutral colour list must exist once per tree (TS + server JS) and be kept equal by `server/ai/parity.test.ts`.
- Changing the prompt metadata changes `suggestFingerprint` only if it hashes those fields; check `suggestCache.js` (wear data must stay out of the fingerprint).
- High path (`server/**`): plan approval.

## Test plan
- Unit: prompt builder, `validateSuggestions` rule check, `candidatePool` wear-independence, rule-based colour pairing.
- Manual: open "Hôm nay mặc gì?" and the outfits modal at 390px, dark mode; reasons read naturally.

## Notes / answers from Ming
Waiting for Ming: plan approval (High tier)
- Plan approved (2026-12-13): Ming "duyệt plan F-712.1"; defaults A1–A9 accepted.
- 2026-12-13 (brainstorm): "Ưu tiên phối đồ và hợp lí, ignore hoàn toàn việc mặc nhiều lần hay 1 lần, không quan tâm đồ đã lâu không mặc".

## Handoff

### 2026-12-13 — claude — BLOCKED
- Agent calls: 1, tokens ~106k total (planner×1, default model, 106k; in/out split not reported)
- Done: consult skipped (areas data, security have no consultant); plan.md written, Status READY.
- In progress / next: Ming approves plan.md and confirms A1–A9 (M-71), then `/run F-712.1` resumes at IMPLEMENT.
- Gotchas: F-711.6.3 (DONE, unmerged) edits OutfitsModal.tsx / copy.ts (rebase expected). Board on `main` not updated: this session may push only to `claude/amazing-einstein-mnnup0`.

### 2026-12-13 — claude — DONE
- Agent calls: 3 this resume (implementer×1 default 93k; reviewer×1 default 72k; security-ai-generated-code-auditor×1 default 61k; in/out split not reported). Run total with planning: 4 calls, ~332k tokens.
- Done: implemented plan (attempt 1), review PASS, security review no 🔴; merged latest main, checks re-run green; PR #147 opened.
- In progress / next: Ming reviews and merges PR #147; manual 390px light/dark and AI-quality check after merge. Then F-712.2.
- Gotchas: 2 try-on render-count tests are flaky under full-suite load; security 🟡 on free-text colours is a follow-up. Board on `main` not updated (session may push only to its own branch).
