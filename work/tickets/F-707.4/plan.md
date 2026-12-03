Status: READY

# Plan — F-707.4: Occasion picker; AI runs only on an explicit tap

## Scope summary
`docs/feature-list.md` E7, F-707 (lines 320-332):
- Line 324: "**F-707.4 Occasion UI:** occasion picker in the outfits modal; AI runs only on an explicit action."
- Line 332 (the AC this ticket owns): "Changing weather or place never triggers a paid call by itself. Today the modal calls the AI automatically on these changes; this must be removed."
- Line 331 (behaviour the UI must keep): "The existing shuffle action is a new AI suggestion (1 credit) and replaces the cached result."
- Line 382, OQ-7, answered by Ming 2026-11-22: "the proposed list, mapped from category and tags" ("Đi làm", "Đi chơi", "Hẹn hò", "Dự tiệc", "Du lịch"). F-707.1 (MERGED) put them in `src/constants/occasions.ts:2-12` (`OCCASION_IDS`, `OCCASION_LABELS`, `isOccasionId`), and the rule filter is in `src/features/outfits/occasion.ts`.

`work/decisions.md`:
- D52 (line 61): "F-707.4 (AI only on an explicit action) ships before or with them, so no user is charged without tapping."
- D55 (line 64): F-706.4 is already on `main` (MERGED). "No release that contains F-706.4 is cut until F-706.7 and F-707.4 are in the same release (or earlier)". So this ticket is one of the items blocking a release.
- D53 (line 62): "cached result ... 0; ... new AI suggestion (incl. shuffle) 1". No price is shown in this ticket; credit display is F-706.7 (ticket: out of scope).

Ticket scope:
- "Occasion picker (the five OQ-7 values) in the outfits modal; the rule-based set follows the chosen occasion."
- "Remove the automatic AI call on pool, weather or seed changes; AI runs only on an explicit action (toggle-on tap or "Đổi gợi ý")."
- "Send `occasion` through the `aiOutfits` client (R1)."

Out of scope: credit display (F-706.7), chibi view (F-709.3), free-text occasions.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | The user can pick one of the five occasions, and the rule-based suggestions follow it | `OutfitsModal.test.tsx › occasion picker: "Tất cả" plus the five OCCASION_LABELS as radios, "Tất cả" checked on open` and `› picking Hẹn hò shows only items that fit it; Tất cả restores the full set`. Picking an occasion also changes the AI pool: `› AI tap after picking an occasion sends the occasion pool ids` |
| 2 | Changing weather or place never triggers a paid call by itself (modal test with a fake client that counts calls) | `› no call: AI on with a result, then place change to different weather flags → 0 more calls, rule cards, stale note`, `› no call: occasion change while an AI result is shown`, `› no call: place change from off to a place while AI is on`. Each test asserts `ai.outfits.suggest` call count |
| 3 | The AI is called only after an explicit tap, and the selected occasion is sent | `› toggle-on tap: exactly 1 call carrying the selected occasion`, `› no occasion picked: the input has no occasion key`, `› shuffle with AI on: 1 call per tap with avoidIds`, `› stale: tapping Nhờ AI gợi ý makes 1 call without avoidIds and with the current occasion`. Client: `aiOutfits.test.ts › sends occasion only when set` |
| 4 | Works at 390px and in dark mode (R9; one-off Playwright check, D42). Vietnamese copy stays in one place per feature (R6) | One-off Playwright script outside the repo (D42), recorded in impl-log: at 390x844, light and dark, the picker wraps with no horizontal overflow (`scrollWidth <= clientWidth` on `.outfit-body`), every chip is at least 44px tall, the checked chip and the focus ring are visible (computed colours differ from unchecked), and the stale note plus the "Nhờ AI gợi ý" button are visible. R6: reviewer greps the diff and finds no Vietnamese string literal outside `src/features/outfits/copy.ts`; occasion labels come from `OCCASION_LABELS` |
| 5 | All checks pass (format, typecheck, test, build) | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` all green, recorded in impl-log |

## Ming verification after merge
- After F-707.2, F-707.3 and this ticket are deployed together (D52/D55 release rule): open "Hôm nay mặc gì?" and turn AI on, then change the place to one with different weather. No new AI request is made (the credit balance does not move) and the stale note appears. Tap "Nhờ AI gợi ý" twice on the same day without changing anything: the balance drops by 1, not 2 (F-707.3 cache). Hosted service plus real credits, so only Ming can check this.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/features/outfits/OutfitsModal.tsx` | Add `occasion` state and the picker (under the weather row, above the AI toggle, lines ~184-209). Pass `occasion` to `suggestOutfits` (line 100) and `candidatePool` (line 109). Replace the auto-call effect (lines 113-156) with an explicit request flow (toggle-on, shuffle, stale "Nhờ AI gợi ý"). Remove `seed` from the AI key (line 115) and add `occasion`. Add the stale note and button | AC 1-3 | No |
| `src/features/outfits/copy.ts` | Add `occasion: { label: "Dịp", any: "Tất cả" }`, plus `ai.stale` and `ai.run` (see Approach) | R6, one copy file per feature | No |
| `src/data/aiOutfits.ts` | `AiSuggestInput` (lines 8-15) gets `occasion?: OccasionId`. The body (lines 63-68) spreads `...(occasion ? { occasion } : {})`, and the destructuring at line 49 adds `occasion` | AC 3; F-707.2 contract (key left out when there is no occasion; `null` is rejected) | No |
| `src/data/aiOutfits.test.ts` | Add one test next to "sends avoidIds only when non-empty" (line 84) | R8 | No |
| `src/features/outfits/OutfitsModal.test.tsx` | Update the F-704.5 tests (lines 189-553) for the explicit flow, and add the picker and call-counting tests below | AC 1-3, R8 | No |
| `src/index.css` | After `.outfit-ai-toggle` (lines 3037-3055): `.outfit-occasion` (a fieldset reset with a wrapping flex row, gap 6px) and `.outfit-occasion-chip` (min-height 44px, `--border` / `--surface` / `--muted`, checked state `--green-ink` border and text as in `.outfit-chip--ai` lines 3070-3074, and a `:has(input:focus-visible)` outline like line 3052). Add `.outfit-ai-run` only if `Btn` needs spacing | R9 | No |

