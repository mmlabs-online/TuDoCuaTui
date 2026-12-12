# Review — F-711.2

## Attempt 1 — 2026-12-12
Verdict: PASS

Reviewed commit `f96f80a` only (`git show f96f80a`), against `plan.md` as approved by Ming (M-61, defaults A1–A8).

### Checks (run by reviewer)
DB tests ran against a throwaway local Postgres 16.15 (initdb `--auth=scram-sha-256`, `TEST_DATABASE_URL` set,
`OPENAI_API_KEY` empty). The server was stopped and its data directory deleted afterwards. No real OpenAI call was made:
every adapter test injects a mocked `fetch`.
- `pnpm format:check`: exit 0, "Finished in 36ms on 414 files".
- `pnpm typecheck`: exit 0.
- `pnpm test`: exit 0, `Test Files 188 passed (188)`, `Tests 2695 passed (2695)`, no skipped tests in the log. This matches impl-log.
  - First run: the scratch Postgres crashed partway through. Its data directory had become unreadable (`PANIC: could not open file .../global/pg_control: Permission denied`), so the DB suites failed with ECONNREFUSED. This was a problem with my environment, not the code. I moved the data directory to the postgres user's home and re-ran: all green.
  - Verbose subset `credits.db`, `spend.db`, `migrator.db` and `migrate.cli`: 95 passed, including "reserve with kind outfit_render succeeds and debits 13 (F-711.2 migration)", "reserve with kind outfit_render inserts a reserved row (F-711.2 migration)" and "exit 1 on wrong password; output has no URL/password". So the DB tests really ran with scram auth.
- `pnpm build`: exit 0, "built in 345ms".

### Acceptance criteria
- [x] AC1: one adapter call makes exactly one provider request, with no retry.
  - Evidence: `openai.test.ts` › "openAiRenderCall makes exactly one fetch › on 200, 400, 401, 429, 500, a network throw, a timeout and an oversize body" (`toHaveBeenCalledTimes(1)` each) and "an aborted caller signal -> provider_unavailable".
  - Static test: `while` absent, exactly one `for (` (the garment check), exactly one `await fetch(OPENAI_EDITS_URL`.
  - Code: `server/ai/openai.js` `openAiRenderCall` has a single fetch in try/catch/finally.
- [x] AC2: the outgoing request holds only the reference image, at most 4 size-capped garments and the fixed prompt; no user free text.
  - Evidence: "multipart: fields in order model, prompt, image[] ..." checks the exact key list, names, types and values (webp, compression 75, 1024x1536, medium, n=1).
  - "input checks -> bad_request with zero fetches" covers 11 cases: 0 or 5 garments, PNG garment, garment over 2 MiB, empty garment, unknown slot, bad reference, empty model.
  - "every possible prompt is built only from module constants ..." covers all 120 slot combinations.
  - "GARMENT_MAX_BYTES equals photos.js MAX_BYTES" asserts the size cap.
  - The only strings that reach the body are `model` (from `KIND_TARGET`) and the prompt, which is built from frozen constants.
- [x] AC3: responses over the cap or with wrong magic bytes or dimensions are rejected without storing anything.
  - Evidence: "invalid 200 bodies -> provider_bad_response" has 14 cases: over cap, non-JSON, wrong `data` shape, bad base64, decoded over `RENDER_MAX_BYTES`, PNG, JPEG when WebP was asked, 1024x1024, unreadable header.
  - The static import test shows `openai.js` imports only `imageHeader`, `providerErrors`, `readCapped` and `renderFiles` (the pure `checkRenderBytes`). There is no storage path.
  - `imageHeader.test.ts` includes a parity check with `src/data/imageHeader.ts`.
- [x] AC4: `photo_fill` and `suggest` behave exactly as before.
  - Evidence: `paidCall.test.ts` › "photo_fill and suggest: open gemini, reserve spend on SHARED_TEXT, call with SHARED_TEXT.model" and "photo_fill: client close during the call aborts the signal; outfit_render: it does not ...".
  - All existing runner, route, tagPhoto, suggest and credits tests pass unchanged; the only edits are the listed parity updates.
