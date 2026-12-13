## Attempt 1 — 2026-12-13
Verdict: PASS

### Checks (run by reviewer)
- `pnpm typecheck` — exit 0 (client and server tsconfig).
- `pnpm format:check` — "All matched files use the correct format" (454 files).
- `pnpm test` (full suite, TEST_DATABASE_URL set) — 209 files, 3089 passed, 1 failed: `server/ai/renderRoute.db.test.ts` › "redraw replay: same Idempotency-Key twice" got `ai_busy`, the known pre-existing flake BUG-018 (no server file touched by this diff). Re-run of that file alone: 26/26 passed.
- `pnpm build` — exit 0. `dist/assets/*.js` contains no `spendPrices`, `estimateMicroUsd` or `gpt-image` string: the server module does not reach the client bundle.
- Impl-log claims match (its 3 failures included 2 since-fixed test mistakes; the full suite is now green except BUG-018).

### Acceptance criteria
- [x] AC1 Lists both characters with state, style version and date — evidence: `CharactersSection.test.tsx` › "lists both characters with state, version and date" (v3, 10/12/2026, Chưa tạo, —); `aiAdmin.test.ts` › "listCharacters parses ready and not-ready characters" / "rejects a bad body or field"; `AdminModal.test.tsx` › "renders the characters section for owner and for admin".
- [x] AC2 Generate/regenerate through `src/data/aiAdmin.ts` after a confirm showing the cost — evidence: `CharactersSection.test.tsx` › "confirm shows the cost and the old-renders note; cancel sends nothing; confirm sends one call", "while generating both buttons are disabled…", "a failed generate shows the mapped message…"; `aiAdmin.test.ts` › "generateCharacter POSTs the exact path with no body and no Content-Type", "rejects an unknown id before any request…", "maps character route errors to codes"; cost tied to the server by `characters.test.ts` › "CHARACTER_REF_COST_MICRO_USD equals the server estimate for character_ref".
- [x] AC3 No image upload control — evidence: `CharactersSection.test.tsx` › "renders no file input or upload control"; generate test asserts `init.body` undefined.
- [x] AC4 Vietnamese copy in one place (R6), existing classes (R9) — evidence: all new strings in `src/features/admin/copy.ts` (`characters` block, three `ADMIN_ERRORS` entries, covered by `copy.test.ts`); no Vietnamese literal in `CharactersSection.tsx`; layout reuses `admin-section`, `admin-key-row/info/hint/actions` (flex-wrap, `src/index.css:3310-3336`), `ai-settings-status`, `Confirm`; no CSS change. 390px/dark not checked in a browser (listed for Ming below).

Ming verification after merge (carry into the PR):
- With the OpenAI key set, tap Tạo on one character: cost line and old-renders note show before the tap; row switches to "Đã có", v1, today's date; spend meter rises by about $0.05 or less.
- Admin screen at 390px and in dark mode on a real phone (R9).

### Issues
None.

### Rules (CLAUDE.md)
No violations found.
- R1: the component uses only `AiAdminClient` (`listCharacters`, `generateCharacter`); no `fetch` in components.
- R3: no secret, no new env variable.
- R6: copy only in `copy.ts`; names via `characterLabel`.
- R7: every changed file is in the plan's file list; no server change; work/ bookkeeping rides by project practice.
- R8: parser, request shape, error mapping and component covered by unit tests.
- R9: existing responsive classes only; manual check deferred to Ming.
- Client test importing `server/ai/spendPrices.js` with `@ts-expect-error`: acceptable. It is test-only (`src/constants/characters.test.ts:4-5`), the module is pure (only imports `../validate.js`, no env), the plan allowed this import, and the build output shows no leak. If declarations are ever added, the directive will fail typecheck, which is the right signal.

### Blockers from review agents
None.

### Nits (do not block)
- `CharactersSection.tsx:84`: the button's `aria-label` stays "Tạo ảnh gốc cho …" while its visible text is "Đang tạo…"; screen readers do not hear the busy state (the disabled state is announced).
- `CharactersSection.tsx:47-50`: the background list refetch after success swallows errors silently and could, in theory, land after a later generate; harmless since the server is the source of truth.
- This is the first `src/` test that imports a server module directly; a regex read (as the id test at line 29 does) would avoid the `@ts-expect-error`, but the direct call is a stronger guard.

### Follow-ups (out of scope)
- Optional: expose `estimatedCostMicroUsd` on `GET /api/admin/characters` so the client constant can go (plan A3, High path).
