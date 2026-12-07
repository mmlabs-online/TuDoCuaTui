## Attempt 1 — 2026-12-01

### Files touched
| File | Required because |
|---|---|
| `src/data/aiAdmin.ts` | 3 new error codes, 4 types, 5 client methods with strict validators, `userPath` guard (R1) |
| `src/data/aiAdmin.test.ts` | paths, methods, exact bodies, no body on approve, validation, id guard, new codes |
| `src/features/admin/credits.ts` (+ `.test.ts`) | pure helpers `parseAmount`, `normalizeUserId`, `newRequestKey`, `shortId`, `MAX_AMOUNT` (R8) |
| `src/features/admin/format.ts` (+ `.test.ts`) | `dateLabel` (UTC+7) |
| `src/features/admin/sectionState.tsx` | `SectionLoad`, `messageOf`, `loadError`, `LoadError`, `useSingleFlight` |
| `src/features/admin/GrantSettingsSection.tsx` | grant settings UI |
| `src/features/admin/PendingSection.tsx` | welcome-approval list, confirm, single flight, row action |
| `src/features/admin/CreditsSection.tsx` | manual credits, per-attempt requestKey, "Tài khoản của tôi", prefill |
| `src/features/admin/AdminModal.tsx` | section order, `prefill` state |
| `src/features/admin/AdminModal.test.tsx` | `fake()` defaults and component tests |
| `src/features/admin/copy.ts` (+ `copy.test.ts`) | `pending`/`credits`/`grants` copy and 3 `ADMIN_ERRORS` entries (R6) |
| `src/index.css` | `.admin-field`, `.admin-id`, `.admin-chip`, `.admin-hint` appended (theme tokens only) |

### Tests added / changed
- `aiAdmin.test.ts`: all 7 listed tests.
- `credits.test.ts`: parseAmount, normalizeUserId, newRequestKey, shortId.
- `format.test.ts`: dateLabel (boundary, invalid).
- `copy.test.ts`: the 3 new codes have their own copy (extended).
- `AdminModal.test.tsx`: all listed tests (load isolation, forbidden, settings x2, pending x6, credits x6 incl. "Tài khoản của tôi").

### Checks (actual output summary)
- typecheck: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`)
- format:check: "All matched files use the correct format."
- test: Test Files 160 passed | 15 skipped; Tests 2176 passed | 297 skipped
- build: exit 0, "built in 312ms"

### One-off Playwright check (D42, not committed)
`pnpm dev` + `page.route` stubs for `/healthz` and `/api/**`, viewport 390x844, light and dark. Script and screenshots in `/tmp/claude-0/-home-user-TuDoCuaTui/27817f92-1b67-59da-961d-7f14597efef7/scratchpad/F-706.6.2/` (`pw.js`, `*.png`).
States: loading (pending never answers), pending 500, pending+settings 403, empty pending, populated 2 rows, credit form validation error (amount "0"), open credit Confirm, open approve Confirm.
Result in all 10 runs: no document/modal horizontal overflow, no element past x=391, min `.admin-btn` height 44px. Screenshots viewed (dark confirm, light validation): readable, tokens apply, UUID wraps in the confirm.
Grep of non-test `src/features/admin/*.tsx` for Vietnamese letters: only a "·" separator, no Vietnamese literals.

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- Email in the pending list (needs a server change); persist the requestKey across modal close; ledger history; move KeysSection/SpendSection onto `sectionState.tsx`.
- `Confirm` takes a plain string body, so the planned `.admin-confirm-id` class could not be applied and was not added; the UUID wraps at hyphens and showed no overflow at 390px.
- `.admin-field-row` (planned) was not needed and not added.

### Scope self-check
- Could the diff be smaller? No; everything maps to a plan row.
- Diff size: about +572 / -2 on tracked files plus 6 new files (~530 lines including tests); product code is under the 700-line split threshold, no split.
