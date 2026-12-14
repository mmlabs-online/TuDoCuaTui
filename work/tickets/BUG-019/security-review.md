# Security review — BUG-019

## Attempt 1

**PASS.** I found no blockers and nothing that must be fixed. There are two notes below.

**How I checked:** I read the source and tests, using Read, Grep and Glob only. I had no Bash in this run, so I did not re-run the checks myself. The green results come from impl-log (235 files, 3515 tests). I did not read any `.env*` file.

**The five focus points:**

1. **No user text reaches the prompt.** Confirmed.
   - `buildRenderPrompt` (`server/ai/openai.js:87-95`) builds the prompt only from `RENDER_PROMPT_BASE` and the frozen `GARMENT_LABELS` constants, picked by a category id that is on the allow-list.
   - The only field read from each garment is `g.category` (`openai.js:141`). Any other field on the garment is ignored.
   - The route builds each garment as `{ bytes, category }` only (`server/ai/renderRoute.js:195`).
   - `planGarments` builds each garment with exactly `{ itemId, photoId, driveFileId, category }` (`server/ai/renderPlan.js:105`). The SQL source (`server/ai/renders.js:212`) does not even select the item name.
   - Tests cover this: `server/ai/openai.test.ts:259` (the "váy chữ A nâu" case) and `server/ai/renderPlan.test.ts:101` (the garment key-set test).

2. **Accessory and unknown categories are stopped before any provider call or charge.** Confirmed, at two layers.
   - First layer: `planGarments` skips any category not in `GARMENT_CATEGORIES` and lists it as not shown (`renderPlan.js:104`). This happens in `resolveRender`, before the slot, the claim and `runPaidCall`. So an accessory never reaches the paid path.
   - Second layer: `checkRenderInputs` checks the category again (`openai.js:123`). If that fails inside `getInput`, the result is `abandon("not_sent")` (`server/ai/paidCall.js:197-200`), which refunds the spend reserved just before. `openAiRenderCall` also returns `bad_request` with 0 fetches (`openai.test.ts:270-272` covers "accessory", "hat", `undefined` and the old `slot` shape).
   - `GARMENT_LABELS[c]` is only looked up after the allow-list check, so an id like `__proto__` cannot reach it.

3. **The spend ceiling still covers the longest prompt.** Confirmed.
   - I counted it by hand: the base text is about 494 bytes, plus 36 for the reference line. The longest garment line (ao_dai) is about 98 bytes, so four of them add about 392. The worst case is about 922 bytes, under the 1,000 limit (`server/ai/spendPrices.js:30-34`).
   - All labels are ASCII, so bytes equal characters and bound the token count.
   - The test at `openai.test.ts:256` pins this over all 2800 category sequences.

4. **Cache key and stale logic after the version bump.** Confirmed.
   - `RENDER_STYLE_VERSION = 2` (`openai.js:43`) feeds both the claim (`renderRoute.js:142`) and the lookup (`server/ai/renderLookup.js:31`).
   - `renderCacheKey` includes `style`, so old and new renders get different keys. `isStaleRender` compares `style_version` (`renderPlan.js:141-144`).
   - A version-1 render is answered as `stale: true` with 0 fetches and is not redrawn automatically, as D59(4) and OQ-22 require. This is tested at `server/ai/renderRoute.db.test.ts:367-370`.

5. **Photos sent and ownership checks are unchanged.**
   - The same reference and garment bytes are read, capped by `GARMENT_MAX_BYTES` and `RENDER_MAX_BYTES` (`renderRoute.js:189-192`). The order still comes from `arrange`.
   - The ownership query is untouched: `user_id = $1`, `status = 'active'`, primary photo, run inside `withUser` (`renders.js:206-216`). The diff does not touch the ownership code.

**Findings:**

- 🟢 Note on spend headroom. The worst-case prompt is about 922 bytes against the 1,000 limit, so only about 78 bytes are left. T-040 adds a fifth (accessory) line of about 90 bytes, which will go over. impl-log already records this as a follow-up, and the byte-ceiling test will fail if T-040 forgets to raise the limit. No action is needed in this ticket.
- 🟢 Note on robustness. `buildRenderPrompt` (`openai.js:87-95`) is exported and assumes every category is valid. An unknown category would throw a TypeError rather than produce a bad prompt, which is the safe way to fail. Its only production caller is `buildRenderForm`, which runs `checkRenderInputs` first, so this is acceptable as it is.

**Follow-ups:** In T-040, raise `KIND_CEILINGS.outfit_render.textInputTokens` together with the accessory label, and keep the byte-ceiling test exhaustive over the new category set.
