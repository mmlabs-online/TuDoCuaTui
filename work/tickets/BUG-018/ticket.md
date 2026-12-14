# BUG-018: Outfit suggestions put the same accessory in every outfit

| Field | Value |
|---|---|
| Type | bug |
| State | DONE |
| Severity | S2 |
| Priority | P1 |
| Size | S |
| Areas | data, ui, security |
| Gate | plan-approval |
| Found in | production (version unknown), 2026-12-14 |
| Introduced in | AI path: suspected d04238a (#162, 2026-12-14) added "add a bag or accessory when one suits" to the prompt; the server never enforced variety. Rule path: unknown (reuse fallback predates F-712). |
| Depends on | — |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-14 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/168 |

## Report
Ming, 2026-12-14: "Phần AI suggest đang bị lặp đi lặp lại item quá nhiều lần. Ví dụ trên app tôi đang suggest khăn choàng voan trắng ở tất cả set đồ. Và app báo không vẽ được item khăn voan." No screenshot.

## Environment
- Production app, AI suggestions on (provider per `TUDO_SUGGEST_PROVIDER`); device unknown.

## Steps to reproduce
1. Wardrobe with several tops/bottoms and only one or two accessories (e.g. a white chiffon scarf).
2. Open "Gợi ý phối đồ" with AI on.
3. All three outfits include the same scarf.
4. Tap "Vẽ lên nhân vật" on any of them: the panel says "Không hiển thị: Khăn choàng voan trắng" (accessories are never drawn, D59/OQ-20, by design).

## Expected
- An accessory appears in at most one outfit of the same round (AI and rule-based). Later outfits go without one rather than repeat it.
- Outfits differ in their pieces when the wardrobe allows.

## Actual
- The same accessory is added to all three outfits, so every outfit looks alike and every try-on shows the "Không hiển thị" note.

## Root cause
- **Confirmed (server gap):** `validateSuggestions` (`server/ai/outfitSuggest.js:311-350`) only drops identical outfits (`seen` on the full item set). It never checks a piece across outfits. One-off check: a model answer with the same accessory alias in all 3 outfits is returned unchanged (`{ok:true}` with SCARF in each).
- **Suspected (trigger):** the prompt line added in #162, `outfitSuggest.js:219` "- Variety: do not repeat a piece across outfits if another fits; add a bag or accessory when one suits.", pushes the model to add an accessory to every outfit. With few accessories in the 30-candidate pool (roles interleaved round-robin, `src/features/outfits/suggest.ts:305-335`), the model reuses the one scarf. Not reproduced against a live model.
- **Confirmed (rule path, same symptom):** `pick` in `src/features/outfits/suggest.ts:261-273` falls back to an already-used accessory (`fits.find((r) => r.rainPenalty === 0)` before an unused one, then `fits[0]`), so a wardrobe with one fitting accessory gets it in every outfit.
- The try-on note is by design: `planGarments` (`server/ai/renderPlan.js:95-118`) leaves accessories out (D59, OQ-20). It is noisy only because every outfit carries the scarf.

## Scope
- Server: after validation, an accessory already used by an earlier kept outfit is removed from the later outfit (the outfit stays valid without it), so a returned round never repeats an accessory.
- Prompt: replace the "add a bag or accessory when one suits" wording so an accessory is optional and used at most once per round.
- Rule path: `pick` never reuses an accessory within a round (shoes and outer may still repeat when nothing else fits).
- Same-day cached answers made with the old rule must not be served (bump `SUGGEST_CACHE_VERSION`, now 2, or the plan's equivalent).

## Out of scope
- Drawing accessories in try-on renders (D59/OQ-20; an enhancement needs a new decision).
- Limits on repeating main pieces, shoes or outer (plan may note a follow-up).

## Acceptance criteria
- [ ] A regression test reproduces the bug: `validateSuggestions` given 3 outfits sharing one accessory returns that accessory in only the first outfit (fails on `main`, passes after). Named in `server/ai/outfitSuggest.test.ts`.
- [ ] A regression test for the rule path: a wardrobe with one fitting accessory gets it in at most one outfit (`src/features/outfits/suggest.test.ts`).
- [ ] The prompt no longer asks to add an accessory to each outfit; the prompt test asserts the new wording.
- [ ] Cached suggestions from before the fix are not served (cache version test).
- [ ] Shoes and outer behaviour unchanged (existing tests pass).
- [ ] All checks pass, including DB tests.

## Technical notes
- Files: `server/ai/outfitSuggest.js`, `server/ai/suggestCache.js`, `src/features/outfits/suggest.ts`, their tests; `src/features/outfits/parity.test.ts` if shared constants move.
- Spend: the prompt change must stay inside the suggest input ceiling test (`spendPrices.js`, 26,000).
- Test level: unit (Vitest). No live model call; the trigger part stays *suspected*.

## Notes / answers from Ming
Waiting for Ming: plan approval (High tier) (M-80)
- Plan approved (2026-12-14): Ming "duyệt plan BUG-018"; defaults A1–A7 accepted.

## Handoff
- 2026-12-14 — claude — recorded; record PR https://github.com/mmlabs-online/TuDoCuaTui/pull/167

### 2026-12-14 — claude — BLOCKED
- Agent calls: 2 (frontend-developer×1 default 36k; planner×1 default 76k; in/out split not reported)
- Done: frontend consult saved; plan.md written, Status READY (server + prompt + cache v3 + rule-path `pick` + client `toAiOutfits` dedupe; regression tests first).
- In progress / next: Ming approves plan.md and confirms A1–A7 (M-80), then `/run BUG-018` resumes at IMPLEMENT.
- Gotchas: spend ceiling test is exact (`toBe(needed)`), so the prompt change may move 26,000; `SUGGEST_CACHE_VERSION` also names a constant in `server/migrator.js` (do not touch); board on `main` not updated (session pushes only to its own branch).

### 2026-12-14 — claude — DONE
- Agent calls: 3 (implementer×1 default 60k; reviewer×1 default 52k; security-ai-generated-code-auditor×1 default 50k; in/out split not reported)
- Done: implemented per plan (server strip + prompt + cache v3 + ceiling 27,000 + rule `pick` + client `toAiOutfits`); review PASS attempt 1 (regressions fail on main, 3507/3507 with DB); security PASS; PR https://github.com/mmlabs-online/TuDoCuaTui/pull/168.
- In progress / next: Ming reviews and merges; after deploy, check the scarf appears in at most one outfit.
- Gotchas: `TryOnPanel.test.tsx` "slow note" flakes in full runs; board on `main` not updated (session pushes only to its own branch).
