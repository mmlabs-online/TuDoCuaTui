Status: READY

# Plan — F-712.1: Style-first outfit suggestions (drop wear signals, styling rules, rule check)

## Scope summary
- `docs/feature-list.md:381` (F-712.1): "wear signals removed from the pool, prompt and rule-based suggestions;
  style-first prompt with colour, pattern, formality and shoe rules; server drops outfits with 2+ patterned items or
  more than 3 non-neutral colours."
- `docs/feature-list.md:385-386` (F-712 AC): "No wear data (count, last worn) reaches the prompt or orders the candidate
  pool." / "Outfits with 2+ patterned items or more than 3 non-neutral colours never reach the user."
- `docs/feature-list.md:254` (F-704, amended): "**Changed by D62 (F-712):** style first; wear data no longer used."
- `work/decisions.md` D62 (1): "Suggestions (AI and rule-based) are chosen only for harmony and appropriateness (season,
  weather, occasion). Wear count, last worn and "stale" never influence the candidate pool, the prompt or the ranking;
  the "never worn" / "stale" reasons are removed. This replaces F-704's "stale items first"."
- `work/decisions.md` D62 (2): "The prompt asks for at most 3 colours with neutrals as the base and at most 1 accent, at
  most 1 patterned (`hoatiet`) item, the same formality, shoes that suit the occasion, and the Vietnamese climate; the
  server drops outfits with 2+ `hoatiet` items or more than 3 non-neutral colours."
- Ticket Scope: neutrals are "đen, trắng, xám, kem, be, nâu, navy"; pool order "occasion-tagged first, then a seeded
  shuffle (so "đổi bộ khác" gives other items). Season/weather/occasion eligibility unchanged"; prompt "consider about
  6 outfits and return the best 3; the Vietnamese reason says why the pieces work together"; prompt is
  "provider-neutral".
- Out of scope (ticket + D62 (3)–(7)): provider/model switch, candidate cap 20 → 30, 3-credit price (F-712.2); dominant
  colours (F-712.3). `SUGGEST_LIMITS.candidates` (20), `AI_CANDIDATE_CAP` (20) and prices stay as they are.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | The outgoing suggest prompt contains no `wearCount`, `daysSinceWorn` or wear-based instruction | `server/ai/outfitSuggest.test.ts` › "buildSuggestPrompt: no wear field or wear instruction" (item JSON keys are exactly `alias, avoid, category, colors, material, name, seasons`; prompt does not match `/wear\|daysSince\|never worn\|unworn\|long time/i` even with `wear_count: 9, last_worn` set on the input). Route-level: `server/ai/suggestOutfits.test.ts` › "prompt sent to the provider carries no wear data". |
