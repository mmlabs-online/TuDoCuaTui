Status: READY

# Plan — F-1201.3: Characters admin screen

## Scope summary
`docs/feature-list.md` E12, F-1201.3:
> lists both characters with their reference state, style version and date; generate or regenerate through the existing F-711.3 route, showing the provider cost before the tap and that old renders stay until the user redraws (OQ-22). No upload of any image (D59(9)).

F-711.3: "API merged; the admin screen for it is F-1201.3." Ticket Out of scope: editing descriptions, adding characters, uploading any image. Privacy boundary of E12 applies (no photo, render or item content). Depends on F-1200 (`F-1200 + F-711.3 → F-1201.3`). D59(9) and D61 (owner-only items: key replace/delete, raising the cap; admin may use the characters routes, see F-1200 A4).

Route shapes (`server/ai/characterRoutes.js`, read, not changed):
- `GET /api/admin/characters` (lines 75-96) → `{ characters: [{ id, version: number|null, ready, promptVersion, generatedPromptVersion: string|null, updatedAt: string|null }] }` in `CHARACTERS` order (`nu`, `nam`).
- `POST /api/admin/characters/:id/generate` (lines 98-217): no body and no Content-Type allowed (415/400 otherwise) → 200 `{ id, version, ready: true, updatedAt }`. Errors: 404 `not_found`, 503 `db_unavailable` / `photos_unavailable` / `ai_busy` (Retry-After 5) / `ai_cap_reached` / `server_misconfigured` / key codes, 409 `conflict`, 502 `character_store_failed` or provider codes, 403 `forbidden`.
- Neither response carries a cost. The cost is `estimateMicroUsd("openai","gpt-image-2.6-flare","character_ref")` = 5,000 (1,000 text tokens at $5/MTok) + 48,000 (1,600 output tokens at $30/MTok) = **53,000 micro-USD, about $0.05**, a pessimistic ceiling (`server/ai/spendPrices.js:36-41, 77-81, 98-111`).

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | The screen lists both characters with state, style version and date | `src/features/admin/CharactersSection.test.tsx` › "lists nu and nam with Đã có/Chưa tạo, version and DD/MM/YYYY date"; `src/data/aiAdmin.test.ts` › "listCharacters parses ..." |
| 2 | Generate/regenerate calls the existing route through `src/data/aiAdmin.ts` after a confirmation that shows the cost | `CharactersSection.test.tsx` › "tap opens a confirm showing about $0.05 and the old-renders note; nothing is sent until confirm; confirm calls client.generateCharacter(id) once; cancel sends nothing"; `aiAdmin.test.ts` › "generateCharacter POSTs /admin/characters/:id/generate with no body and no Content-Type, parses the result" |
| 3 | No image upload control exists | `CharactersSection.test.tsx` › "renders no input[type=file] and no file/upload control"; `generateCharacter` test asserts `body` undefined |
| 4 | Vietnamese copy in one place (R6); 390px and dark mode (R9) | `src/features/admin/copy.test.ts` (existing pattern) extended for the new strings; no literal Vietnamese in `CharactersSection.tsx` (grep); layout uses existing `admin-*` / `ai-settings-*` classes only; 390px/dark checked in a local run |

