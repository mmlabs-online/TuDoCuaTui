## Attempt 1 — 2026-12-13
Verdict: PASS

### Checks (run by reviewer)
Branch `claude/amazing-einstein-mnnup0`, `git diff origin/main...HEAD` (27 files, +1001/−31), working tree clean.
- `pnpm format:check` — exit 0, "Finished in 49ms on 464 files".
- `pnpm typecheck` — exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`, no output).
- `pnpm test` — exit 0, "Test Files 189 passed | 25 skipped (214); Tests 2748 passed | 445 skipped (3193)" (matches impl-log).
- `pnpm build` — exit 0, "built in 389ms".
- DB tests — throwaway Postgres 16 cluster (`/usr/lib/postgresql/16/bin`, fresh dir under `/var/tmp`, port 5432), `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm test` — exit 0, "Test Files 214 passed (214); Tests 3193 passed (3193)" (no skips). Cluster stopped and directory deleted.
- Visual (R9), one-off Playwright + Chromium against a Vite dev server, run from the scratchpad (no repo file added): real `OutfitsModal` + `src/index.css`, 34 items covering all 16 colours, fake AI client, viewport 390×844, `.dark` on `<html>` for dark mode. Results below.

### Visual check (390px, light + dark)
- No horizontal overflow: `documentElement.scrollWidth` = 390 = `clientWidth` in both themes, before and after picking. Fieldset spans x 21–369; widest row ends at 355 ("Xanh dương").
- Wrapping: "Tự do" + 15 colours wrap into 5 rows; every chip is 44px high (tap target); hint "Chọn tối đa 3 màu" sits on its own line under the chips.
- The AI switch ("Gợi ý bằng AI · 3 credit") starts at y=529 of 844 with all 15 colours shown: still on the first screen.
- Swatches (16px, 1px `var(--border)` ring): light: Trắng visible through the ring (#fff on chip #fffdf8, ring #e8e0d2); Kem (#eee7d5) is faint but visible. Dark: Trắng and Kem stand out clearly; Navy (#283a55) is visible; Đen (#242321 on chip #1c2a24, ring #34483f) is the weakest, visible mainly through its ring. The label text is always next to the swatch, so meaning never depends on the swatch alone (swatch is `aria-hidden`).
- Picking Trắng, Navy, Đen: those 3 chips get the checked style (green border, bold); the other 12 inputs are `disabled`, the chip opacity is 0.5, and the hint changes to "Đã chọn 3/3 màu, bỏ bớt để chọn màu khác". A forced click on the disabled "Kem" changes nothing (selection stays Đen, Trắng, Navy). All 3 rule cards show the "Có màu bạn chọn" chip. No page or console errors.
- Screenshots (scratchpad only): `/tmp/claude-0/s/667705193634/scratchpad/vis/picker-light-0.png`, `/tmp/claude-0/s/667705193634/scratchpad/vis/picker-light-3.png`, `/tmp/claude-0/s/667705193634/scratchpad/vis/picker-dark-0.png`, `/tmp/claude-0/s/667705193634/scratchpad/vis/picker-dark-3.png`, `/tmp/claude-0/s/667705193634/scratchpad/vis/modal-light-0.png`, `/tmp/claude-0/s/667705193634/scratchpad/vis/modal-light-3.png`, `/tmp/claude-0/s/667705193634/scratchpad/vis/modal-dark-0.png`, `/tmp/claude-0/s/667705193634/scratchpad/vis/modal-dark-3.png`.

### Acceptance criteria
- [x] Picker shows only present colours, max 3, no "Hoạ tiết", 390px + dark — evidence: `src/constants/outfitColors.ts:7-17` (choices from `OUTFIT_COLOR_IDS` ∩ present, `hoatiet` filtered), `src/features/outfits/suggest.ts:167-175` (`presentColorIds` via `ruleRole`), `src/features/outfits/ColorPicker.tsx:15-21` (hidden with 0 choices, disabled at 3); tests `OutfitsModal.test.tsx:1203,1217,1223`, `outfitColors.test.ts`, `suggest.test.ts` presentColorIds — all pass; visual check above (390px light/dark, wrapping, no overflow, disabled at 3).
- [x] Server accepts 0–3 known ids, rejects unknown, >3, non-arrays with 400 — evidence: `server/ai/outfitSuggest.js:96-121` (exact keys + array 1–3, every entry in `SUGGEST_COLORS`), `:140` (dedupe + sort); tests `outfitSuggest.test.ts:75,91-109` (incl. `[]`, 4 entries deduping to 1, `hoatiet`, labels, wrong case, `__proto__`), `suggestOutfits.test.ts:400` (400 before any reserve) — pass.
- [x] Prompt names colours as a soft preference; no user text — evidence: `server/ai/outfitSuggest.js:194-196,211-213` (re-filtered fixed ids only, one line, "Try… Never return a worse outfit… say so in the reason"); tests `outfitSuggest.test.ts:247,260` and byte-identical-without-colours test, `suggestOutfits.test.ts:419` — pass.
- [x] Requests differing only in colours do not share a cache entry; other order does — evidence: `server/ai/suggestCache.js:23-38`, `server/ai/suggestOutfits.js:93`; tests `suggestCache.test.ts:63`, `suggestOutfits.test.ts:827`; idempotency `suggestOutfits.test.ts:428` — pass.
- [x] Selected-colour candidates come first within a role — evidence: `src/features/outfits/suggest.ts` `candidatePool` comparator `summer || tagged || colorMiss` (A6); tests `suggest.test.ts:769,779` — pass.
- [x] Checks green — evidence: all four checks plus the DB run above.

Ming verification after merge (not verified here, carried to the PR): real-provider run with Navy + Trắng (outfits feature the colours where possible, reason says so when none fits), repeat = cache hit (0 credits), reordered pair = cache hit; visual check on the deployed app at 390px light/dark (reviewer's harness check above already covers the layout).

### Scope
Every changed file is in the plan's file list. `server/ai/spendPrices.js` was correctly left unchanged (worst case 25,830 rounds to the existing 26,000 ceiling, A10; the ceiling test now includes the 3 longest colour ids, `spendPrices.test.ts:193`). `work/ming-todo.md` (+1 line, M-76 approval record) and the ticket folder are workflow files. The High paths changed (`server/**`) are all named in the approved plan.

### Issues
None.

### Rules (CLAUDE.md)
No violations found. R1: no `fetch` in components; the only network path is `src/data/aiOutfits.ts:54-81`; colours join `aiKey` (`OutfitsModal.tsx:182`) and the single AI effect, no new call site. R5: no wear data used. R6: labels ↔ ids only through `COLOR_FROM_DB`/`COLOR_TO_DB` in `src/constants/outfitColors.ts`; copy in `src/features/outfits/copy.ts`. R7: inside the plan. R8: new pure logic has unit tests. R9: CSS uses theme variables only (`src/index.css:3122-3145`) and the visual check passed.

### Blockers from review agents
None (`security-review.md` Attempt 1: PASS, no 🔴/🟡).

### Nits (do not block)
- 💭 Dark mode: the Đen swatch (#242321) on the dark chip (#1c2a24) is visible mostly through its `var(--border)` ring (#34483f). A slightly lighter ring for the swatch in dark mode (e.g. `.dark .outfit-color-swatch { border-color: var(--muted) }`) would make it read better. Same for Kem/Trắng in light mode, to a lesser degree. Labels carry the meaning, so this is cosmetic.
- 💭 The "Tự do" checkbox is controlled and stays checked when tapped while already checked (no-op); fine, but it announces as a checkbox that cannot be unchecked. A radio-like semantics note could go to the UX follow-ups.
- 💭 Visual check was not recorded in impl-log by the implementer; this review records it.

### Follow-ups (out of scope)
- Consider a shared swatch-ring style for colour dots across the app (item cards and this picker) so light colours on light surfaces and dark colours on dark surfaces read consistently.
