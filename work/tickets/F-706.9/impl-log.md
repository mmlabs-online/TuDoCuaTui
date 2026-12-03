# Impl log — F-706.9

## Attempt 1 — 2026-12-01

### Step 0: contract diff vs F-706.7 plan
`git show origin/ticket/F-706.7:work/tickets/F-706.7/plan.md` (lines 27-34, "Proposed contract"): `GET /api/ai/credits` -> `200 { credits: { balance: { period, monthly, lasting, total }, welcome: "approved"|"pending", capReached, costs: { photo_fill, suggest }, provider } }`; `costs` has no sticker; errors use the existing envelope and codes (`unauthorized`, `db_unavailable`, `rate_limited`, `internal`). Result: matches this plan's API contract (field names, value sets, codes). The F-706.7 plan lists `rate_limited` among the possible codes; this ticket adds no rate limit (plan A4), so it is never returned. No stop needed.

### Files touched
| File | Required because |
|---|---|
| `server/ai/creditsRoute.js` | New route handler (scope, AC1-AC3) |
| `server/api.js` | Route match + dispatch + import |
| `server/ai/spend.js` | `USER_KINDS`, `cheapestEstimate`, `wouldRefuse`, meter `capReached`, one `SPENT_SQL` constant; `reserve` uses `wouldRefuse` (AC3) |
| `server/ai/appKeys.js` | `has(provider)` existence check, never decrypts (`provider` field) |
| `server/test/fake-ai.ts` | `has`, `balance`, `capReached` fakes |
| `server/ai/credits.test.ts` | Importer allow-list gains `creditsRoute.js` |
| `server/ai/creditsRoute.test.ts`, `creditsRoute.db.test.ts` | New route and DB tests |
| `server/ai/spend.test.ts`, `spend.db.test.ts` | Helper unit tests, `capReached` boundary |
| `server/ai/appKeys.test.ts`, `appKeys.db.test.ts` | `has` tests |

### Tests added / changed
- `creditsRoute.test.ts`: 200 shape (exact keys, extra ledger field dropped, no spend numbers/sticker); session userId, `?userId=` ignored; welcome pending; capReached true/false with one call `{gemini, gemini-2.5-flash}`; provider gemini/null and `open` never called; no AI context -> 503 `server_misconfigured`; credits/spend/appKeys null -> 503 `db_unavailable`; ledger throws -> `internal` with requestId and minimal log; 401; POST -> 405 `Allow: GET`; static no-reserve/no-open/no-spend-import check.
- `creditsRoute.db.test.ts`: new user (pending, 60/0/60, grant rows); approved welcome (300/360); user B never sees A's lasting; provider null then gemini, capReached false.
- `spend.test.ts`: `wouldRefuse`, `cheapestEstimate` (10240, null for unknown model), `USER_KINDS`, unpriced `capReached` without pool.
- `spend.db.test.ts`: `capReached` at est+1 / est / est-1 against `reserve`, unpriced model, no row inserted.
- `appKeys.test.ts` / `appKeys.db.test.ts`: `has` invalid provider before pool; false/true/false across put/delete, works with a wrong kek.
- `credits.test.ts`: allow-list updated (title too).

### Checks (actual output summary)
- typecheck: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`)
- format:check: "All matched files use the correct format."
- test (no DB): Test Files 161 passed | 16 skipped (177); Tests 2202 passed | 303 skipped (2505)
- test with TEST_DATABASE_URL=postgres://postgres:pw@localhost:55432/postgres: Test Files 177 passed (177); Tests 2505 passed (2505)
- build: exit 0, built

### Out-of-plan files
None.

### Notes
- The null-dependency route tests run `createApp` with `pool: null`, because `createApp` replaces a null `ai.credits/spend/appKeys` with a pool-backed default (`app.js:76-84`) when a pool exists.

### Follow-ups (noticed, not done)
- None.

### Scope self-check
- Could the diff be smaller? No; every file is in the plan list.
- Diff size: about +120 production lines, the rest tests.
