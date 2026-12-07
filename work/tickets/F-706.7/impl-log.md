## Attempt 1 — 2026-12-07

### Files touched
| File | Required because |
|---|---|
| `src/data/aiCredits.ts` (new) | `CreditView`, pure `parseCreditView`, `createHttpAiCredits` (R1 seam). |
| `src/data/aiSettings.ts` | `save`/`test`/`AiSaveInput` removed (AC4); `get`/`deleteKey` stay for the old-key row. |
| `src/features/items/aiFill.ts` | New `AiLoad`/`AiAvailability`, `aiAvailability(load, hasPhoto, action)`, `batchCost`, `aiErrorText` maps `not_configured` to the server text; `needsSettings` removed. |
| `src/features/items/useAiLoad.ts` | Loads credits; `refresh()` without a loading flash; request counter ignores stale answers. |
| `src/features/items/useAiFill.ts` | `EditorAi = { credits, tagger }`; refresh after a tag call that reached the server. |
| `src/features/items/Editor.tsx` | Cost on the button, `AiStateNote`, no settings link. |
| `src/features/import-export/ImportModal.tsx`, `ImportPhotosTab.tsx` | Credits-based availability, batch line + short line, refresh when a run with AI ends, no settings link. |
| `src/features/outfits/OutfitsModal.tsx`, `outfits/copy.ts` | Toggle shown with cost and disabled reasons, refresh after each settled suggest, credit error texts, settings button gone. |
| `src/features/items/copy.ts`, `import-export/copy.ts` | Disclosure no longer says "bằng key của bạn"; `notConfigured`/`openSettings` removed; `loadFailed` reworded. |
| `src/features/settings/copy.ts` | `CREDITS_COPY` added; `SETTINGS_COPY` trimmed; `AI_ERRORS.ai_cap_reached` now reads `CREDITS_COPY.states.capOff` (same text). |
| `src/features/settings/AiStateNote.tsx` (new) | One presenter for ready / blocked / load_error. |
| `src/features/settings/AiCreditsPanel.tsx` (new) | Read-only panel + "Xoá key cũ" row. |
| `AiSettingsModal.tsx`, `AiSettingsModal.test.tsx`, `form.ts`, `form.test.ts` | Deleted (AC4). |
| `src/App.tsx` | `aiCredits` memo, new `ai` props, panel wiring, `aiSettingsRev` removed. |

### Tests added / changed
- `src/data/aiCredits.test.ts` (new): parser (valid, `provider: null`, extra fields, 12 bad shapes) and fetch seam (URL, no-store, envelope, unknown code, non-JSON, malformed 200, network, 401).
- `src/data/aiSettings.test.ts`: save/test cases removed; "get and deleteKey ...", "has no save or test any more".
- `src/features/items/aiFill.test.ts`: "ready from credits alone", order and boundary cases, suggest cost, `batchCost`, `aiErrorText` for the three new codes and `not_configured`.
- `src/features/settings/AiStateNote.test.tsx` (new), `AiCreditsPanel.test.tsx` (new), `copy.test.ts` (CREDITS_COPY block).
- `Editor.test.tsx`: enabled from credits alone with cost label, three blocked states (no tagger call), refresh after a fill shows the new balance, `credits_exhausted` flips to out_of_credit, no "Mở cài đặt".
- `ImportModal.test.tsx`: enabled from credits alone, batch/short lines, blocked states, `credits_exhausted` stop keeps finished photos + refresh. `ImportPhotosTab.test.tsx`: fake switched to credits; `credits_exhausted` stop text.
- `OutfitsModal.test.tsx`: enabled with cost, blocked states (suggester never called), load-error disabled toggle, shuffle label cost, refresh after suggest, 402 note + flip; new codes in the error table.
- `outfits/copy.test.ts`: new codes, no `openSettings`.
- `App.test.tsx`: stubs `/api/ai/credits` only; "editor shows the AI button"; "no settings link ... opens the AI & credit panel"; settings button test.

