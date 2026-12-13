# Review — F-712.1

## Attempt 1 — 2026-12-13
Verdict: PASS

### Checks (run by reviewer)
- `pnpm format:check` — exit 0, "All matched files use the correct format." (447 files)
- `pnpm typecheck` — exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`)
- `pnpm test` — 1st full run exit 1: 2 failed | 2607 passed | 421 skipped (3030). Failures:
  `OutfitsModal.test.tsx:1174` ("try-on: the notice accepted on one card is not shown on another") and
  `TryOnPanel.test.tsx:325` ("generating longer than TRYON_SLOW_MS shows the slow note"). Both are
  `render toHaveBeenCalledTimes(1)` timing asserts in try-on code that this diff does not touch (TryOnPanel files
  unchanged). Both files re-run alone twice: 125 passed (125). 2nd full run: exit 0, `Test Files 182 passed | 23 skipped`,
  `Tests 2609 passed | 421 skipped (3030)`, which matches impl-log. I read this as load-dependent flakiness, not a regression (see Nits).
- `pnpm build` — exit 0, "built in 375ms"

### Acceptance criteria
- [x] Prompt carries no `wearCount`, `daysSinceWorn` or wear instruction. Evidence: `server/ai/outfitSuggest.js:139-189`
  (wear fields, `daysSince` and the "Prefer items that were never worn" rule removed); `server/ai/outfitSuggest.test.ts:199`
  (keys are exactly alias/avoid/category/colors/material/name/seasons; no wear regex match; prompt identical with and without
  wear input); route level: `server/ai/suggestOutfits.test.ts:437`. Defence in depth: `server/items.js:215` no longer selects
  `wear_count, last_worn` (A4). The fingerprint still hashes no wear field (`server/ai/suggestCache.js:21-33`).
- [x] `candidatePool` does not depend on wear data. Evidence: `src/features/outfits/suggest.ts:241-265` (seeded per-role
  shuffle after an id sort, then stable sort summer/occasion; `wornGroup`/`byUnworn` deleted); tests `suggest.test.ts:441`
  (same pool for different wear data), `:456` (seeds reorder, input order irrelevant), `:485` (aiPoolSeed UTC+7 boundary).
- [x] Prompt contains the Scope styling rules. Evidence: `outfitSuggest.js:178-189`; `outfitSuggest.test.ts:212` checks each
  rule (harmony only, ≤3 colours, 7 neutral ids, ≤1 accent, ≤1 hoatiet, formality, shoes, Vietnam climate, ~6 → best 3,
  Vietnamese reason saying why); `:231` provider-neutral.
- [x] Server drops 2+ `hoatiet` or >3 non-neutral; valid outfits unchanged. Evidence: `outfitSuggest.js:53-61`
  (`passesStyleRules`), `:303` (check after `arrange`, whole outfit incl. extras); wiring `server/ai/suggestOutfits.js:109,144`;
  tests `outfitSuggest.test.ts:244` (table), `:302`, `:323`, `:330`; `suggestOutfits.test.ts:445` (200 with dropped outfit,
  502 when none survive). `colors` is `not null default '{}'` (`db/migrations/20261110120000_init.sql:53`), so no null crash.
- [x] Rule-based never combines 2 `hoatiet` / >3 non-neutral when a valid pairing exists. Evidence: `suggest.ts:183-198`
  (first unused fitting bottom), `:214-221` (extras only if they still fit, else left out), fallback only when no fitted
  pair and no one-piece unit (A5); tests `suggest.test.ts:700-745` (seeds 1..50, extras skipped/left out, fallback).
  Client/server rule kept equal by `server/ai/parity.test.ts` "style rules mirror src/features/outfits/style.ts".
- [x] `neverWorn` / `stale` reasons gone from the UI. Evidence: `OutfitReason` narrowed (`suggest.ts:59`, typecheck green);
  `copy.ts` keys removed; `copy.test.ts:15`; `OutfitsModal.test.tsx:66` (never-worn item shows only the season chip);
  `suggest.test.ts` "reasons" expects `[]` for never-worn / stale items. No leftover references in `src/` outside the
  unrelated item list sort / stats row.
- [x] Checks green (2nd full run; see flake note). Manual 390px light/dark check of rule cards was not run (impl-log says so).
  The diff makes no layout change; the chips only lose two variants. Left for Ming below.

Ming verification after merge (not verified here; carry to the PR):
- With the shared AI key in production: tap "Nhờ AI gợi ý" for a couple of occasions and confirm the outfits look
  harmonious and the Vietnamese reasons say why the pieces go together.
- Rule cards in "Hôm nay mặc gì?" / outfits modal at 390px, light and dark (R9), not run in this environment.

### Issues
None.

### Scope
Every changed code file is in the plan's file list. `server/ai/suggestCache.test.ts` was untouched, as the plan allowed.
`work/ming-todo.md` (M-71 ticked) and the ticket files are workflow bookkeeping. High paths changed (`server/**`) are all
named in the plan, which Ming approved (M-71, 2026-12-13).

### Rules (CLAUDE.md)
No violations found. R1: no new data access (`candidatePool`/`style.ts` are pure). R5: wear values only dropped. R6: no new
Vietnamese copy; labels map to ids through `COLOR_TO_DB` (`style.ts:28-29`). R7: candidate cap, price and provider unchanged.
R8: new pure logic (`style.ts`, pairing, pool seed, `passesStyleRules`) has unit tests. R9: no layout change (manual check left for Ming).

### Blockers from review agents
None reported to this reviewer. The `security-ai-generated-code-auditor` trigger fires (`server/` changed); the orchestrator adds its result.

### Nits (do not block)
- Flaky try-on timing tests (`OutfitsModal.test.tsx:1174`, `TryOnPanel.test.tsx:325`) failed once under full-suite load
  and passed alone and on the re-run. Neither file's try-on logic is in this diff.
- The prompt asks for "at most 3 colors … with at most 1 strong accent" while the server allows up to 3 non-neutral
  colours. The server is deliberately looser than the prompt (D62 (2)), so this is a note, not a mismatch.
- A rule-only "Đổi gợi ý" tap (AI off) also moves the AI pool seed, so turning AI on afterwards that day misses the same-day
  cache when the wardrobe has more than 20 eligible items. This is A2 as approved.

### Follow-ups (out of scope)
- De-flake the try-on render-count asserts (wait for the render call instead of a fixed `settle()`).
- Share the colour-id legend between `outfitSuggest.js` and `tagging.js` (impl-log follow-up; F-712.2/3 touch this file).
