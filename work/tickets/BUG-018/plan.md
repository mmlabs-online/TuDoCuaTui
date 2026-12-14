Status: READY

# Plan — BUG-018: Outfit suggestions put the same accessory in every outfit

## Scope summary
This is a bug ticket, so the scope reference is the bug report in `ticket.md`.

- **Expected** (ticket.md): "An accessory appears in at most one outfit of the same round (AI and rule-based). Later outfits go without one rather than repeat it." and "Outfits differ in their pieces when the wardrobe allows."
- **Scope** (ticket.md):
  - "Server: after validation, an accessory already used by an earlier kept outfit is removed from the later outfit (the outfit stays valid without it), so a returned round never repeats an accessory."
  - "Prompt: replace the 'add a bag or accessory when one suits' wording so an accessory is optional and used at most once per round."
  - "Rule path: `pick` never reuses an accessory within a round (shoes and outer may still repeat when nothing else fits)."
  - "Same-day cached answers made with the old rule must not be served (bump `SUGGEST_CACHE_VERSION`, now 2 …)."
- **Out of scope** (ticket.md):
  - Drawing accessories in try-on renders. D59 (8) says: "accessories are left out and listed as not shown".
  - Repeat limits on main pieces, shoes or outer.
- **Scope sources:**
  - `docs/feature-list.md:254` (F-704): "suggests 3 outfits from active items … **Changed by D62 (F-712):** style first".
  - D62 (1): "Suggestions (AI and rule-based) are chosen only for harmony and appropriateness". This ticket adds no ranking signal. It only stops one accessory repeating.
  - D62 (2): the server already drops outfits that break the style rules. Removing a piece can only lower the colour and pattern counts, so a stripped outfit still passes `passesStyleRules`.

### Root cause (confirmed with file:line)
1. **Server gap, confirmed.** `validateSuggestions` (`server/ai/outfitSuggest.js:310-343`) dedupes only whole outfits: `seen` holds the sorted full id set (lines 337-339). There is no cross-outfit check on any piece, so three outfits that share one accessory alias are all returned.
2. **Prompt trigger, suspected and not reproduced against a live model.** `server/ai/outfitSuggest.js:219`: `"- Variety: do not repeat a piece across outfits if another fits; add a bag or accessory when one suits.\n"`.
3. **Rule path, confirmed.** `pick` at `src/features/outfits/suggest.ts:261-272` has two fallbacks that return a piece already in `usedExtras`: `fits.find((r) => r.rainPenalty === 0)` (line 266) and `fits[0]` (line 268). The loop at line 282 uses the same `pick` for shoes, outer and accessory.
4. **Client, no defence.** `toAiOutfits` (`suggest.ts:358-376`) dedupes only whole outfits (key at line 370). It renders whatever the server or a stale cache returns.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Server regression: `validateSuggestions` given 3 outfits sharing one accessory returns it only in the first outfit | `server/ai/outfitSuggest.test.ts` › `validateSuggestions` › "BUG-018: an accessory repeated across outfits is kept only in the first kept outfit". It fails on `main` (verify with `git stash` or by running it against `main`) and passes after the fix. |
| 2 | Rule-path regression: a wardrobe with one fitting accessory gets it in at most one outfit | `src/features/outfits/suggest.test.ts` › `variety and rain (UX review)` › "BUG-018: one accessory appears in at most one outfit (seeds 1-20, dry and rain)". It fails on `main`. |
| 3 | The prompt no longer asks to add an accessory to each outfit, and the prompt test asserts the new wording | `server/ai/outfitSuggest.test.ts` › `buildSuggestPrompt` › the renamed variety test asserts the new text and `not.toContain("add a bag or accessory when one suits")` |
| 4 | Cached suggestions from before the fix are not served | `server/ai/suggestCache.test.ts` › "BUG-018: cache version is 3 and a v2 fingerprint no longer matches". `SUGGEST_CACHE_VERSION === 3`, and `suggestFingerprint(ROWS)` differs from `hashJson({ v: 2, items })` for the same rows. |
| 5 | Shoes and outer behaviour unchanged | These existing tests pass unchanged: `suggest.test.ts:834-844`, `:846-850` ("reuses a piece only when there is no alternative", shoes), `:852-867` (rain shoes), the outer tests around `:120-132`, and `:134-140` ("adds at most one accessory"). A new test also shows that shoes and outer repeated by the AI are not stripped (server and client). |
| 6 | All checks pass, including DB tests | `pnpm format:check`, `pnpm typecheck`, `pnpm test` (including `*.db.test.ts` and `spendPrices.test.ts`), `pnpm build` |

