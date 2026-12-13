## Attempt 1 — 2026-12-13
Verdict: PASS

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0.
- `pnpm format:check`: exit 0.
- `pnpm test` (with TEST_DATABASE_URL set, DB up): exit 0. 219 files passed, 3253 tests passed, 0 failed, 0 skipped. The DB tests ran and passed. The known flakes did not show up.
- `pnpm build`: exit 0.
- The implementer's run had 45 DB failures (ECONNREFUSED, DB down). This is an environment difference, not a code problem: my run with the DB up is green.

### Acceptance criteria
- [x] AC1: view and change prices, cap and switch through `src/data/`, with no direct fetch (R1). Evidence: `src/data/aiAdmin.ts` `getAiConfig`/`putAiConfig` + strict `toAiConfig`. Tests: `aiAdmin.test.ts` › "getAiConfig returns the typed view…", "putAiConfig PUTs exactly {prices, capMicroUsd, tryOnEnabled}…"; `AiConfigSection.test.tsx` › "Save opens the confirmation…" (asserts the exact `putAiConfig` argument). `grep "fetch(" src/features/admin` (non-test files) finds nothing.
- [x] AC2: old -> new confirmation, plus an extra confirmation for a price of 0. Evidence: `AiConfigSection.test.tsx` › "Save opens the confirmation with old -> new for changed fields only…" (`Giá thử đồ: 13 → 5`, `Trần: $20.00 → $10.50`, unchanged fields absent, Cancel sends nothing, double-click sends once); › "price 0: second confirmation…" (cancelling the second step sends nothing and keeps the input; confirming both sends once). `aiConfig.test.ts` › diffConfig / zeroPriceKinds (a price that is already 0 and unchanged is not listed).
- [x] AC3: raising the cap is disabled for a non-owner admin. It is driven by the server's `view.canRaiseCap`, which is `isOwner(...)` in `server/ai/adminAiConfigRoutes.js`. Evidence: `AiConfigSection.test.tsx` › "canRaiseCap false: raising shows owner-only message, Save disabled; lowering saves; canRaiseCap true allows up to the ceiling and not above". The control is disabled with a reason shown rather than hidden, which the ticket allows. The server's 403 remains the real gate.
- [x] AC4: Vietnamese copy in one place (R6); 390px and dark mode (R9). Evidence: all strings are in `copy.ts` `ADMIN_COPY.aiConfig` + `aiConfigErrorMessage`. A grep for Vietnamese characters finds no literal in `AiConfigSection.tsx` / `aiConfig.ts`. `copy.test.ts` › "aiConfig copy complete; aiConfigErrorMessage maps every field x reason…". CSS judged statically:
  - `.admin-check` (`src/index.css` end of file) uses only `var(--text)`, which is defined for both light and dark themes.
  - Its touch row is `min-height: 44px`, with no fixed widths.
  - The fields reuse `.admin-field` (grid, `input width:100%; min-width:0`), so the layout is a single column at 390px.
- [x] AC5: server errors (400 `invalid_input` field/reason, 403 `forbidden`) are shown in Vietnamese and the input is kept. Evidence: `AiConfigSection.test.tsx` › "400 invalid_input and 403 forbidden on save…" checks that typed values are unchanged, that the view is re-fetched, and that `canRaiseCap` updates after the 403. `aiAdmin.test.ts` › "400 invalid_input keeps field and reason…; a non-string field is dropped".
- Placement next to the spend view: `AdminModal.tsx:39` puts the section right after `SpendSection`. `AdminModal.test.tsx` › "the AI config section renders between spend and pending for the owner and for a non-owner admin".
- Ming verification after merge (not mine to verify; the PR should carry these):
  - As the owner, change a price and check that `/api/ai/credits` follows within about 10 s; set a price to 0 and see the second confirmation.
  - As a non-owner admin, check that the cap cannot be raised but can be lowered.
  - Check 390px and dark mode on a real phone.

### Contract check against merged server
- `server/ai/adminAiConfigRoutes.js` + `aiConfigRules.js#toAiConfigView`: the view keys `prices{photo_fill,suggest,outfit_render}`, `capMicroUsd`, `capCeilingMicroUsd`, `priceMax`, `tryOnEnabled`, `updatedAt` (ISO string) and `canRaiseCap` match `toAiConfig` exactly.
- `adminValidate.js#parseAiConfigBody` uses `exactObject(["prices","capMicroUsd","tryOnEnabled"])`. The client sends exactly these keys, and `prices` is rebuilt with only the three kinds.
- 400 `invalid_input` with `field` in `body|prices.<kind>|capMicroUsd|tryOnEnabled` and `reason` in `shape|priceInvalid|capInvalid|flagInvalid`: every pair is mapped in `aiConfigErrorMessage`, and anything else falls back to the generic message.
- 403 `forbidden` happens on a non-owner cap raise (or for a non-admin) and maps to the owner-only text. 503 goes through `adminErrorMessage`.
- Client bounds come from the view (`priceMax`, `capCeilingMicroUsd`) and match the server's `isValidPrice`/`isValidCap`.

### Issues
None blocking.

### Rules (CLAUDE.md)
No violations found.
- R1: data access only through `AiAdminClient`.
- R3: nothing new in env or client.
- R6: copy only in `copy.ts`; server text is never shown, because only the codes `field`/`reason` pick the sentence.
- R7: only plan files plus batch bookkeeping in `work/`.
- R8: the pure module and the parser have unit tests.
- R9: see AC4.
- E12 privacy boundary: the config view and body carry no user, photo or render data. Error field/reason are accepted only as strings and never rendered raw.

### Blockers from review agents
None. No review trigger path was changed (`src/data/aiAdmin.ts` is not on the trigger list).

### Nits (do not block)
- `src/features/admin/aiConfig.ts:44`: `draftFromView` rounds the cap to cents. The server and DB accept any integer micro-USD. If the stored cap is ever not a whole cent (possible only via manual SQL; this UI always sends cent multiples), the form opens with a phantom diff. For a non-owner, a value that rounds up would show the owner-only message on load. Option: draft with up to 6 decimals, or compare at cent precision.
- `src/features/admin/copy.ts:99`: `aiConfig.priceUnit` is defined but never used.
- `AiConfigSection.tsx:108`: the loading line uses `ai-settings-hint` (a settings-screen class) where the other admin sections use the admin style. This is cosmetic only.

### Follow-ups (out of scope)
- None new. Plan A6 (try-on off state) has already shipped as F-1201.5.
