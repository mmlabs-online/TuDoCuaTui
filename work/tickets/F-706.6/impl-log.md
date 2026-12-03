## Attempt 1 — 2026-12-01

Slice 1 of 2 (owner wiring, shared key set/replace/test, monthly spend). Slice 2 (grants, pending approvals, manual credits) is F-706.6.2.

### Files touched
| File | Required because |
|---|---|
| `src/data/aiAdmin.ts` | HTTP client (`me`, `listKeys`, `putKey`, `testKey`, `spend`), `AiAdminError`, shape validation (R1) |
| `src/data/aiAdmin.test.ts` | paths, methods, exact bodies, bearer, error mapping, shape checks |
| `src/features/admin/adminProviders.ts` | provider list mirroring `server/ai/appKeys.js` |
| `src/features/admin/format.ts`, `format.test.ts` | pure spend helpers and tests |
| `src/features/admin/useIsOwner.ts`, `useIsOwner.test.tsx` | fail-closed owner hook and tests |
| `src/features/admin/copy.ts`, `copy.test.ts` | all Vietnamese admin copy (R6) and tests |
| `src/features/admin/AdminModal.tsx`, `SpendSection.tsx`, `KeysSection.tsx` | the screen |
| `src/features/admin/AdminModal.test.tsx` | screen states and flows against a fake client |
| `src/features/layout/Header.tsx`, `Header.test.tsx` | optional `onAdmin` owner-only icon button |
| `src/App.tsx` | wiring only (client memo, `useIsOwner`, `adminOpen`, Header prop, modal block) |
| `src/App.test.tsx` | owner / non-owner tests; existing load assertion now counts only `/api/ai-settings` calls |
| `src/index.css` | appended `.admin-*` block, theme tokens only |

### Tests added / changed
- `aiAdmin.test.ts`: me (bearer, shape), listKeys, putKey exact body, provider path guard, testKey exact `{}`, spend, error mapping.
- `format.test.ts`, `copy.test.ts`, `useIsOwner.test.tsx` (pending, owner, user, rejected, unmount).
- `AdminModal.test.tsx`: partial failure, forbidden, key rows, set, replace confirm/cancel, failed save leak check, invalid format, test ok/fail, double click, spend states.
- `Header.test.tsx` owner button; `App.test.tsx` owner and non-owner entry point.
- Not added: "malformed me() body" for the hook is covered in `aiAdmin.test.ts` (me rejects bad role), since the hook only sees a rejection.

### Checks (actual output summary)
- typecheck: `tsc --noEmit && tsc -p tsconfig.server.json` clean.
- format:check: "All matched files use the correct format."
- test: 159 files passed, 15 skipped; 2144 passed, 297 skipped, 0 failed.
- build: `vite build` succeeded.
- grep: no Vietnamese literals in `src/features/admin/*.tsx` other than test files (tests assert on copy strings).

### One-off Playwright check (D42, not committed)
`pnpm dev` (port 8521) with `page.route` stubbing `/healthz` and `/api/**`; Chromium viewport 390x844, light and dark, owner stub for `/api/auth/me`. Script and screenshots were kept in the session scratchpad, not in the repo.
- header with the owner button (5 icons) fits: no horizontal overflow, light and dark.
- modal populated (spend 88% warn text, set-key input open, Gemini hint), loading (both sections pending), error (spend 500 with retry, keys 403 forbidden message without retry): page and modal have no horizontal overflow; `.admin-btn` min height 44px.
- Screenshots viewed for populated dark and header light: layout wraps correctly, tokens render in dark mode.
- (The wardrobe error banner in the header screenshot comes from my stub returning `[]` for item routes, not from this change.)

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- Key delete UI (server `DELETE` route unused), email in pending list, and everything in slice 2 stay out of this diff.
- `Confirm` is a nested modal; fine here, but the BYOK modal copy of the `:autofill` guard goes away with F-706.7.

### Scope self-check
- Could the diff be smaller? No: every file is in the plan.
- Diff size: modified files +164 / -1, plus new files for the client, admin feature and tests.
