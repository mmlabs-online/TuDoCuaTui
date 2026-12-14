# Consult — frontend-developer — BUG-018

**Findings**

- **Rule path bug.** `pick` (`src/features/outfits/suggest.ts:261-272`) is shared by shoes, outer and accessory. The accessory list falls through `fits.find(rainPenalty===0)` (line 266) and then `fits[0]` (line 268), both of which return an already-used piece. With one fitting accessory, every outfit gets it. A used accessory can also reappear when the unused ones fail `fitsStyle` for that outfit.
- **Candidate pool.** `candidatePool` (`suggest.ts:305-335`) interleaves roles round-robin, so a small accessory role is exhausted early. It is not a bug and needs no change. The pool still offers 1-2 accessories, so the dedupe has to happen after the model answers.
- **`toAiOutfits`** (`suggest.ts:358-376`) only dedupes whole outfits, using the `key` at line 370. It has no cross-outfit piece check. `OutfitsModal.tsx:180-182` runs it on every `aiOutcome.result` and renders the output as-is, so it is the single choke point for AI rendering. I saw no client-side answer cache.
- **Existing tests.**
  - `suggest.test.ts:134` checks that each outfit has exactly one accessory (3 accessories in the wardrobe). It stays valid.
  - `suggest.test.ts:834-844` checks that 3 accessories give 3 distinct ones. It is unaffected.
  - `suggest.test.ts:846-850` covers shoe reuse and guards "shoes unchanged".
  - `suggest.test.ts:852-865` is the rain test on shoes.
  - `suggest.test.ts:646-693` is the `toAiOutfits` block, with `mk`, `many` and `o()` helpers available.

**Recommendations**

1. **Rule path.** Give `pick` a `reuse` flag. Accessory calls pass `reuse=false` and select only from `fits.filter(r => !usedExtras.has(r.item.id))`, preferring `rainPenalty === 0`. Shoes and outer keep the current four-step fallback. Change the loop at line 282 to cover `[[shoes,true],[outer,true],[accessory,false]]`.
2. **Client defence for AI answers: yes, add it in `toAiOutfits`.** This covers an old server, a stale same-day cached answer, or a model answer the server missed. It is about 8 lines.
   - Keep a `usedAcc` set. Per outfit, drop pieces whose `ruleRole(p) === "accessory"` and whose id is already in the set, then add the survivors to it. `ruleRole` is at line 174.
   - Compute the dedupe `key` (line 370) after stripping. Otherwise two outfits that differ only by accessory become identical after stripping and both show.
   - Drop the outfit if no pieces are left, for example an accessory-only repeat.
   - Keep `reason` unchanged. It may mention a removed accessory, which is minor; the prompt wording on the server should keep reasons from naming accessories.
3. **Tests (R8, each BUG-018 regression must fail before the fix).**
   - In `suggest.test.ts`, add a rule-path test with `[...many("Đầm",3), mk("Phụ kiện")]`, across seeds 1-20 and also with `RAIN`. The accessory must appear in at most one outfit.
   - Add a variant where the unused accessory doesn't fit the style, so the used one is not reused.
   - In the `toAiOutfits` block, add four tests.
     - Three outfits share one accessory, and only the first keeps it.
     - Outfits that become identical after stripping collapse to one.
     - An accessory-only repeat is dropped.
     - Shoes and outer repeated across outfits are untouched.
   - `OutfitsModal.test.tsx` needs no new test, because the logic is pure. Optionally add one smoke test that a mocked AI answer with a shared accessory renders it once.
4. **Cache.** The version bump is server-only. The client dedupe also covers any stale same-day answer.

**Risks**

- Stripping an accessory in `toAiOutfits` changes `pieces` but not `reason` (see recommendation 2).
- With `reuse=false`, outfits can legitimately end up with no accessory. The test at line 134 only holds when there are 3 accessories, so it is fine.
- The client and the server will each enforce the same rule, which means two sources of truth. A shared comment, or a parity test in `parity.test.ts` if a constant is shared, keeps them aligned.

**Open questions**

- Should the client strip `reason` text that mentions a stripped accessory? I suggest no (out of scope).
- Which accessory survives when the AI repeats one: the first outfit's (as the ticket says), or the best fit? The ticket says first. Keep that.