### Checks (actual output summary)
- typecheck: `tsc --noEmit && tsc -p tsconfig.server.json` exit 0, no errors.
- format:check: "All matched files use the correct format." (after `pnpm format`).
- test: `Test Files 166 passed | 17 skipped (183)`, `Tests 2307 passed | 310 skipped (2617)`.
- build: `✓ built in 517ms`.
- `rg needsSettings src` returns nothing. `rg 'ai-api-key|keyPlaceholder|type="password"' src` finds only `type="password"` in the sign-in/sign-up/reset screens and `admin/KeysSection.tsx` (not the BYOK form); `ai-api-key` and `keyPlaceholder` are gone.

### Playwright one-off (AC5, D42)
Chromium, 390x844, `pnpm dev` with `/healthz` and `/api/**` stubbed by `page.route` (no proxy, no token). Light and dark (`tu-do-theme`), states ready, out_of_credit, welcome_pending, cap_off; screens Editor (photo uploaded), Import (3 photos chosen), Outfits (4 dresses), AI & credit panel. 32 screenshots checked: `documentElement.scrollWidth - clientWidth` = 0 and modal overflow = 0 in all 32; no page errors. Looked at dark welcome_pending editor, dark ready import (balance + batch line), dark out_of_credit outfits (disabled toggle + reason) and dark ready panel: readable, wrapped, no clipping. Screenshots and the script are only in `/tmp/claude-0/s/241101169287/scratchpad` (not committed).

### Out-of-plan files
- `src/index.css`: 17 lines for `.credit-rows` (panel rows wrap at 390px; no existing class fit).
- `src/features/outfits/copy.test.ts`: it asserted `ai.openSettings` and the settings hint, so it had to change.
- `src/features/import-export/ImportPhotosTab.test.tsx`: its fake used the old `EditorAi` shape.
- `AiStateNote` takes an optional `disclosure` prop so the import tab keeps its own copy string (`IMPORT_EXPORT_COPY...ai.disclosure`); both strings are identical today.

### Follow-ups (noticed, not done)
- `createHttpAiSettings`'s internal `call` still accepts a body argument that nothing uses now; F-706.8 can drop it with the rest.
- In the outfits modal the AI result stays visible after the last credit is spent (`aiActive` also holds while an outcome exists), so the result just paid for does not vanish; the toggle can still be switched off.
- `useAiFill`/`ImportModal` refresh adds one `GET /api/ai/credits` per AI action, as the plan accepted.

### Scope self-check
- Could the diff be smaller? No: each file is in the plan's list or listed above.
- Diff size: non-test about +490 / -509 lines (33 files, +1218 / -1166 including tests).

## Attempt 2 (REWORK, fixes review Attempt 1 Issue 1)

### Files touched
| File | Required because |
|---|---|
| `src/features/outfits/OutfitsModal.tsx` | Issue 1: `shuffle()` calls `setAiOutcome(null)` when `aiActive && !ready`, so the rule set shows. `aiStale` now requires `ready`, which makes the stale text and re-run button consistent. |
| `src/features/outfits/OutfitsModal.test.tsx` | Two tests named in the fix. After a suggest succeeds and credits drop to 0, (a) shuffle shows rule cards with no AI chip and `suggest` was called once; (b) changing the occasion shows no stale text and shows rule cards. Both failed without the fix. |

### Checks
- format:check: "All matched files use the correct format." (after `pnpm format`)
- typecheck: exit 0
- test: `Test Files 166 passed | 17 skipped (183)`, `Tests 2309 passed | 310 skipped (2619)`
- build: `✓ built in 383ms`

### Out-of-plan files
None.

### Follow-ups
The earlier follow-up about the AI result staying visible is resolved by this fix.

### Scope self-check
Diff limited to the review's fix instruction and its two tests.