## Ming verification after merge
- With the OpenAI key set (needs Ming's M-steps on the shared key and price confirmation), tap Tạo on one character on a real account: confirm the cost line and the old-renders note show before the tap, the row switches to "Đã có", version 1 and today's date, and the spend meter rises by about $0.05 or less. Real provider call, Drive write and cost cannot be checked by the reviewer.
- Admin screen at 390px and in dark mode on a real phone (R9).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/data/aiAdmin.ts` | Add `AdminCharacter`, `AdminCharacterResult` types; `listCharacters()` and `generateCharacter(id)` on `AiAdminClient` and the HTTP client (strict parsing; `generateCharacter` validates id with `isTryOnCharacterId`, sends POST with no body and no Content-Type); add `conflict`, `photos_unavailable`, `character_store_failed` to `ADMIN_ERROR_CODES` if not already in the shared list (implementer checks `isServerErrorCode`) | AC1, AC2; R1 (no fetch in components) | No |
| `src/data/aiAdmin.test.ts` | Parser, request-shape and error-code tests | AC1-AC3 | No |
| `src/constants/characters.ts` | Add `CHARACTER_REF_COST_MICRO_USD = 53_000` with a comment pointing to `spendPrices.js` | AC2 cost display without a server change (A2) | No |
| `src/constants/characters.test.ts` | Add test: constant equals `estimateMicroUsd(...)` read from server (import of `server/ai/spendPrices.js`, or regex read as in the existing id test at line 21) | Keeps the client number from drifting | No |
| `src/features/admin/CharactersSection.tsx` (new) | Section: loads `listCharacters`, one row per character (label from `characterLabel`, state, version, date via `dateLabel`), button Tạo/Tạo lại, `Confirm` with cost and old-renders note, busy state, success/error status, refresh and retry like `SpendSection` | AC1-AC4 | No |
| `src/features/admin/CharactersSection.test.tsx` (new) | Component tests | AC1-AC3 | No |
| `src/features/admin/AdminModal.tsx` | Render `<CharactersSection client={client} />` after `GrantSettingsSection`, before `KeysSection` (visible to admin and owner, no `isOwner` branch) | Screen entry | No (hotspot, A1) |
| `src/features/admin/AdminModal.test.tsx` | One case: the characters section renders for owner and for a non-owner admin | AC1 | No |
| `src/features/admin/copy.ts` | Add `characters` block, new error strings, update `forbidden` only if F-1200 has not (A1) | R6 | No (hotspot, A1) |
| `src/features/admin/copy.test.ts` | Cover new `ADMIN_ERRORS` entries | R6 | No |

No other file is touched. No server file changes (A3).

## Data model / migration
None.

## API contract
None. Existing routes only, unchanged: `GET /api/admin/characters` and `POST /api/admin/characters/:id/generate` (admin or owner after F-1200, F-1200 A4).

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `src/data/aiAdmin.test.ts` › "listCharacters parses both characters, ready and not ready (version/updatedAt null)" | AC1 |
| `src/data/aiAdmin.test.ts` › "listCharacters rejects a body that is not { characters: [...] } or has a bad field" (internal error) | AC1 |
| `src/data/aiAdmin.test.ts` › "generateCharacter POSTs the exact path, no body, no Content-Type, returns { id, version, ready, updatedAt }" | AC2, AC3 |
| `src/data/aiAdmin.test.ts` › "generateCharacter rejects an unknown id before any request" | AC2 |
| `src/data/aiAdmin.test.ts` › "maps 409 conflict, 503 ai_cap_reached, ai_busy, photos_unavailable, 502 character_store_failed, 403 forbidden to AiAdminError codes" | AC2 |
| `src/features/admin/CharactersSection.test.tsx` › "lists both characters with state, version and date" (one ready, one not) | AC1 |
| `src/features/admin/CharactersSection.test.tsx` › "button reads Tạo for a missing reference and Tạo lại for an existing one" | AC1, AC2 |
| `src/features/admin/CharactersSection.test.tsx` › "confirm shows the cost ($0.05) and the old-renders note; cancel sends nothing; confirm sends one POST" | AC2 |
| `src/features/admin/CharactersSection.test.tsx` › "while generating, both buttons are disabled; on success the row updates and a success status shows; the list is reloaded" | AC1, AC2 |
| `src/features/admin/CharactersSection.test.tsx` › "a failed generate shows the mapped Vietnamese message and keeps the old row; a failed load shows retry" | AC2 |
| `src/features/admin/CharactersSection.test.tsx` › "no file input or upload control" | AC3 |
| `src/features/admin/AdminModal.test.tsx` › "characters section renders for owner and admin" | AC1 |
| `src/constants/characters.test.ts` › "CHARACTER_REF_COST_MICRO_USD equals the server estimate for character_ref" | AC2 |
| `src/features/admin/copy.test.ts` › new error codes have Vietnamese text | AC4 |

## Approach
1. **Data layer** (`src/data/aiAdmin.ts`): add types and two client methods using the existing `call` helper. `generateCharacter` calls `call("POST", "/admin/characters/" + id)` with no `body`, so `call` adds no Content-Type (it only sets one when `body !== undefined`, lines 113-118), which the server requires. Parse strictly like the other methods: `bad()` on a malformed body. Reuse `isTryOnCharacterId` for the id guard. Style version shown = the `version` number (A4).
2. **Constants**: `CHARACTER_REF_COST_MICRO_USD` plus the test that ties it to the server estimate.
3. **Copy** (`copy.ts`, block `characters`): title, ready/not-ready labels, version and date formatters, action labels (Tạo / Tạo lại), confirm title/body/confirm/cancel, cost line using `formatUsd(CHARACTER_REF_COST_MICRO_USD)` ("Ước tính tối đa khoảng $0,05" style, formatting by the existing `formatUsd`), the old-renders note ("Ảnh thử đồ đã tạo vẫn giữ nguyên cho đến khi người dùng vẽ lại."), success, and the new error messages. Wording is the implementer's within these facts.
4. **Component**: follow `SpendSection`/`KeysSection` structure (`admin-section`, `admin-section-head`, `admin-btn`, `ai-settings-status`, `Confirm` from `@/components/Confirm`). State: `load`, `confirmFor: id|null`, `busy: id|null`, `status`. After a successful generate, update the row from the result and refetch the list. Disable both buttons while one generation runs (the server also allows one at a time, `ai_busy`). No retry loop: a failure shows the message and the button stays (the provider call is paid; no automatic retry, F-711.2).
5. **AdminModal**: mount the section. No role branch: admin and owner both see it (F-1200 A4).
6. Checks: `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`; manual 390px and dark mode.

Rules: R1 (only through `AiAdminClient`); R3 (nothing secret, no new env); R6 (all Vietnamese in `copy.ts`, labels via `characterLabel`); R7 (no description editing, no new characters, no server change); R8 (parsers, request shape and component tested); R9 (existing classes, check 390px/dark). Privacy boundary: the section shows only id, version, timestamps; no image is fetched or displayed (A5).

## Specialist input used
None (no `consult-*.md` files for this ticket).

## Assumptions
- A1: Builds on the F-1200 plan (`/home/user/TuDoCuaTui-b-F-1200/work/tickets/F-1200/plan.md`): `useAdminRole` (replacing `useIsOwner`), the `isOwner` prop on `AdminModal`, `AdminMe.role` adding `"admin"`, and `copy.ts` additions (`eyebrowAdmin`, `keys.ownerOnly`). This branch is based on `main` without F-1200, so implementation waits for F-1200 to merge. Hotspot rebases expected on `src/data/aiAdmin.ts`, `src/features/admin/AdminModal.tsx`, `AdminModal.test.tsx`, `copy.ts` (F-1200, F-1201.2 also edit them). The new section needs nothing from F-1200 beyond the server letting admins through the characters routes.
- A2: The provider cost is a client constant (53,000 micro-USD, about $0.05) guarded by a test against `server/ai/spendPrices.js`, because neither route returns a cost.
- A3: No server change. If Ming prefers a single source of truth, the alternative is an additive `estimatedCostMicroUsd` field on `GET /api/admin/characters` (a High-path edit in `server/ai/characterRoutes.js`, which F-1200 also edits); not chosen, to keep the ticket client-only.
- A4: "Style version" is the `version` number (shown as "v3"); `promptVersion`/`generatedPromptVersion` are not shown. A character is "Đã có" when `ready` is true, else "Chưa tạo"; date is `updatedAt` formatted with `dateLabel` (DD/MM/YYYY, UTC+7), blank dash when null.
- A5: No thumbnail or preview of the reference render is shown: no existing admin route returns image bytes, and E12 forbids render contents in admin responses.
- A6: The cost is shown as an upper-bound estimate ("tối đa khoảng"), since the server reserves the pessimistic ceiling and settles on actual usage.
- A7: Both generate and regenerate use the same confirm; the confirm is shown for both cases with the old-renders note (it applies mostly to regenerate, but is harmless for first creation, so a single copy block is used).
- A8: Error codes `conflict`, `photos_unavailable`, `character_store_failed` get new Vietnamese messages in `ADMIN_ERRORS`; other codes fall through `aiErrorMessage` (e.g. `ai_busy`, `ai_cap_reached`).
- A9: The section sits between grant settings and keys in the modal; it loads independently, so one failing section does not block the others.
- A10: Estimated size: about 150 lines of product code and 250 of tests, one cycle.

## Blocking questions
None.

## Split proposal
None.
