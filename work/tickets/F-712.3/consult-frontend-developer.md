# Consult: frontend-developer, F-712.3 (dominant colour picker)

Read-only. Files read: ticket.md, `src/features/outfits/OutfitsModal.tsx`, `src/features/outfits/suggest.ts`, `src/data/aiOutfits.ts`, `src/data/mappers.ts`, `src/features/outfits/copy.ts`, `src/index.css` (3078-3121), `OutfitsModal.test.tsx` (grep), `work/backlog.md` (grep). Server files and D62 text not read. Note: the consultant read the backlog board on `main` (not updated by this session), so it saw F-712.1/F-712.2 as BACKLOG; both are merged. Re-read the current `suggest.ts` before planning exact edits.

## Findings
**Modal state and wiring (`OutfitsModal.tsx`)**
- Occasion is `useState<OccasionId | undefined>` (l.119), feeding `suggestOutfits` (useMemo 120-123), `candidatePool` (152-155), `aiKey` (l.160: `[poolKey, seasonId, cold, hot, rain, occasion ?? ""].join("|")`), the `suggester.suggest` input (`...(occasion ? { occasion } : {})`, l.205) and the effect deps (l.238).
- Occasion picker: `<fieldset className="outfit-occasion">` of radios styled `.outfit-occasion-chip` (l.296-312); CSS `src/index.css` ~3078-3121 (44px chips, `flex-wrap`, `:has(input:checked)` with `var(--green-ink)`; theme variables, dark mode for free).
- F-707.4 "AI only on explicit tap" works via `aiKey`: a key change leaves `aiOutcome` stale (`aiStale`, l.182); the AI is called only from the `aiRequest` effect (toggle, "Nhờ AI gợi ý", shuffle). Colours join `aiKey` and the deps only; no new call site. Tests at `OutfitsModal.test.tsx:831,904` cover the pattern for occasion.
- `pool` uses `aiPoolSeed(now, seed - now)`, so a same-day reopen sends the same pool. Colours are an input to `candidatePool` only and must not change the seed. Shuffle bumps the seed and sends `avoid`. The selection persists as plain state.

**Pool and rules (`suggest.ts`)**
- `candidatePool` shuffles per role then `.sort(summer || tagged)` (l.264; stable sort, shuffle is the tiebreak). Add `colorRank(i)` (0 if the item has a selected colour, else 1) after `summer`, before or after `tagged`. Choose deliberately and test: colour-first could push occasion-tagged items out of the 30-item cap. Round-robin and `AI_CANDIDATE_CAP` unchanged; neutrals and other colours stay. Reuse `itemColorIds(item)` from `style.ts`.
- `suggestOutfits`: `rank()` sorts by `avoided`, then `summerPenalty`; add a colour score. In `chosen` (l.201-207) add a comparator after `avoided` and before the random key: number of selected colours in `main`, descending ("prefer more", nothing dropped). Sorting tops/bottoms colour-first in `rank` covers pairing. Preferring colour in `pick()` for extras is optional ("main piece"). Optional "color" `OutfitReason` chip needs new copy in `COPY.reasons`: decide scope.
- `SuggestOptions` and the `eligibility` opts gain optional `colors?: readonly string[]` (ids); only `candidatePool` and `suggestOutfits` use it.
- `ruleRole` is not exported; export a pure helper (e.g. `presentColors(items)`) from `suggest.ts` reusing it, rather than duplicating the rule in the component.

**Labels and ids (R6)**
- `COLOR_TO_DB` (`src/data/mappers.ts` 125-142) maps label → id; `colors = Object.keys(COLOR_TO_DB)` in `src/constants/wardrobe.ts`; `Item.colors` holds labels.
- Collect labels via `presentColors`, exclude "Hoạ tiết" (`hoatiet`), keep `COLOR_TO_DB` key order, send ids. Put the exclusion in `src/constants/` (e.g. `OUTFIT_COLOR_EXCLUDED` or `outfitColorChoices(present)`) with a unit test; no hard-coded string in the component.
- Parity: server colour list must equal `Object.values(COLOR_TO_DB)`.

**Client request (`src/data/aiOutfits.ts`)**
- Input gains `colors?: string[]`; body adds `...(colors?.length ? { colors } : {})` following occasion (l.18, 72); omit when empty. Sort and dedupe in the modal, with a client safeguard.

**Selection state**
- `useState<string[]>([])` of ids, max 3. Effective selection = `selected ∩ choices`, so a vanished colour is dropped silently and never causes a 400. Checkboxes in a `<fieldset>` with a legend; at the limit disable unchecked chips and show a hint. No persistence.

**Copy (`copy.ts`)**
- Current `occasion: { label: "Dịp", any: "Tất cả" }` (l.38). Add e.g. `colors: { label: "Màu chủ đạo", any: "Tự do", max: "Tối đa 3 màu" }`. Colour names come from `COLOR_TO_DB` labels. Soft-fallback reason text comes from the server prompt. "Tự do" can be a reset chip like "Tất cả".

**Layout, 390px, dark mode (R9)**
- Up to 15 chips wrap. Reuse `.outfit-occasion` / `.outfit-occasion-chip` with a small colour dot bordered `1px solid var(--border)` (Trắng, Kem, Be vanish on light; Đen on dark). Keep 44px targets and `min-width: 0`; selected changes weight and border. Place after the occasion fieldset (after l.312), before the AI toggle. Verify both themes at 390px.

**Hotspots**
- F-711.6.x are merged, so no open conflict on `OutfitsModal.tsx`.

**Testability**
- `OutfitsModal.test.tsx` has `pickOcc(label)` (l.795, `getByRole("radio", {name})`); add `pickColor` with `getByRole("checkbox", {name})`.
- Modal tests: only present colours listed; Hoạ tiết excluded; 4th pick blocked; vanished colour pruned; picking makes no AI call; toggle call carries sorted `colors`; no `colors` key when none picked; changing colours after a result shows the stale note and rule cards; shuffle keeps the selection.
- `suggest.test.ts`: selected colour first within a role, neutrals present, same-seed determinism, `suggestOutfits` prefers more selected colours and still returns outfits when none match.
- `aiOutfits` client body test.

## Recommendations
1. AC1: export `presentColors` from `suggest.ts` and a colour-choices helper with the Hoạ tiết exclusion in `src/constants/`; checkbox fieldset (max 3, ids in state); `COPY.colors`.
2. AC3/AC4 client side: `colors` in suggester input and body; sorted ids in `aiKey` and effect deps; no new call site.
3. AC5: `colorRank` in the `candidatePool` sort; pass `colors` to `suggestOutfits` with soft comparators in `rank` and `chosen`.
4. Leave `aiPoolSeed` unchanged.
5. R6 labels ↔ ids only via `COLOR_TO_DB`; R8 tests above plus the server parity test.

## Risks
- Colour-first sorting could crowd occasion-tagged items out of the 30-item cap.
- A stale colour id in state would cause a 400 unless the selection is pruned.
- Few colours → near-empty picker; decide whether to hide it.
- Rebase conflicts in `suggest.ts`, `aiOutfits.ts` and server files.
- Hoạ tiết exclusion is UI-only unless the server rejects `hoatiet`.

## Open questions
1. Server rejects `hoatiet`, or accepts any `COLOR_TO_DB` id with only the UI hiding it? ("known ids" suggests UI-only.)
2. "Tự do" a visible reset chip or helper text?
3. Rule-based cards show a "colour matched" reason chip (extra copy)?
4. No eligible wardrobe colour: hide the picker or show it empty?
5. Reset the selection when the occasion changes? Recommended: no.
