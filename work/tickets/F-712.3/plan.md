Status: READY

# Plan — F-712.3: Dominant colour picker for outfit suggestions

## Scope summary
- `docs/feature-list.md:383`: "**F-712.3 Dominant colours:** pick 0–3 colours from the fixed list next to the occasion; soft preference; part of the cache key."
- `docs/feature-list.md:388` (F-712 AC): "Selected colours are validated against the fixed list (max 3) and never block a result."
- `work/decisions.md` D62 (7): "**Dominant colours.** The user may pick 0–3 dominant colours from the fixed colour list (no free text, no "Hoạ tiết"); it is a soft preference ("cố gắng có"), part of the cache key. Tone presets are not built."
- Ticket scope (all in scope): colour chips next to the occasion picker, 0–3, default none ("Tự do"), only colours present on active outfit-category items, no "Hoạ tiết"; `colors` in the suggest body (1–3 known ids, deduped, anything else 400); soft prompt line ("try to include", prefer more, never drop, say so in the reason); `candidatePool` puts items in a selected colour first; same-day cache key includes the sorted colour list; rule-based suggestions apply the same soft preference.
- Out of scope (ticket, D62): tone presets, free-text colours.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Picker shows only colours present in the active wardrobe, at most 3, no "Hoạ tiết", 390px + dark mode | `outfitColors.test.ts` (choices, order, Hoạ tiết excluded, normalise/limit); `suggest.test.ts › presentColorIds`; `OutfitsModal.test.tsx` colour-picker tests (only present colours, "Tự do" checked on open, 4th chip disabled, hint text, hidden with 0 colours). 390px/dark: code inspection of the new CSS (only theme variables, `flex-wrap`, `min-width: 0`, 44px targets, swatch border `var(--border)`); visual check is under Ming verification. |
| 2 | Server accepts 0–3 known colour ids; rejects unknown ids, `hoatiet`, more than 3, empty array, non-arrays with 400 | `outfitSuggest.test.ts › parseSuggestBody colors …` tests; `suggestOutfits.test.ts › colors: invalid body -> 400 before any reserve`. |
| 3 | Prompt names the selected colours as a soft preference; no user text reaches the prompt | `outfitSuggest.test.ts › buildSuggestPrompt colour line …` (line present once, ids only, sorted, soft wording; absent and byte-identical when no colours; ids outside `SUGGEST_COLORS` never appear); `suggestOutfits.test.ts › colors appear in the sent prompt`. |
| 4 | Requests differing only in colours do not share a cache entry; same colours in another order do | `suggestCache.test.ts › fingerprint includes sorted colours …`; `suggestOutfits.test.ts › cache: different colours miss, same colours in another order hit`. |
| 5 | With a selected colour, pooled candidates in that colour come before others of the same role | `suggest.test.ts › candidatePool puts selected-colour items first within a role …` |
| 6 | Checks green | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` all pass (impl-log). |

## Ming verification after merge
- On the deployed app (real provider): pick Navy + Trắng, tap "Gợi ý bằng AI", check the outfits feature the colours where possible and that a reason says so when none fits. Repeat the same request: served from cache (0 credits). Change only the colour order of the same pair (deselect/reselect): still a cache hit.
- Visual check of the colour picker at a 390px viewport in light and dark mode (white/cream swatches visible on light, black/navy visible on dark; chips wrap, the AI switch stays reachable).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/outfitSuggest.js` | `SUGGEST_LIMITS.colors = 3` (l.8-17); new `SUGGEST_COLORS = COLOR_IDS.filter((c) => c !== SUGGEST_PATTERN_COLOR)` (after l.47); `parseSuggestBody` (l.81-125) accepts optional `colors`, returns `colors: string[]` (sorted, deduped; `[]` when absent); `buildSuggestPrompt` (l.146-202) ctx gains `colors?`, adds one soft-preference rule line after the "Colors:" rule (l.189) only when non-empty | AC2, AC3 | **Yes** |
| `server/ai/suggestOutfits.js` | Destructure `colors` (l.82); `suggestFingerprint(rows, colors)` in `cacheKey` (l.91-96); pass `colors` to `buildSuggestPrompt` (l.112-117); idempotency hash adds `...(colors.length ? { colors } : {})` (l.143-149); header comment (l.5-9) mentions colours | AC3, AC4 | **Yes** |
| `server/ai/suggestCache.js` | `suggestFingerprint(rows, colors = [])` (l.19-34) hashes `{ v, items, ...(colors.length ? { colors: [...colors].sort() } : {}) }`; header comment (l.2-5) mentions colours. `SUGGEST_CACHE_VERSION` stays 2 (A9) | AC4 | **Yes** |
| `server/ai/spendPrices.js` | `KIND_CEILINGS.suggest.inputTokens` (l.26) set to the re-derived worst case, only if the rounding moves (A10) | F-712.2 ceiling guard | **Yes** |
| `server/README.md` | l.186: add `colors?` to the body shape (1–3 of the 15 colour ids, no `hoatiet`, 400 otherwise; one soft prompt line; part of the cache key) | Contract doc | **Yes** |
| `server/ai/outfitSuggest.test.ts` | Body + prompt tests; update the `toEqual` value at l.29-38 with `colors: []` | AC2, AC3 | **Yes** |
| `server/ai/suggestOutfits.test.ts` | Route tests: 400, prompt, cache, idempotency (extend near l.362-395 and l.766-785) | AC2-AC4 | **Yes** |
| `server/ai/suggestCache.test.ts` | Fingerprint tests | AC4 | **Yes** |
| `server/ai/spendPrices.test.ts` | Worst case (l.172-197) passes `colors` = the 3 longest `SUGGEST_COLORS` ids | F-712.2 ceiling | **Yes** |
| `server/ai/parity.test.ts` | `SUGGEST_COLORS` equals client `OUTFIT_COLOR_IDS`; `SUGGEST_LIMITS.colors === MAX_OUTFIT_COLORS` (next to l.98-106) | Ticket tech note "parity test" | **Yes** |
| `src/constants/outfitColors.ts` (new) | `MAX_OUTFIT_COLORS = 3`; `OUTFIT_COLOR_IDS` = `Object.values(COLOR_TO_DB)` minus `"hoatiet"` (COLOR_TO_DB order); `outfitColorChoices(present: ReadonlySet<string>): { id: string; label: string }[]` (labels via `COLOR_FROM_DB`, R6); `normalizeOutfitColors(selected, allowed): string[]` (dedupe, keep only allowed, sort, first 3) | AC1, R6 (labels ↔ ids only through mappers/constants) | No |
| `src/constants/outfitColors.test.ts` (new) | Unit tests of the above | R8 | No |
| `src/features/outfits/suggest.ts` | `SuggestOptions.colors?` (l.67-74); `OutfitReason` gains `"color"` (l.59); `Suggestion.colorMiss: boolean` (l.61-66); export `presentColorIds(items)` reusing `ruleRole` (l.155-160) + `itemColorIds`; colour comparator in `rank` (l.171-178) and `chosen` (l.201-209); `"color"` reason (l.223-232); `candidatePool` opts + comparator (l.251-265) | AC1, AC5, rule-based soft preference | No |
| `src/features/outfits/suggest.test.ts` | Pool ordering, rule preference, determinism, no-colour parity | AC5, R8 | No |
| `src/data/aiOutfits.ts` | `AiSuggestInput.colors?: string[]` (l.10-19); destructure (l.53); body `...(colors?.length ? { colors } : {})` after occasion (l.72) | AC3 client side | No |
| `src/data/aiOutfits.test.ts` | Body has `colors` when given, no key when empty/absent | R8 | No |
| `src/features/outfits/ColorPicker.tsx` (new) | Fieldset of checkbox chips ("Tự do" + choices, swatch + label), limit hint; props `choices`, `selected`, `onChange` | AC1; keeps the hotspot modal diff small (UX consult) | No |
| `src/features/outfits/OutfitsModal.tsx` | Colour state, choices, normalised `colors` into `suggestOutfits` (l.119-123), `candidatePool` (l.152-155), `aiKey` (l.160), suggest input (l.198-206), effect deps (l.226-239); render `<ColorPicker>` after the occasion fieldset (after l.312); rule-card "color" chip (l.420-428 works through `COPY.reasons[r]`) and no-match note next to the fallback note (l.379-381) | AC1, AC3, AC4 client side | No |
| `src/features/outfits/OutfitsModal.test.tsx` | Picker and wiring tests (after the F-707.4 block, l.794-965) | AC1, R8 | No |
| `src/features/outfits/copy.ts` | `colors: { label, any, hint, full, noMatch }` next to `occasion` (l.38); `reasons.color` (l.20-26); `ai.stale` (l.45) mentions colour | R6, AC1 | No |
| `src/features/outfits/copy.test.ts` | Reasons-key test (l.15-19) gains `"color"`; new colour copy asserted | R8 | No |
| `src/index.css` | After l.3121: `.outfit-color-chip` modifier (swatch, gap, disabled dim), `.outfit-color-swatch`, `.outfit-color-hint` | AC1, R9 | No |