No other files. `src/App.tsx:301-311` needs no change, because the modal owns its state (consult). No server file is touched.

## Data model / migration
None.

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| POST | `/api/ai/suggest-outfits` | No change on the server. The client now sends the optional `occasion` key defined by F-707.2 (one of `di_lam`, `di_choi`, `hen_ho`, `du_tiec`, `du_lich`), only when an occasion is picked, and never `null`. `avoidIds` is sent only from "Đổi gợi ý" (non-empty), which F-707.3 treats as a shuffle | Unchanged `200 { outfits }` | Unchanged | Unchanged |

What the client sends (this is what F-707.3's cache depends on):
- Toggle-on tap and the stale "Nhờ AI gợi ý" tap send no `avoidIds`, so the request can hit the same-day cache (0 credits).
- "Đổi gợi ý" with AI on always sends non-empty `avoidIds`, so it is a paid shuffle that replaces the cached row. The button only renders when `outfits.length > 0`, so the avoid list is never empty.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `src/data/aiOutfits.test.ts › sends occasion only when set` (`undefined` → no `occasion` key in the body; `"hen_ho"` → `occasion: "hen_ho"`; the other keys are unchanged) | AC 3, F-707.2 contract |
| `src/features/outfits/OutfitsModal.test.tsx › occasion picker: "Tất cả" plus the five OCCASION_LABELS as radios, "Tất cả" checked on open` (shown with and without the `ai` and `weather` props) | AC 1 |
| `› picking Hẹn hò shows only items that fit it; Tất cả restores the full set` (3 `Đầm` tagged `"Đi làm"`, 3 `Đầm` tagged `"Hẹn hò"`, with diacritics in the tags) | AC 1, domain focus (diacritics) |
| `› picking an occasion makes no call (AI off and AI on)` | AC 2/3 |
| `› toggle-on tap: exactly 1 call carrying the selected occasion` (pick `Dự tiệc`, then turn on → `input.occasion === "du_tiec"`, `candidateIds` equals `candidatePool(items, { now, occasion: "du_tiec" })` ids) | AC 3, AC 1 (pool follows) |
| `› no occasion picked: the input has no occasion key` (`"occasion" in input === false`) | AC 3, contract |
| `› no call: AI on with a result, then place change to different weather flags → 0 more calls, rule cards (no AI chip), stale note shown` | AC 2 |
| `› no call: place change from off to a place while AI is on` (place `""` → `da-lat`, weather resolves with cold/rain) | AC 2 |
| `› no call: occasion change while an AI result is shown → stale note, rule cards for the occasion` | AC 2 |
| `› no call after an AI error when weather changes` | AC 2 |
| `› stale: tapping Nhờ AI gợi ý makes 1 call without avoidIds and with the current weather flags and occasion; AI cards come back` | AC 3, cache-friendly request |
| `› stale, then back to the original weather: the AI cards show again with no call` (the key matches the stored outcome) | AC 2, no needless spend |
| `› shuffle with AI on: 1 call per tap with avoidIds` (existing test at line 358, kept; additionally assert exactly 2 calls after 1 toggle and 1 shuffle) | AC 3, F-707.3 shuffle signal |
| `› shuffle with AI off: rule set changes, 0 calls` | AC 2 (seed change never calls) |
| `› toggle-on while weather is loading: no call until the weather arrives, then exactly 1 call with its flags; a later weather change makes no call` (adapts the existing test at line 499) | AC 2/3, tap deferred to the weather wait |
| `› toggle-on with too few candidates: no call, and adding nothing later fires nothing` (existing line 489, plus a rerender with more items → still 0 calls) | No stray pending request |
| Existing F-704.5 tests (lines 258-553) keep their names and assertions. They already tap the toggle (`turnOn`), so most need no change. `"AI on: sends pool ids…"` keeps `avoidIds: []` | Regression |

## Approach
1. **Client** (`src/data/aiOutfits.ts`): add `occasion?: OccasionId` (import the type from `@/constants/occasions`) with a JSDoc line ("left out when none; the server rejects null"). Destructure it at line 49 and add `...(occasion ? { occasion } : {})` after the `avoidIds` spread. Add the test.
2. **Copy** (`src/features/outfits/copy.ts`):
   - `occasion: { label: "Dịp", any: "Tất cả" }`.
   - `ai.run: "Nhờ AI gợi ý"`.
   - `ai.stale: "Thời tiết hoặc dịp đã đổi. Bấm “Nhờ AI gợi ý” để AI gợi ý lại."` (or the shorter form from the UX consult; the implementer picks one, and it lives only here).
   - Occasion labels are read from `OCCASION_LABELS` (`src/constants/`, R6) and are not copied.
3. **Picker** (`OutfitsModal.tsx`):
   - `const [occasion, setOccasion] = useState<OccasionId | undefined>(undefined);` The picker is not persisted (consult open question 3: not in scope).
   - Render it after the weather block and before the toggle:
     - a `<fieldset className="outfit-occasion">` with `<legend>{COPY.occasion.label}</legend>`;
     - one `<label className="outfit-occasion-chip">` per option: a "Tất cả" option (`value=""`), then `OCCASION_IDS.map(id => OCCASION_LABELS[id])`;
     - each label wraps a visually hidden native `<input type="radio" name="outfit-occasion">`. Native radios give arrow-key handling and the radio role for free.
   - `onChange` calls `setOccasion(isOccasionId(v) ? v : undefined)`. This is the only place an untyped string meets the enum.
   - The picker is shown whenever the modal body is (including while the weather loads). Changing it never touches AI state.
   - `suggestOutfits(items, { now, seed, avoid, weather: w, occasion })` and `candidatePool(items, { now, weather: w, occasion })`. Add `occasion` to both `useMemo` deps.
4. **Explicit AI flow** (replaces lines 113-156):
   - `aiKey = [poolKey, seasonId, cold, hot, rain, occasion ?? ""].join("|")`. `seed` is removed: a seed change no longer means a new request, and the shuffle tap requests one explicitly.
   - State:
     - `aiRequest: { avoid: string[] } | null`, a tap waiting to be sent;
     - `aiPendingKey: string | null`, a call in flight;
     - `aiOutcome: { key, result?, error? } | null`, as today;
     - `abortRef = useRef<AbortController | null>(null)`.
   - `requestAi(avoid: string[])` sets `aiRequest`. It is called from:
     - (a) the toggle `onChange` when it turns on (`avoid: []`, after clearing `aiOutcome` as today);
     - (b) `shuffle()` when `aiActive` (`avoid` = the existing `aiAvoid` computation at lines 166-168, which then needs no separate `aiAvoid` state);
     - (c) the stale "Nhờ AI gợi ý" button (`avoid: []`).
   - One dispatch effect sends the pending tap:
     - If `!aiRequest`, return.
     - If `!aiActive`, clear the request and return.
     - If `status === "loading"`, return and wait. The tap was explicit, and the weather wait is at most `WEATHER_WAIT_MS`.
     - If not `eligible` (no season id, pool < 2, no rule outfits), clear the request and return. No call is made, and nothing fires later when items change.
     - Otherwise:
       - clear the request;
       - `abortRef.current?.abort()` and store a new controller;
       - `setAiPendingKey(aiKey)`;
       - call `suggester.suggest({ candidateIds: pool ids, season: seasonId, weather: { cold, hot, rain }, avoidIds: avoid.slice(0, 40), ...(occasion ? { occasion } : {}) }, ac.signal)`;
       - on settle (unless aborted), call `setAiOutcome({ key: requestedKey, result | error })` and `setAiPendingKey(null)`. Error mapping is unchanged (`AiSettingsError` code, else `"internal"`).
     - The effect returns **no** abort cleanup, so clearing `aiRequest` does not cancel the call it just started. Aborts are explicit.
     - Deps list every value the effect reads. The effect does nothing unless `aiRequest` is set, so weather, place, pool, seed and occasion changes alone never send anything. This is the AC 2 property, and the tests pin it.
   - Aborts:
     - toggle-off calls `abortRef.current?.abort()` and clears `aiRequest`, `aiPendingKey` and `aiOutcome`;
     - an unmount-only effect `useEffect(() => () => abortRef.current?.abort(), [])`;
     - a new dispatch aborts the previous call.
   - Derived values:
     - `aiLoading = aiActive && (aiRequest !== null || aiPendingKey !== null)`;
     - `showAi = aiActive && aiOutfits.length > 0 && aiOutcome?.key === aiKey` (old cards stay dimmed during a shuffle, as today);
     - `aiNote` = error note when `aiOutcome?.key === aiKey`;
     - `aiStale = aiActive && !aiLoading && !!aiOutcome && aiOutcome.key !== aiKey`.
   - UI:
     - The `role="status"` paragraph shows `COPY.ai.loading`, else `COPY.ai.stale` when stale, else `aiNote ?? ""`.
     - When `aiStale`, render `<Btn kind="secondary">{COPY.ai.run}</Btn>` (or the closest existing `Btn` kind) next to the note, calling `requestAi([])`.
     - The shuffle button keeps `disabled={aiLoading}` (consult risk: no double charge from rapid taps, because the client makes a new idempotency key per call).
5. **Tests** as listed. Reuse `aiProps`, `renderAi`, `turnOn`, `settle`, `client`, `W` and `deferred` (lines 101-239). Add `const pickOcc = (label) => fireEvent.click(screen.getByRole("radio", { name: label }))`.
6. **CSS** for the picker only. Use theme variables so dark mode follows (consult: the existing classes already use `--border`, `--surface`, `--muted`, `--green-ink`). Six chips wrap to two lines at 390px.
7. **One-off Playwright** (D42, outside the repo, in the session scratchpad): a throwaway Vite harness that renders `OutfitsModal` with fake `ai` / `weather` clients, as in BUG-002 and BUG-003. Run it at 390x844 in light and dark, assert the AC 4 points, and record the script path and results in impl-log.
8. Run the checks.

Rules:
- R1: data still goes only through the injected `AiOutfitSuggester` (`src/data/aiOutfits.ts`). The component calls no `fetch`.
- R6: the new strings are in `outfits/copy.ts` and the labels come from `src/constants/occasions.ts`.
- R7: only the listed files.
- R8: client and modal logic have unit tests.
- R9: the Playwright check above.
- R2, R3, R4, R5: not affected.

## Specialist input used
`consult-frontend-developer.md`:
- Adopted: replace the effect with an explicit trigger plus an abort ref (rec. 1); pass `occasion` to both `suggestOutfits` and `candidatePool` (rec. 3); the client spreads `occasion` only when defined, like `avoidIds` (rec. 4); call-counting tests and updated F-704.5 tests (rec. 5); keep `disabled={aiLoading}` (risk 2).
- Adopted with a change: the stale hint (open question 1). The plan reverts to rule cards plus a hint, as recommended, and the hint points to a new "Nhờ AI gợi ý" button instead of "Đổi gợi ý". Reason: "Đổi gợi ý" always sends `avoidIds`, which F-707.3 treats as a paid shuffle that skips the cache. A plain re-ask can hit the same-day cache (0 credits, D53), for example after switching back to an earlier weather.
- Open question 2: "no occasion" ("Tất cả") is the default, which keeps today's rule set and tests. Open question 4: yes, "Đổi gợi ý" is `COPY.shuffle`.
- Server risk (rec. "Risks" 1): handled by ordering, see Assumptions.

`consult-ux-architect.md`:
- Adopted: placement under the weather row and above the toggle; default none; 44px targets and a visible focus ring (recs 1, 2); states: off / loading / error / stale (rec. 4); copy keys `occasion.label`, `occasion.any`, `ai.run`, `ai.stale` (rec. 6); test list (rec. 7); R9 points (rec. 8).
- Adopted with a change: native radio inputs inside a fieldset instead of `role="radio"` buttons. Native radios give arrow-key handling and roving focus with no custom code. "Tất cả" is an explicit option instead of "tap again to clear", which is hard to discover and not radio semantics.
- Rejected: the cost line, `ai.tapHint` and the "same-day cache" line (rec. 6). Credit display is F-706.7 (ticket out of scope), and the API returns no cache flag.
- Rejected: a separate "Nhờ AI gợi ý" primary button in the "AI on, not yet requested" state. Turning the toggle on is itself the explicit tap (ticket scope: "toggle-on tap"), so that state does not exist after this plan.
- Open question "keep AI result when only the occasion changes": it is marked stale and the rule cards are shown. If the user goes back to the same occasion, the stored result shows again with no call.

## Assumptions
- **Builds on the plans of F-707.2 and F-707.3** (`work/tickets/F-707.2/plan.md` and `work/tickets/F-707.3/plan.md`, both READY, batch 2026-12-01-1, not yet implemented). The contracts used are:
  - optional `occasion` key, left out when there is none, and `null` is rejected (F-707.2);
  - non-empty `avoidIds` = shuffle, which skips the cache and pays 1 credit (F-707.3);
  - a same-day hit without `avoidIds` costs 0 (F-707.3).
  This branch is rebased on `main` once F-707.2 and F-707.3 merge. If their merged contract differs, only the client spread and the matching tests change.
- **Merge and release order:** this PR merges after F-707.2. Before F-707.2 the server rejects the `occasion` key with 400 (exact-key parse, `server/ai/outfitSuggest.js:53-67`). The SPA and the API ship in the same image (D20), so merging in batch order (F-707.2 → F-707.3 → F-707.4) is enough. Per D55, no release containing F-706.4 (already on `main`) is cut before this ticket lands.
- **Toggle-on while the weather is loading** keeps the tap pending and sends exactly one call when the weather settles (at most 5 s, `WEATHER_WAIT_MS`). Only the tap triggers this call; a later weather change sends nothing. This keeps the current "waits for weather" behaviour (test at line 499) without adding a disabled state.
- The occasion is not saved between sessions. Each modal open starts at "Tất cả" (consult open question 3: not in scope).
- **Hotspots:**
  - **T-032** (state DONE, PR not merged) edits `src/data/aiOutfits.ts` (`season: DbSeason`), `OutfitsModal.tsx` (hides the toggle when the rule set is empty), `src/index.css` (toggle colours) and `suggest.ts`. Expect a rebase with small conflicts at the toggle block and `AiSuggestInput`. Keep both changes.
  - F-706.6.2 (PLANNING) adds owner-admin CSS to `src/index.css`, in a different section. A trivial rebase at most.
  - F-706.7 (BLOCKED) will later add credit display, probably next to the AI controls in this modal. Not a conflict now.

## Blocking questions
None. A non-blocking point Ming may want to see: the stale state offers a new "Nhờ AI gợi ý" button (it can hit the cache for free) in addition to "Đổi gợi ý" (always a paid shuffle). The default is to add the button. The alternative is a hint that points to "Đổi gợi ý" only, which removes one button and one copy key, but every refresh after a weather change then costs 1 credit.

## Split proposal
None. Estimate about 330 changed lines: about 90 in the modal, about 10 in the client and copy, about 40 of CSS, and about 190 of tests. That fits one implement/review cycle.
