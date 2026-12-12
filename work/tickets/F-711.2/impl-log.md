# Implementation log — F-711.2

## Attempt 1 — 2026-12-12

### Files touched
| File | Required because |
|---|---|
| `db/migrations/20261212130000_outfit_render_kind.sql` (new) | `credit_ops` / `ai_spend_ops` kind checks reject `outfit_render` (A2). Constraint names confirmed by the DB tests. |
| `db/migrations/README.md` | One index line for the new migration. |
| `server/ai/shared.js` | `SHARED_IMAGE` and frozen `KIND_TARGET` (per-kind provider/model). |
| `server/ai/paidCall.js` | Target from `KIND_TARGET[kind]` (unknown kind throws before any I/O); `ABORT_ON_CLIENT_CLOSE` (render does not abort on disconnect); typedef and header comment. |
| `server/ai/openai.js` | Render adapter: constants, `buildRenderPrompt`, `buildRenderForm`, `parseRenderResponse`, `openAiRenderCall`. `checkOpenAiKey` unchanged. |
| `server/ai/imageHeader.js` (new) | JPEG/WebP `imageDimensions` for the 1024x1536 check (server cannot import `src/`, D48). |
| `server/ai/providerErrors.js` | `openAiErrorCodeOf`, `mapOpenAiError` (A6). |
| `server/ai/spendPrices.js` | `KIND_CEILINGS.outfit_render`, `openai:gpt-image-2.6-flare` row, `outfit_render` branch in `estimateMicroUsd` (text branch skips it). |
| `server/ai/creditMath.js` | `CREDIT_PRICES.outfit_render = 13`. |
| Tests: `openai.test.ts`, `imageHeader.test.ts` (new), `providerErrors.test.ts`, `spendPrices.test.ts`, `paidCall.test.ts`, `creditMath.test.ts`, `credits.test.ts`, `spend.test.ts`, `credits.db.test.ts`, `spend.db.test.ts` | As listed in the plan. |

### Tests added / changed
- `openai.test.ts`: request (pinned URL, redirect, Bearer only, no banned fields), multipart field order and names, every prompt (3+9+27+81 combinations), size cap constants, input checks with zero fetches (11 cases), JPEG reference, valid 200, response cap constants, 14 invalid-200 cases, error mapping, one fetch on 200/400/401/429/500/throw/oversize, timeout and caller abort, static import and loop check.
- `imageHeader.test.ts`: SOF0/SOF2, VP8/VP8L/VP8X, truncated/garbage/PNG to null, parity with `src/data/imageHeader.ts`.
- `providerErrors.test.ts`: `mapOpenAiError`, `openAiErrorCodeOf`.
- `spendPrices.test.ts`: outfit_render = 133_000 micro-USD, null cases both ways, ceiling and frozen checks.
- `paidCall.test.ts`: per-kind target, abort-on-close per kind, unpriced refusal, not_configured, unknown kind, CREDIT_PRICES 13, timeout bound; `fakeRes.once` now records listeners and can emit close.
- `creditMath.test.ts`, `credits.test.ts`, `spend.test.ts` (effective kind list, comment lines stripped), `credits.db.test.ts` and `spend.db.test.ts` (reserve with `outfit_render`).

### Checks (actual output summary)
Ran against a throwaway local Postgres 16.15 (scram-sha-256, `TEST_DATABASE_URL` set; stopped and deleted afterwards).
- format:check: `All matched files use the correct format.` (414 files)
- typecheck: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`)
- test: `Test Files 188 passed (188)`, `Tests 2695 passed (2695)`, no skipped; `*.db.test.ts` and `migrate.cli.test.ts` ran (95 tests passed in the DB/migrator subset).
- build: exit 0, `built in 589ms`

### Out-of-plan files
- `server/migrator.db.test.ts`: it counts applied migrations (16 to 17) and builds "before credit" dirs by removing later migrations; the new migration needed the same treatment (`RENDER_KIND` removed in `beforeCredit`, copied back in the "later file leaves credit_ops unforced" test).
- `server/test/fake-ai.ts`: fake ledger price table needs `outfit_render: 13` for the runner test.

### Follow-ups (noticed, not done)
- Ming checks before setting the OpenAI key: output_format/compression support, `image[]` field name, image-token formula and rates, the 429 `insufficient_quota` code string (plan "Ming verification after merge").
- F-711.4: render concurrency limit (about 1 MiB heap per call), log `usage` token counts, store bytes outside `credit_ops.result`.
- F-711.6: add `outfit_render` to `creditsRoute` costs.

### Scope self-check
- Could the diff be smaller? No; each file is in the plan or listed above.
- Diff size: see `git diff --shortstat` (tracked files) plus 3 new files. Nothing committed.