## Data model / migration
None. The cache key change is inside the existing `fingerprint` column (64-hex hash) of `suggest_cache`; the `occasion` column check `^[a-z_]{1,32}$` (`db/migrations/20261201120000_suggest_cache.sql:16`) is not touched (A8).

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| POST | `/api/ai/suggest-outfits` | Existing `{ candidateIds, season, weather, avoidIds?, occasion? }` plus optional `colors`: array of 1–3 strings, each in `SUGGEST_COLORS` (the 15 `COLOR_IDS` without `hoatiet`); duplicates are deduped after the length check; key absent = no colours. Exact-keys rule unchanged (any other key 400). Body limit 8 KB unchanged. | Unchanged `{ outfits: [{ itemIds, reason }] }` | 400 `bad_request` for `colors` not an array, `[]`, more than 3 entries, a non-string, an unknown id, `hoatiet`, a label ("Navy"/"Trắng"), wrong case; same-key replay with different colours 400 (idempotency hash mismatch); others unchanged | Signed-in user (unchanged) |

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/outfitSuggest.test.ts › parseSuggestBody accepts 1–3 colour ids, sorts and dedupes; absent -> colors []` | AC2 (`["trang","navy"]` → `["navy","trang"]`; `["navy","navy"]` → `["navy"]`; with occasion and avoidIds) |
| `server/ai/outfitSuggest.test.ts › parseSuggestBody rejects bad colours` | AC2: `[]`, 4 ids, 4 entries that dedupe to 3, `"navy"`, `null`, `{}`, `[5]`, `["hoatiet"]`, `["Navy"]`, `["NAVY"]`, `["Trắng"]`, `["navy "]`, `["__proto__"]`, `["toString"]` → bad |
| `server/ai/outfitSuggest.test.ts › SUGGEST_COLORS is COLOR_IDS without hoatiet; limit 3` | AC2 |
| `server/ai/outfitSuggest.test.ts › worst-case body (30 + 40 uppercase uuids, occasion, 3 longest colours) is under bodyBytes` | Body byte limit |
| `server/ai/outfitSuggest.test.ts › buildSuggestPrompt without colours is byte-identical to the call without the key` | AC3, A9 (no cache version bump) |
| `server/ai/outfitSuggest.test.ts › buildSuggestPrompt colour line: once, after the Colors rule, sorted ids, soft wording ("try", "never drop"/"still return"), says so in the reason` | AC3 |
| `server/ai/outfitSuggest.test.ts › buildSuggestPrompt ignores colour values outside SUGGEST_COLORS and keeps at most 3` | AC3 (defence in depth; no free text even if called directly) |
| `server/ai/suggestOutfits.test.ts › colors: invalid body -> 400 before any reserve` | AC2 |
| `server/ai/suggestOutfits.test.ts › colors appear in the sent prompt; no colors -> no colour line` | AC3 |
| `server/ai/suggestOutfits.test.ts › cache: different colours miss and pay; same colours in another order hit; no colours vs colours miss` | AC4 |
| `server/ai/suggestOutfits.test.ts › replay same key with different colours -> 400; same colours (other order) -> stored result, one call` | Idempotency hash |
| `server/ai/suggestCache.test.ts › fingerprint: colours change it, order does not, [] equals the old two-argument value` | AC4, A9 |
| `server/ai/spendPrices.test.ts › KIND_CEILINGS.suggest.inputTokens covers the true worst case …` (existing, extended with 3 longest colours) | F-712.2 ceiling ≤ 32,000 |
| `server/ai/parity.test.ts › outfit colour ids and limit equal the client` | Parity |
| `src/constants/outfitColors.test.ts › OUTFIT_COLOR_IDS is COLOR_TO_DB order without hoatiet` | AC1 |
| `src/constants/outfitColors.test.ts › outfitColorChoices keeps order, maps labels, drops hoatiet and unknown ids, [] for empty` | AC1, R6 |
| `src/constants/outfitColors.test.ts › normalizeOutfitColors dedupes, drops ids not allowed, sorts, caps at 3` | AC1 (vanished colour pruned) |
| `src/features/outfits/suggest.test.ts › presentColorIds: active outfit-role items only (not stored, bikini, other), known ids only, includes hoatiet as data` | AC1 |
| `src/features/outfits/suggest.test.ts › candidatePool puts selected-colour items first within a role, other colours and neutrals still present` | AC5 |
| `src/features/outfits/suggest.test.ts › candidatePool: occasion-tagged first, then colour; same seed same pool; no colours = previous order` | AC5, A6, seed unchanged |
| `src/features/outfits/suggest.test.ts › suggestOutfits prefers outfits with more selected colours in the main pieces and adds the "color" reason` | Rule-based soft preference |
| `src/features/outfits/suggest.test.ts › suggestOutfits with a colour nobody has: same outfits as without colours, colorMiss true, no "color" reason` | "never drop", A4 |
| `src/features/outfits/suggest.test.ts › suggestOutfits without colours is unchanged (same result as before for a fixed seed), colorMiss false` | Regression |
| `src/data/aiOutfits.test.ts › body carries colors when given; no colors key when empty or absent` | AC3 client |
| `src/features/outfits/OutfitsModal.test.tsx › colour picker: Tự do + only present colours as checkboxes, Hoạ tiết never shown, Tự do checked on open` | AC1 |
| `src/features/outfits/OutfitsModal.test.tsx › colour picker hidden when no eligible item has a pickable colour` | A5 |
| `src/features/outfits/OutfitsModal.test.tsx › after 3 colours the other chips are disabled and the hint says full; deselecting re-enables; Tự do clears all` | AC1, A2 |
| `src/features/outfits/OutfitsModal.test.tsx › picking colours makes no AI call (AI off and on)` | F-707.4 |
| `src/features/outfits/OutfitsModal.test.tsx › toggle-on call carries sorted colors and the colour-ordered pool; no colors key when none picked` | AC3, AC5 wiring |
| `src/features/outfits/OutfitsModal.test.tsx › colour change while an AI result is shown: stale note, rule cards, no call; occasion change keeps the colour selection` | aiKey, A7 |
| `src/features/outfits/OutfitsModal.test.tsx › rule cards: "color" chip on matching outfits; no-match note when none matches` | A4 |
| `src/features/outfits/copy.test.ts › reasons keys include color; colour copy texts` | R6 |

## Approach
1. **Server vocabulary + body (High).** `outfitSuggest.js`: add `SUGGEST_LIMITS.colors = 3` and `SUGGEST_COLORS`. In `parseSuggestBody` add `withColors = Object.hasOwn(o, "colors")` to the exact-keys list (same pattern as `occasion`, l.90-101). Validate: `Array.isArray`, `1 <= length <= SUGGEST_LIMITS.colors` on the raw array, every entry `typeof === "string"` and `SUGGEST_COLORS.includes(x)`; value `[...new Set(v)].sort()`; absent → `[]`. Update the JSDoc return type (l.84).
2. **Prompt (High).** `buildSuggestPrompt` ctx gains `colors?: string[]`; inside, `const preferred = allowList(ctx.colors ?? [], SUGGEST_COLORS).sort().slice(0, SUGGEST_LIMITS.colors)` (built only from fixed ids). When non-empty, insert right after the "- Colors: …" rule (l.189) one line, e.g.
   `- Preferred colors (soft): ${preferred.join(", ")}. Try to feature at least one of them in a main piece (dress / set / ao_dai, top or bottom) of each outfit, preferring outfits with more of them, within the rules above. Never return a worse outfit just to include them; if no good outfit has them, still return the best outfits and say so in the reason.\n`
   No user text; the ids are explained by the existing "Color ids:" legend (l.197). Without colours the prompt is byte-identical to today.
3. **Cache + idempotency (High).** `suggestFingerprint(rows, colors = [])` adds `colors` (sorted copy) to the hashed object only when non-empty. `suggestOutfits.js` passes `colors` to the fingerprint, the prompt and the `getInput` hash (only when non-empty, like `occasion`). No version bump (A9). The runtime size guard (l.120-125) is unchanged and now measures the colour line too.
4. **Ceiling (High).** In `spendPrices.test.ts:183-188` pass `colors: [...SUGGEST_COLORS].sort((a, b) => b.length - a.length).slice(0, 3)` (xanhduong, xanhla, trang + the line text). Run the test; if `needed` rounds above 26,000, set `KIND_CEILINGS.suggest.inputTokens` (l.26) to exactly `needed`; assert stays ≤ 32,000 (expected 26,000 or 27,000). Record the derived number in impl-log.
5. **Client constants (R6).** New `src/constants/outfitColors.ts` (pure; imports only `@/data/mappers`). Exclusion by id `"hoatiet"` (no Vietnamese literal in components).
6. **Rule logic (`suggest.ts`, R8).** Export `presentColorIds(items): Set<string>` = colour ids (via `itemColorIds`, only ids in `Object.values(COLOR_TO_DB)`) of items with a non-null `ruleRole`. Let `sel = new Set(opts.colors ?? [])`, `hit(i) = itemColorIds(i).some((c) => sel.has(c)) ? 0 : 1`.
   - `rank`: comparator `avoided || summerPenalty || colorMiss` (colour after weather; rand consumption unchanged).
   - `chosen`: after the `avoided` term add `count(b) - count(a)` where `count(u)` = number of distinct selected ids across the unit's main items; then the random key.
   - Reasons: push `"color"` when `sel.size && main.some(hit === 0)`. `colorMiss = sel.size > 0 && outfits.length > 0 && !outfits.some(o => o.reasons.includes("color"))`. Extras (`pick`) unchanged (A11).
   - `candidatePool`: comparator `summer || tagged || colorMiss` (A6). Seed, shuffle, round-robin, cap unchanged.
   With no colours every comparator term is 0, so outputs equal today's.
7. **Data client.** `aiOutfits.ts` passes `colors` through (omitted when empty).
8. **UI.** `ColorPicker.tsx`: `<fieldset className="outfit-occasion outfit-color">` with legend `COPY.colors.label`; first chip "Tự do" (checkbox, `checked={selected.length === 0}`, onChange → `onChange([])`); then each choice as `<label className="outfit-occasion-chip outfit-color-chip">` with a hidden checkbox (existing pattern), `<i className="outfit-color-swatch" aria-hidden style={{ background: colorMap[label] }} />` and the label text; unselected chips `disabled` when `selected.length >= MAX_OUTFIT_COLORS`; hint `<p className="outfit-color-hint" aria-live="polite">` = `COPY.colors.hint` or `COPY.colors.full` at 3 (A3). Returns `null` when `choices` is empty (A5).
   `OutfitsModal.tsx`: `const [colorSel, setColorSel] = useState<string[]>([])`; `colorChoices = useMemo(() => outfitColorChoices(presentColorIds(items)), [items])`; `colors = useMemo(() => normalizeOutfitColors(colorSel, colorChoices.map(c => c.id)), …)`; pass `colors` to `suggestOutfits`, `candidatePool`, `aiKey` (`colors.join(",")` appended), the suggest input (`...(colors.length ? { colors } : {})`) and the effect deps. Toggling sets state from the effective `colors` (pruned). No new AI call site (F-707.4). Under the fallback note: `{colorMiss && !showAi && <p className="outfit-fallback-note">{COPY.colors.noMatch}</p>}`.
9. **Copy (R6).** `COPY.colors = { label: "Màu chủ đạo", any: "Tự do", hint: "Chọn tối đa 3 màu", full: "Đã chọn 3/3 màu, bỏ bớt để chọn màu khác", noMatch: "Chưa có bộ nào có màu bạn chọn, đây là gợi ý gần nhất." }`; `reasons.color = "Có màu bạn chọn"`; `ai.stale = "Thời tiết, dịp hoặc màu đã đổi. Bấm “Nhờ AI gợi ý” để AI gợi ý lại."` (tests reference the constant).
10. **CSS (R9).** Reuse `.outfit-occasion` / `.outfit-occasion-chip`; add `.outfit-color-chip { gap: 6px; padding: 0 12px }`, `.outfit-color-swatch { width: 16px; height: 16px; border-radius: 50%; border: 1px solid var(--border); flex: none }`, `.outfit-color-chip:has(input:disabled) { opacity: .5; cursor: not-allowed }`, `.outfit-color-hint { margin: 4px 0 0; color: var(--muted); font-size: 12px; flex-basis: 100% }`. Theme variables only, so dark mode follows.
11. Checks; record the ceiling derivation and the manual 390px/dark notes in impl-log.

Rules: R1 (only through `AiOutfitSuggester`; no fetch in components), R6 (labels ↔ ids via `COLOR_TO_DB`/`COLOR_FROM_DB` and `src/constants/outfitColors.ts`; copy in `copy.ts`), R7 (stay in this file list), R8 (tests above), R9 (CSS above + Ming visual), D62(1) (no wear data anywhere; colour only re-orders), D62(7) (no free text, no Hoạ tiết, soft, cache key).

## Specialist input used
- frontend-developer: adopted `presentColors` export from `suggest.ts` reusing `ruleRole` (as `presentColorIds`); exclusion helper in `src/constants/`; checkbox fieldset with ids in state; effective selection = selected ∩ choices (prune, never 400); colours in `aiKey` + deps only, no new call site; `aiPoolSeed` unchanged; `colorRank` in `candidatePool`; comparators in `rank` and `chosen`; client omits empty `colors`; `pickColor` test helper. Rejected/adjusted: its line numbers were re-read on current `main` (F-712.1/.2 merged); colour placed **after** `tagged` in the pool sort (its own risk note about crowding out occasion items).
- ux-architect: adopted separate fieldset below the occasion, above the AI switch; "Tự do" first chip that clears; checkboxes with hidden-input pattern; swatch `<i aria-hidden>` with `1px var(--border)`; disable at 3 with a visible hint; hide with 0 colours; rule reason chip + no-match note; copy texts; separate `ColorPicker` component. Adjusted: the hint uses `aria-live="polite"` without `role="status"`, because existing modal tests query the AI note with `getByRole("status")` and a second status would break them.

## Assumptions
- **A1** The server rejects `hoatiet` (D62(7) "no "Hoạ tiết"" is a rule of the feature, not only of the UI). `SUGGEST_COLORS` = `COLOR_IDS` minus `hoatiet`; parity with the client `OUTFIT_COLOR_IDS`.
- **A2** "Tự do" is a visible first chip (checkbox), checked when no colour is selected; tapping it clears the selection; it is never checked together with a colour.
- **A3** At 3 colours the unselected chips are disabled and a visible hint changes to the "full" text (`aria-live="polite"`, no `role="status"`).
- **A4** Rule-based cards get a "Có màu bạn chọn" reason chip when a main piece has a selected colour, and one no-match note when no rule outfit does. AI cards rely on the model's reason (prompt asks it to say so); no client-side colour chip on AI cards.
- **A5** The colour fieldset is hidden when no active outfit-category item has a pickable colour.
- **A6** `candidatePool` order within a role: not-summer-in-cold first, then occasion-tagged, then selected colour, then the seeded shuffle. AC5 holds among items equal on the first two keys (and fully when no occasion is set and it is not cold). In `suggestOutfits.rank`: avoided, summer penalty, then colour.
- **A7** No persistence of the selection (session state of the open modal). Changing the occasion does not reset colours. Shuffle keeps colours.
- **A8** No migration: colours are folded into the `fingerprint` hash (only when non-empty), not into a new column or the `occasion` column.
- **A9** `SUGGEST_CACHE_VERSION` stays 2: with no colours both the prompt and the fingerprint are byte-identical to today, so existing same-day rows stay valid; any colour request hashes differently.
- **A10** The ceiling worst case adds the 3 longest allowed ids; `inputTokens` is changed only if the rounded need moves (expected 26,000 or 27,000, must be ≤ 32,000). The estimate per call grows at most by the 1,000-token step.
- **A11** The rule preference applies to main pieces only (ticket: "in a main piece"); shoes/outer/accessory picking is unchanged.
- **A12** Body `colors: []` is 400 (ticket: "1–3 known ids … anything else is 400"); "0 colours" is the key left out, which the client always does. Duplicates within ≤3 entries are deduped, not rejected (ticket: "deduped").
- **A13** Server and client sort colours lexicographically by id (canonical for prompt, cache and idempotency hash).
- **A14** Colours present = from `ruleRole` items (active, outfit categories), not narrowed by season/weather/occasion, so the picker does not jump when weather loads.
- **A15** The colour-matching uses `itemColorIds` (labels via `COLOR_TO_DB`); legacy free-text colours never match a selected id.
- Hotspots: `OutfitsModal.tsx` (ticket note: also edited by F-711.6.x, which are merged; no open ticket edits it now). No other ticket in `IN_PROGRESS`/`REVIEW` touches these files; F-1201.1 (DONE) is AI settings and does not touch the suggest files.
- Size: about 250 changed production lines plus tests; one implement/review cycle.

## Blocking questions
None.

## Split proposal
None.