## Ming verification after merge
- On production with AI on and a wardrobe holding a single accessory (the white chiffon scarf), open "Gợi ý phối đồ". The scarf should be in at most one of the three outfits. "Không hiển thị: Khăn choàng voan trắng" should appear only on that outfit's try-on. This cannot be tested locally because the model trigger is only suspected and there is no live model call in tests.
- If the prompt grows past the current spend ceiling (see Assumption A3), the suggest spend estimate per call rises by one 1,000-token step. Check that the admin spend view shows the new estimate. The credit price is unchanged: 3 credits (D62 (5)).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/outfitSuggest.js` | Lines 310-343, `validateSuggestions`: strip an accessory already used by an earlier kept outfit, then run the style check and dedupe on the stripped outfit. Line 219: new variety wording. | Root cause 1 and 2 | **Yes** (`server/**`) |
| `server/ai/outfitSuggest.test.ts` | Add the regression and edge tests to `validateSuggestions` (around line 382). Update the prompt test at lines 239-243. | AC 1, 3, 5 | **Yes** (`server/**`) |
| `server/ai/suggestCache.js` | Line 10: `SUGGEST_CACHE_VERSION = 3`. Update the comment to say why (BUG-018 prompt and validation change). | AC 4 | **Yes** (`server/**`) |
| `server/ai/suggestCache.test.ts` | Add the cache version test to `describe("suggestFingerprint")` (around line 45). Import `SUGGEST_CACHE_VERSION` and `hashJson` from `./paidCall.js`. | AC 4 | **Yes** (`server/**`) |
| `server/ai/spendPrices.js` | **Only if** `spendPrices.test.ts:177-203` fails after the prompt change: set `KIND_CEILINGS.suggest.inputTokens` (line 26, now `26_000`) to the test's new `needed` value, which must stay ≤ 32,000. Do not touch it otherwise. | The ceiling test uses exact equality (`toBe(needed)`, line 202). | **Yes** (`server/**`) |
| `src/features/outfits/suggest.ts` | Lines 261-282, `pick`: add a `reuse` flag; accessories never reuse. Lines 358-376, `toAiOutfits`: client-side accessory dedupe (Assumption A1). | Root cause 3 and 4 | No |
| `src/features/outfits/suggest.test.ts` | Add the rule-path regression to `variety and rain (UX review)` (around line 829). Add the `toAiOutfits` tests (around lines 646-700). | AC 2, 5 | No |

There are no changes to `src/features/outfits/parity.test.ts` or `server/ai/parity.test.ts`, because no shared constant moves. Not touched: `server/ai/renderPlan.js`, `OutfitsModal.tsx`, `candidatePool`, and the Gemini and Claude adapters.

## Data model / migration
None. `SUGGEST_CACHE_VERSION` is only hashed into the fingerprint (`suggestCache.js:34-38`). Old rows stop matching and are pruned by the existing `day < day-1` delete (`suggestCache.js:89-92`). The unrelated migrator constant `server/migrator.js:116` (`SUGGEST_CACHE_VERSION = "20261201120000"`, a migration version) must **not** be changed.

## API contract
None. The `POST /api/ai/suggest` response shape is unchanged (`{ itemIds, reason }[]`). An outfit can now come back without the accessory the model picked.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| **1. `server/ai/outfitSuggest.test.ts` › `validateSuggestions` › "BUG-018: an accessory repeated across outfits is kept only in the first kept outfit"** (REGRESSION, must fail on `main`). Input: `[outfit(["top","bottom","accessory"]), outfit(["dress","accessory"]), outfit(["set","shoes","accessory"])]`. Expected `itemIds`: `[top,bottom,accessory]`, `[dress]`, `[set,shoes]`. Reasons are unchanged. | AC 1, root cause 1 |
| `server/ai/outfitSuggest.test.ts` › `validateSuggestions` › "BUG-018: two different accessories are both kept" (`accessory` in outfit 1, `accessory2` in outfit 2) | No over-stripping |
| `server/ai/outfitSuggest.test.ts` › `validateSuggestions` › "BUG-018: an outfit that equals an earlier kept one after stripping is dropped". Input: `[top,bottom,accessory]`, `[dress,accessory]` (stripped to `[dress]`), `[dress]` with another reason. Expected: `[top,bottom,accessory]`, `[dress]`, and the third is dropped. | Dedupe key computed after stripping |
| `server/ai/outfitSuggest.test.ts` › `validateSuggestions` › "BUG-018: an accessory from a dropped outfit is not reserved" (outfit 1 is invalid with `accessory`, for example 2 hoatiet; outfit 2 is `[dress, accessory]` and keeps it) | Only kept outfits claim an accessory |
| `server/ai/outfitSuggest.test.ts` › `validateSuggestions` › "BUG-018: shoes and outer repeated across outfits are not stripped" | AC 5 (server) |
| `server/ai/outfitSuggest.test.ts` › `buildSuggestPrompt` › rename lines 239-243 to "asks for variety; an accessory is optional and used at most once per round". It asserts the new text, `toContain("do not repeat a piece across outfits if another fits")`, and `not.toContain("add a bag or accessory")`. | AC 3 |
| `server/ai/suggestCache.test.ts` › `suggestFingerprint` › "BUG-018: cache version is 3 and a v2 fingerprint no longer matches" | AC 4 |
| **2. `src/features/outfits/suggest.test.ts` › `variety and rain (UX review)` › "BUG-018: one accessory appears in at most one outfit (seeds 1-20, dry and rain)"** (REGRESSION, must fail on `main`). Wardrobe `[...many("Đầm", 3), mk("Phụ kiện")]`. For seeds 1-20, with and without `weather: RAIN`, count the accessory across outfits and expect ≤ 1. Expect exactly 3 outfits. | AC 2, root cause 3 |
| `suggest.test.ts` › same block › "BUG-018: a used accessory is not reused when the unused one breaks the style rules". Use `many("Đầm", 3, { colors: ["Hoạ tiết"] })`, a plain accessory, and a patterned accessory that fails `fitsStyle` with a patterned dress. The plain accessory appears at most once, and the patterned one never. | Root cause 3, second branch (consult) |
| `suggest.test.ts` › `toAiOutfits` › "BUG-018: an accessory shared by 3 outfits is kept only in the first". Add `const acc = mk("Phụ kiện")` to the block's `items`. | Client defence (A1) |
| `suggest.test.ts` › `toAiOutfits` › "BUG-018: outfits identical after stripping collapse; an accessory-only repeat is dropped" | Client dedupe key after stripping; empty outfit dropped |
| `suggest.test.ts` › `toAiOutfits` › "BUG-018: repeated shoes and outer are untouched" | AC 5 (client) |

Existing tests that must stay green without edits: `suggest.test.ts:134-140`, `:834-850`, `:852-867`, `outfitSuggest.test.ts:448-531`, and `spendPrices.test.ts:177-203`. The last one may need only the `spendPrices.js` constant change, per Assumption A3.

## Approach
1. **Write the regression tests first** (tests 1 and 2 above). Run `pnpm vitest run server/ai/outfitSuggest.test.ts src/features/outfits/suggest.test.ts` on the unfixed code and record the failures in `impl-log.md` (D42).
2. **Server `validateSuggestions`** (`outfitSuggest.js:310-343`):
   - Add `const usedAccessories = new Set()` next to `seen`.
   - After `arrange` (line 334), build `kept = ordered.filter((id) => categoryById.get(id) !== "accessory" || !usedAccessories.has(id))`.
   - `arrange` guarantees a main piece and at most one accessory, so `kept` is still a valid combination and never empty.
   - Run `passesStyleRules` and the `seen` key on `kept`, not `ordered`. On push, add the accessory of `kept` (if any) to `usedAccessories`.
   - Leave `reason` as is.
   - Update the JSDoc line at 302 to say "no accessory repeated across outfits".
3. **Prompt** (`outfitSuggest.js:219`): replace the line with:
   `"- Variety: do not repeat a piece across outfits if another fits. An accessory is optional: use each accessory in at most one outfit and leave it out rather than repeat it.\n"`.
   Keep the wording roughly this short, because of the spend ceiling.
4. **Spend ceiling:** run `pnpm vitest run server/ai/spendPrices.test.ts`. If it fails, set `KIND_CEILINGS.suggest.inputTokens` to the `needed` value the test reports (≤ 32,000) and record the old and new values in `impl-log.md`. Otherwise leave `spendPrices.js` untouched.
5. **Cache:** set `SUGGEST_CACHE_VERSION = 3` in `server/ai/suggestCache.js:10`. Leave `server/migrator.js` alone.
6. **Rule path `pick`** (`suggest.ts:261-272`):
   - Add a third parameter `reuse: boolean`.
   - When `reuse` is false, filter `fits` to `!usedExtras.has(r.item.id)` and choose `find(rainPenalty === 0) ?? [0]`.
   - When `reuse` is true, keep today's four-step chain exactly.
   - Line 282 becomes `for (const [list, reuse] of [[shoes, true], [outer, true], [accessory, false]] as const)`.
   - Update the comment at lines 257-260 ("Shoes / outer: reused only when nothing else fits; an accessory is never reused in a round").
7. **Client `toAiOutfits`** (`suggest.ts:358-376`):
   - Add a `usedAcc` set. After the pieces are resolved, drop pieces with `ruleRole(p) === "accessory"` whose id is in `usedAcc`.
   - Skip the outfit if nothing is left.
   - Compute `key` from the stripped ids. On push, add the remaining accessory ids to `usedAcc`.
   - The `seen`, 3-cap, and reason logic is otherwise unchanged.
8. Run the checks: `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

**Rules:**
- R1: no data access changes.
- R3/R4: no secrets and no photo paths touched.
- R5: no derived values.
- R6: no new UI copy. The prompt is English model input, not UI.
- R7: only the files above. Anything else goes to follow-ups.
- R8: every changed pure function gets unit tests.
- R9: no UI layout change.
- D62 (1): style first is kept, because the strip only removes repeats and adds no ranking signal.
- D59 (8): the render plan is untouched.
- The `security-ai-generated-code-auditor` review trigger runs because `server/` changes.

## Specialist input used
`consult-frontend-developer.md`:
- **Adopted:**
  - Rec. 1: the `pick` `reuse` flag with `[[shoes,true],[outer,true],[accessory,false]]`.
  - Rec. 2: client dedupe in `toAiOutfits`, with the key computed after stripping and accessory-only repeats dropped. This is behind Assumption A1.
  - Rec. 3: both rule-path tests (seeds 1-20 with and without RAIN, plus the style-fail variant) and the four `toAiOutfits` tests, merged into three rows.
  - Rec. 4: the cache bump is server-only.
  - Open questions: keep the first outfit's accessory, and do not edit `reason`.
- **Applied to the server as well:** compute the dedupe key after stripping, so two outfits that differ only by accessory do not both survive.
- **Not adopted:**
  - A shared constant or parity test, because nothing is shared. Both sides key on the category `accessory`, and a code comment in each points to the other.
  - The optional `OutfitsModal.test.tsx` smoke test, because the logic is pure and is covered in `suggest.test.ts`.

## Assumptions
Ming confirms these at the plan-approval gate. Each one has a default.

- **A1 — Client defence in `toAiOutfits`.** Default: **include it.** It is about 10 lines in a file the ticket already lists. It also covers an old server image during rollout and any stale answer. The ticket's Scope names only the server, so Ming may say "server only". In that case drop step 7 and its three tests.
- **A2 — The first outfit keeps the accessory.** Default: the earliest kept outfit, in model order, keeps it. Later ones lose it. The ticket's AC 1 says "only the first", so there is no "best fit" choice.
- **A3 — Spend ceiling.** Default: the new prompt line adds about 70 bytes. If that pushes `spendPrices.test.ts` "KIND_CEILINGS.suggest.inputTokens covers the true worst-case …" to a new `needed` value, raise `server/ai/spendPrices.js:26` from 26,000 to that value (expected 27,000, cap 32,000). This raises the per-call spend-meter estimate by about 4%. Credits stay at 3 (D62 (5)). If Ming prefers not to move the ceiling, the implementer shortens the wording instead.
- **A4 — `reason` text is not edited.** Default: a reason may still mention a stripped accessory. This is rare once the new prompt is in place. Rewriting reasons is out of scope.
- **A5 — Cache version 3.** Default: bump `SUGGEST_CACHE_VERSION` from 2 to 3. Users with a same-day cached answer get a fresh call, and with it a fresh 3-credit charge, on their next open that day. This is the intended way to invalidate (`suggestCache.js:9`).
- **A6 — Rule path may now give fewer accessories.** Default: when only one accessory fits, two outfits go without one. The ticket's Expected allows this ("Later outfits go without one rather than repeat it").
- **A7 — Stripping before the style check.** Default: on the server, a repeated accessory is removed **before** `passesStyleRules`. An outfit that failed only because of the repeat is therefore kept without it. Removing a piece never adds colours or patterns, so it cannot make a valid outfit invalid.
- **Hotspots:** no other ticket is in `IN_PROGRESS`, `REVIEW` or `DONE` on the board (`work/backlog.md`). No rebase is expected.
- **Follow-up (not in this diff):** repeat limits for main pieces, shoes and outer (ticket Out of scope). A prompt line asking the model not to name accessories in reasons is also left as a follow-up, unless A4 is reversed.

## Blocking questions
None.

## Split proposal
None. The estimate is about 150-220 changed lines, mostly tests.