| 2 | `candidatePool` output does not depend on `wearCount` / `lastWorn` | `src/features/outfits/suggest.test.ts` › "candidatePool: same items with different wear data give the same pool for the same seed" and "different seeds reorder within a role; input order does not matter". |
| 3 | The prompt contains the styling rules listed in Scope | `outfitSuggest.test.ts` › "buildSuggestPrompt: style-first rules" asserts each rule line (harmony/appropriateness only priority; ≤ 3 colours, the 7 neutral ids, ≤ 1 accent; ≤ 1 `hoatiet`; same formality; shoes suit the occasion; Vietnam climate + today's weather; ~6 considered, best 3 returned; Vietnamese reason says why the pieces go together). Plus "prompt names no provider". |
| 4 | Server drops an outfit with 2+ `hoatiet` items or > 3 non-neutral colours; valid outfits pass unchanged | `outfitSuggest.test.ts` › `validateSuggestions` style tests (see Tests) and `passesStyleRules` table; `suggestOutfits.test.ts` › "an outfit breaking the style rules is dropped; if none survive → 502 provider_bad_response". |
| 5 | Rule-based suggestions never combine 2 `hoatiet` items or > 3 non-neutral colours when a valid pairing exists | `suggest.test.ts` › "style pairing" tests over many seeds (see Tests). |
| 6 | `neverWorn` / `stale` reasons no longer appear in the UI | `OutfitReason` no longer has them (typecheck); `copy.test.ts` › "reasons has no neverWorn / stale"; `OutfitsModal.test.tsx` › "shows reasons" now renders a never-worn item and finds no "Chưa mặc lần nào" / "Lâu chưa mặc" text. |
| 7 | Checks green | `pnpm format:check && pnpm typecheck && pnpm test && pnpm build`. Manual: rule cards in "Hôm nay mặc gì?" at 390px light + dark (R9) via `pnpm dev`, recorded in impl-log. |

## Ming verification after merge
- With the shared AI key in production: tap "Nhờ AI gợi ý" for a couple of occasions and confirm the outfits look
  harmonious and the Vietnamese reasons explain why the pieces go together (subjective quality; needs the real provider).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/outfitSuggest.js` | Remove `wearCount`, `daysSinceWorn`, `daysSince`, `DAY_MS`, `today` ctx param and the "Prefer items that were never worn…" rule (lines 44, 125-131, 139-179). New style-first prompt (Approach 3). Add `SUGGEST_NEUTRAL_COLORS`, `SUGGEST_PATTERN_COLOR`, `passesStyleRules(colorLists)`. `validateSuggestions(raw, aliases, categoryById, colorsById)` drops outfits failing `passesStyleRules` (lines 255-295). Drop wear fields from the `Candidate` typedef (line 134). | AC 1, 3, 4 | **Yes** |
| `server/ai/suggestOutfits.js` | Lines 102-109: stop passing `today` to `buildSuggestPrompt`; build `colorsById = new Map(rows.map(x => [x.id, x.colors]))` and pass it to `validateSuggestions` (line 144). `today` stays for the cache key. | AC 4 wiring | **Yes** |
| `server/ai/suggestCache.js` | Line 10: `SUGGEST_CACHE_VERSION = 2` (its own comment: "Bump to invalidate same-day rows after a prompt change"). Fingerprint body unchanged: it already hashes only id, category, colors, seasons, material, name (lines 22-34), no wear field. | Old same-day cached outfits (wear-based, possibly 2× `hoatiet`) must not be served after deploy (A3) | **Yes** |
| `server/items.js` | `loadSuggestCandidates` (line 215): select `id, name, category, colors, seasons, material` only (drop `wear_count, last_worn`). | Wear data never even loaded for suggestions (D62 (1)); keeps the typedef honest (A4) | **Yes** |
| `server/README.md` | Line 184: "wear count, days since last worn (UTC+7)" removed from "What is sent"; one sentence on the style check (2+ `hoatiet` or > 3 non-neutral colours dropped). | Docs match behaviour | **Yes** (docs only) |
| `server/ai/outfitSuggest.test.ts` | Update fixtures (drop `wear_count`/`last_worn`, `today`), key list test (lines 141-171), header-lines test (173-182) to the new text, delete the `daysSinceWorn` test (213-230); add tests below; pass `colorsById` in the `validateSuggestions` block (253+). | AC 1, 3, 4, R8 | **Yes** |
| `server/ai/suggestOutfits.test.ts` | Add the route tests below; existing fixtures may keep wear fields (fake DB rows). | AC 1, 4 | **Yes** |
| `server/ai/spendPrices.test.ts` | Lines 175-190: drop `wear_count`/`last_worn` from the candidate literal and `today` from the ctx if typecheck requires; the ceiling assertion itself unchanged. | Typecheck after typedef change | **Yes** |
| `server/ai/suggestCache.test.ts` | Only if a test pins the version / a fingerprint value; otherwise untouched. | — | **Yes** |
| `server/ai/parity.test.ts` | New `it`: `SUGGEST_NEUTRAL_COLORS` equals `NEUTRAL_COLOR_IDS`, `SUGGEST_PATTERN_COLOR` equals `PATTERN_COLOR_ID`, both ⊂ `COLOR_IDS`; server and client `passesStyleRules` agree on a fixture table. | Technical note: "kept equal by parity.test.ts" | **Yes** |
| `src/features/outfits/style.ts` (new) | `NEUTRAL_COLOR_IDS = ["den","trang","xam","kem","be","nau","navy"]`, `PATTERN_COLOR_ID = "hoatiet"`, `passesStyleRules(colorIdLists)`, `itemColorIds(item)` (labels → ids through `COLOR_TO_DB`, R6), `fitsStyle(items)`. Pure. | AC 5; one neutral list in the TS tree | No |
| `src/features/outfits/style.test.ts` (new) | Unit tests for the module. | R8 | No |
| `src/features/outfits/suggest.ts` | `OutfitReason` without `neverWorn`/`stale` (line 59); remove `isStale` import (4), `tier` (78, 175, 180, 194), the two reason pushes (207-208); colour-aware pairing (183-203, Approach 5); `candidatePool` gets `seed` and drops `wornGroup`/`byUnworn` (226-252, Approach 4); export `aiPoolSeed(now, shuffles)`. | AC 2, 5, 6 | No |
| `src/features/outfits/suggest.test.ts` | Delete "stale and never-worn pieces come before…" (215-222), "a never-worn item added today…" (224-232), `neverWorn`/`stale` lines of "reasons" (259-268), "orders never-worn, then longest-unworn" (451-459); pass `seed` in `candidatePool` helpers (407-408, 490-491); add tests below. | AC 2, 5, 6 | No |
| `src/features/outfits/copy.ts` | Remove `reasons.neverWorn` and `reasons.stale` (lines 21-22). | AC 6, R6 | No |
| `src/features/outfits/copy.test.ts` | Add "reasons has no neverWorn / stale". | AC 6 | No |
| `src/features/outfits/OutfitsModal.tsx` | Line 151-154: `candidatePool(items, { now, seed: aiPoolSeed(now, seed - now), weather: w, occasion })` with `seed` in the deps. Nothing else. | New `candidatePool` signature (A2) | No (hotspot, A7) |
| `src/features/outfits/OutfitsModal.test.tsx` | `ids()` helper (228-229) and line 857 pass `seed: aiPoolSeed(NOW, 0)`; "shows reasons" (66-69) rewritten; lines 407-408 replaced by text queries for the two old strings. | AC 6, typecheck | No |

## Data model / migration
None. (`SUGGEST_CACHE_VERSION` is a hash input, not a schema version; `server/migrator.js:116` is unrelated.)

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| POST | `/api/ai/suggest-outfits` | unchanged | unchanged shape; outfits with 2+ `hoatiet` items or > 3 non-neutral colours are removed from the provider answer | unchanged (`502 provider_bad_response` when nothing survives, as today) | unchanged |

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/outfitSuggest.test.ts` › buildSuggestPrompt: no wear field or wear instruction (input with `wear_count: 9`, `last_worn: "2026-11-01"`; keys exactly `alias, avoid, category, colors, material, name, seasons`; no `/wear\|daysSince\|never worn\|unworn\|long time/i`) | AC 1 |
| `outfitSuggest.test.ts` › buildSuggestPrompt: same prompt for the same items with different wear data | AC 1 |
| `outfitSuggest.test.ts` › buildSuggestPrompt: style-first rules (each rule substring present; lists all 7 neutral ids; mentions `hoatiet`; "6" and "best 3") | AC 3 |
| `outfitSuggest.test.ts` › buildSuggestPrompt: provider-neutral (no "Gemini", "Claude", "Anthropic", "Google") | AC 3 |
| `outfitSuggest.test.ts` › header lines + occasion line (updated existing tests: occasion line still contains hint and id and comes right before "Rules:") | regression |
| `outfitSuggest.test.ts` › passesStyleRules table: `[]` ok; neutrals only ok; 3 non-neutral ok; 4 non-neutral fail; same accent on two items counts once; 1 `hoatiet` + 3 non-neutral ok; 2 items with `hoatiet` fail; one item listing `hoatiet` twice is 1 patterned item; `hoatiet` not counted as a colour; unknown id counts as non-neutral | AC 4 |
| `outfitSuggest.test.ts` › validateSuggestions: outfit with 2 `hoatiet` items dropped, others kept in order | AC 4 |
| `outfitSuggest.test.ts` › validateSuggestions: outfit with 4 non-neutral colours (incl. shoes/accessory) dropped; 3 kept | AC 4 |
| `outfitSuggest.test.ts` › validateSuggestions: valid outfits pass unchanged (same `itemIds` order and reason as before the change) | AC 4 |
| `outfitSuggest.test.ts` › validateSuggestions: all outfits break the rules → `provider_bad_response` | AC 4 |
| `server/ai/suggestOutfits.test.ts` › prompt sent to the provider carries no wear data (wardrobe rows with `wear_count: 7`, `last_worn` set; captured request body has no `wearCount`/`daysSinceWorn`) | AC 1 |
| `suggestOutfits.test.ts` › an outfit breaking the style rules is dropped from the 200 answer; all breaking → 502 `provider_bad_response` | AC 4 wiring |
| `server/ai/parity.test.ts` › neutral and pattern ids equal the client and are in `COLOR_IDS`; `passesStyleRules` agrees on a fixture table | tech note |
| `src/features/outfits/style.test.ts` › passesStyleRules: same table as the server | AC 5 |
| `style.test.ts` › itemColorIds maps Vietnamese labels with diacritics ("Đen", "Hoạ tiết", "Xanh rêu") to ids; empty colours → [] | domain focus (diacritics, empty) |
| `style.test.ts` › fitsStyle: two items labelled "Hoạ tiết" → false; Navy + Be + Đỏ + Vàng + Tím → 3 non-neutral → true; + Cam → false | AC 5 |
| `src/features/outfits/suggest.test.ts` › candidatePool: same items with different wear data give the same pool for the same seed (one copy with `wearCount: 0, lastWorn: ""`, one with `wearCount: 9, lastWorn: "2026-07-01"`, same ids) | AC 2 |
| `suggest.test.ts` › candidatePool: different seeds give a different order (and with > cap items a different set); input order does not matter for a fixed seed (replaces "same result for shuffled input") | AC 2, ticket "đổi bộ khác" |
| `suggest.test.ts` › candidatePool: occasion-tagged first within a role for every seed; cold: non-Hạ before Hạ for every seed | eligibility unchanged |
| `suggest.test.ts` › aiPoolSeed: same UTC+7 day and 0 shuffles → same seed (23:30 UTC-day boundary case); next day differs; shuffles change it | A2, UTC+7 |
| `suggest.test.ts` › suggestOutfits: wear data does not change the result for a fixed seed | D62 (1) |
| `suggest.test.ts` › style pairing: 2 patterned tops + 2 patterned bottoms + 2 plain bottoms → no outfit has 2 `hoatiet` items, for seeds 1..50 | AC 5 |
| `suggest.test.ts` › style pairing: colourful top (3 accents) + bottom with a 4th accent + neutral bottom → paired with the neutral one, seeds 1..50 | AC 5 |
| `suggest.test.ts` › style pairing: shoes/outer/accessory that would break the rules are skipped for one that fits; if none fits the piece is left out | AC 5 |
| `suggest.test.ts` › style pairing: when no valid top+bottom pairing exists, outfits are still returned (fallback) | A5 |
| `suggest.test.ts` › reasons: never-worn / stale items get no wear reason (only season/cold/hot/rain) | AC 6 |
| `src/features/outfits/copy.test.ts` › reasons has no neverWorn / stale | AC 6 |
| `OutfitsModal.test.tsx` › shows reasons (rewritten: never-worn item, season chip shown, "Chưa mặc lần nào" / "Lâu chưa mặc" absent) | AC 6 |

## Approach
1. **Constants and pure rule (both trees).** `src/features/outfits/style.ts`:
   `NEUTRAL_COLOR_IDS`, `PATTERN_COLOR_ID`, `passesStyleRules(lists: readonly (readonly string[])[]): boolean` =
   (items whose list contains `hoatiet`) ≤ 1 AND distinct ids that are neither neutral nor `hoatiet` ≤ 3;
   `itemColorIds(item) = item.colors.map(c => COLOR_TO_DB[c] ?? c)`; `fitsStyle(items) = passesStyleRules(items.map(itemColorIds))`.
   Server mirror in `outfitSuggest.js`: `SUGGEST_NEUTRAL_COLORS`, `SUGGEST_PATTERN_COLOR`, `passesStyleRules` with the
   same semantics (comment: "parity.test.ts keeps these equal to src/features/outfits/style.ts").
2. **Server validator.** `validateSuggestions(raw, aliases, categoryById, colorsById)`: after `arrange` succeeds, if
   `!passesStyleRules(ordered.map(id => colorsById.get(id) ?? []))` → `continue` (drop, like other invalid entries).
   The rule applies to the whole outfit (main + outer + shoes + accessory). Wire `colorsById` in `suggestOutfits.js`.
3. **Prompt (`buildSuggestPrompt`).** Item JSON: `alias, category, colors, seasons, material, name, avoid` (no wear).
   Keep the line layout (line 1 task, line 2 "Today: …", optional occasion line, then "Rules:") so the existing
   structural tests stay meaningful. Proposed text (implementer may tighten wording, not drop rules):
   - L1: `Choose the 3 best outfits to wear today from the wardrobe items below, by calling the tool once.` (number from `SUGGEST_LIMITS.outfits`)
   - L2: unchanged `Today: season …; weather cold=…, hot=…, rain=….`
   - Occasion: `Occasion: <hint> (<id>). Every piece and the shoes must suit it.`
   - `Rules:` then structure rules (one-piece or top+bottom; ≤ 1 shoes/outer/accessory; ≤ 5 items; aliases only, once; avoid items marked avoid: true), then:
   - `- Only harmony and suitability for today matter: pieces that look good together and fit the season, weather and occasion.`
   - `- Colours: at most 3 colours per outfit, built on neutrals (den, trang, xam, kem, be, nau, navy) with at most 1 strong accent colour.`
   - `- Patterns: hoatiet means patterned or printed; at most 1 hoatiet item per outfit.`
   - `- Formality: all pieces at the same level of formality (judge from category, name and material).`
   - `- Shoes: pick shoes that suit the occasion and the weather.`
   - `- Climate: Vietnam is hot and humid; prefer light, breathable pieces when hot, add a layer only when cold, and avoid pieces that suffer in rain when rain=true.`
   - `- Think through about 6 possible outfits, then return only the best 3.`
   - `- For each outfit write one short reason in Vietnamese, at most 120 characters, saying why the pieces go well together.`
   - Colour legend line (ids → English, as `tagging.js:21-23`), then the existing "data only" line and `Items (JSON):`.
   No provider name, no provider-specific syntax. `SUGGEST_CACHE_VERSION` → 2.
4. **`candidatePool(items, { now, seed, weather?, occasion? })`.** Per role: sort by `id` (input-order independence),
   seeded Fisher–Yates with `mulberry32(seed)` (one generator per call, roles in `POOL_ROLES` order), then a stable sort
   by (cold → non-Hạ first) then (occasion-tagged first). Round-robin and cap unchanged. `wornGroup`/`byUnworn` deleted.
   `export const aiPoolSeed = (now, shuffles) => vnDayNumber(now) * 1000 + shuffles` where
   `vnDayNumber = Math.floor((now + VN_OFFSET_MS) / 86_400_000)`. `OutfitsModal` passes `aiPoolSeed(now, seed - now)`
   (`seed` starts at `now` and `shuffle()` adds 1), so the first tap of the day sends the same pool (same-day cache
   still hits, F-707.3) and every "Đổi gợi ý" sends a reshuffled pool.
5. **Rule-based `suggestOutfits`.** `Ranked` loses `tier`; rank order is (avoided, summerPenalty) after the seeded
   shuffle, as now. One-piece units unchanged. Top+bottom: walk `tops` in rank order; pair each with the first unused
   bottom in rank order where `fitsStyle([top, bottom])`; tops with no fitting bottom are skipped. If that yields no
   top+bottom unit while tops and bottoms exist and no one-piece unit exists, fall back to today's `top[k] + bottom[k]`
   pairing (A5). The `chosen` sort drops the tier criterion (avoided, then random key). Extras: for shoes, outer,
   accessory pick, starting at index `k % len`, the first item that keeps `fitsStyle([...main, ...picked, item])`;
   none fits → leave the piece out. Reasons: season / cold / hot / rain only.
6. **Copy.** Remove the two keys; `OutfitsModal.tsx:419-425` already maps remaining reasons, no change there.
7. Update tests, run all checks, manual 390px/dark check of rule cards via `pnpm dev`.

Rules: R1 untouched (no new data access; `candidatePool` stays pure). R5: wear values are only dropped, nothing stored.
R6: no new Vietnamese copy; labels → ids only via `COLOR_TO_DB`. R7: no cap/price/provider change. R8: all new pure
logic has unit tests. R9: no layout change; chips just lose two variants.

## Specialist input used
None (areas data, security: no consultant). The `security-ai-generated-code-auditor` review trigger fires at review
(`server/` changed).

## Assumptions
Ming please confirm (defaults in bold are what the plan builds):
- **A1. What counts as a "non-neutral colour".** Distinct colour ids across the whole outfit (main + outer + shoes +
  accessory) that are not one of the 7 neutrals and not `hoatiet`; the same accent on two pieces counts once; `hoatiet`
  is counted only by the pattern rule. An item is "patterned" when its colours include `hoatiet`. The same rule is used
  by the server check and the rule-based pairing.
- **A2. Pool seed.** `candidatePool` takes a seed = **UTC+7 day + number of "Đổi gợi ý" taps** in the open modal, not
  `Date.now()`. Reason: a time-based seed would give a new pool on every modal open and make the F-707.3 same-day cache
  miss (a new paid call each time) once a wardrobe has more than 20 eligible items.
- **A3. Cache invalidation.** `SUGGEST_CACHE_VERSION` 1 → 2, so outfits cached earlier the same day under the old
  wear-based prompt are not served after deploy. Cost: at most one extra paid suggestion per user on deploy day.
- **A4. Wear columns not loaded.** `loadSuggestCandidates` stops selecting `wear_count, last_worn` (defence in depth
  for D62 (1)). No behaviour change beyond that.
- **A5. Rule-based fallback.** When no top+bottom pair passes the colour rules (and no dress/set/áo dài exists), the
  rule-based cards fall back to today's pairing rather than showing nothing (AC 5 says "when a valid pairing exists").
  Extras (shoes/outer/accessory) that would break the rules are left out instead.
- **A6. Prompt wording.** The English prompt text in Approach 3 (with a colour-id legend) is the default; Gemini stays
  the only provider in this ticket, the text is written to work unchanged for Claude in F-712.2. The schema still caps
  the answer at 3 outfits; "consider about 6" is an instruction only. The prompt grows by roughly 1 KB, well inside the
  `KIND_CEILINGS.suggest` estimate (32 000 input tokens, `spendPrices.js:27`), so no price/estimate change.
- **A7. Hotspots.** F-711.6.3 (state `DONE`, not merged) also edits `src/features/outfits/OutfitsModal.tsx`,
  `OutfitsModal.test.tsx` and `copy.ts`; expect a rebase. F-712.2 and F-712.3 (next in the chain) will edit
  `outfitSuggest.js`, `suggestOutfits.js` and `suggest.ts` after this ticket.
- **A8. Unknown colour labels** (legacy free text not in `COLOR_TO_DB`) count as non-neutral in the rule-based check;
  the server only ever sees validated ids.
- **A9. Size.** About 350–450 changed lines (production ~200, tests ~200); within one cycle, no split.

## Blocking questions
None.

## Split proposal
None.