- [x] AC5: an unpriced model is refused before any call, and the price row is pessimistic.
  - Evidence: "outfit_render with spend reserve 'unpriced' -> 503 server_misconfigured, call never invoked, credits refunded".
  - `spendPrices.test.ts` › "openai row prices outfit_render as 80_000 + 5_000 + 48_000 = 133_000 micro-USD". It also has the null cases in both directions: the text rows cannot price `outfit_render` (`!("inputTokens" in c)` guard), and the openai row cannot price a text kind.
  - Ceiling test: at least 5 × 2,000 image tokens and at least 1,132 output tokens.
- Not verified here: the plan's "Ming verification after merge" items 1–3 are Ming's. The PR must carry them:
  1. Before setting the OpenAI key: confirm `output_format=webp` and `output_compression`, the `image[]` field name, the token formula and rates, the 429 `insufficient_quota` code, and whether an idempotency header exists.
  2. Apply migration `20261212130000_outfit_render_kind.sql` with the release.
  3. First live render: WebP, exactly 1024×1536, at most 400 KiB, console cost at most $0.133.

### Issues
None.

### Scope
- Every changed file is in the plan's file list, except the two below, which impl-log justifies under "Out-of-plan files":
  - `server/migrator.db.test.ts`: the migration count goes from 16 to 17, and the new file is handled in `beforeCredit`.
  - `server/test/fake-ai.ts`: the fake ledger gets `outfit_render: 13`.
  Both are test-only consequences of the planned migration and price.
- The High paths changed (`db/migrations/**`, `server/**`) are all named in the plan.
- The "Not changed" list is respected: `catalog.js`, `spend.js` (`USER_KINDS`), `creditsRoute.js`, `renderFiles.js`, `readCapped.js`, `appKeys.js` and `src/**` are untouched.
- The `ticket.md` change is only the state field.

### Rules (CLAUDE.md)
No violations found.
- R2 (as applied to `db/migrations/`): a new file, no applied migration edited, no new table, so RLS is unchanged.
- R3: the key appears only in the `Authorization` header of a request to the pinned host. `error.message` is never read (`openAiErrorCodeOf` allowlists `code`), and nothing is logged (static test bans `console.`).
- R4: the adapter stores nothing.
- R5: nothing derived is stored.
- R7: within the plan.
- R8: green checks, and every new pure function has unit tests.
- D48: no image library and no re-encode.

### Blockers from review agents
None at the time of writing. `security-review.md` is the orchestrator's trigger (the change touches `server/` and `db/migrations/`); copy any 🔴 finding here.

### Nits (do not block)
- `server/ai/openai.test.ts`, the "over the response cap" and "oversize" bodies: these are `"x".repeat(...)`, which is also non-JSON. They would fail as non-JSON even without the cap, so they do not prove that `readCapped` gets `MAX_IMAGE_RESPONSE_BYTES`. A valid JSON body padded past the cap (for example `{"data":[...],"pad":"<spaces>"}`) would prove it.
- `server/ai/openai.js`, `RENDER_PROMPT_BASE`: the prompt always ends with "Show every garment, including shoes.", even when no `shoes` slot is sent. This is harmless but could nudge the model to invent shoes. Any prompt change must bump `RENDER_STYLE_VERSION`.
- `server/ai/openai.js`, the JSDoc for `parseRenderResponse` and `openAiRenderCall`: the success `mimeType` is typed `string`, while the plan's contract says `"image/webp"`. A literal type would help F-711.4.

### Follow-ups (out of scope)
- From impl-log and the plan, kept for later tickets:
  - F-711.4: render concurrency limit (about 1 MiB of heap per call); log `usage` token counts as numbers; keep image bytes out of `credit_ops.result`.
  - F-711.6: add `outfit_render` to the `creditsRoute` costs and the cap flag.
- Not a product issue: on this machine, Postgres data directories under the session scratchpad can lose permissions mid-run. Future reviewers should put the throwaway cluster outside the scratchpad.
