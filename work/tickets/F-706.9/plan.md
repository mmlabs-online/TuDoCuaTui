Status: READY

# Plan — F-706.9: GET /api/ai/credits (user balance, costs and AI state)

## Scope summary
- `docs/feature-list.md:306`: "**F-706.7 User credit UI:** balance, cost display, waiting-for-approval, out-of-credit
  and AI-off states; the BYOK form is retired. Ships in the same release as F-706.4." This ticket is the server read
  that F-706.7 needs. It was split out of F-706.4 (slice 2, `work/tickets/F-706.4/plan.md:247-253`, approved by Ming
  2026-11-24, M-51).
- `docs/feature-list.md:300`: "welcome and monthly grants applied lazily on first AI use (there is no users table, D50)."
- D53, as quoted in `work/tickets/F-706.4/plan.md:23-24`: "Existing accounts get the 300 welcome credits once;
  accounts that join later get theirs only after the admin approves them … at the cap every AI route returns a
  distinct error with no provider call".
- D55 (`work/tickets/F-706.4/plan.md:27-28`): no release that contains F-706.4 is cut until F-706.7 is in the same
  release. Ticket technical note: F-706.9 follows the same release rule.
- Ticket `ticket.md:26-28` (contract, M-50 defaults 2026-11-24):
  "`GET /api/ai/credits` → `{ credits: { balance: { period, monthly, lasting, total }, welcome: "approved"|"pending",
  capReached, costs: { photo_fill, suggest }, provider } }`"; "`capReached` when the remaining cap is below the next
  cheapest call's estimate (a small `spend` helper so only `spend.js` imports `spendPrices.js`). `provider` is the
  shared provider, or null when no shared key is stored."; "503 `server_misconfigured` when the AI context is missing;
  same auth as the rest of `/api`."
- The same contract appears in `work/tickets/F-706.4/consult-software-architect.md:104-111` (R-G) and
  `work/tickets/F-706.4/plan.md:247-251`.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | A signed-in user gets their own balance, welcome state, costs, capReached and provider, and never another user's | `creditsRoute.test.ts › 200 shape: exact keys, balance built from the 4 fields only, costs {photo_fill:1, suggest:1}, no sticker, no cap/spent/remaining`; `› uses the session userId; ?userId= in the query is ignored`; `creditsRoute.db.test.ts › user B's GET never shows A's lasting credits` |
| 2 | A user with no ledger rows gets the lazy grants in the response (welcome pending or approved per D53) | `creditsRoute.db.test.ts › new user: 200 with welcome "pending", monthly 60, lasting 0, total 60, and one welcome row plus one monthly row exist`; `› existing user with an approved welcome row: welcome "approved", lasting 300, total 360` |
| 3 | capReached is true exactly when the spend meter would refuse the next cheapest AI call | `spend.test.ts › wouldRefuse: spent + est > CAP only; null est is refused`; `› cheapestEstimate(gemini, gemini-2.5-flash) = photo_fill estimate (10240), null for an unpriced model`; `spend.db.test.ts › capReached at remaining = est + 1, est (false, reserve succeeds) and est − 1 (true, reserve is cap_reached)`; `creditsRoute.test.ts › capReached passes through from spend.capReached({provider, model}) with SHARED_TEXT` |
| 4 | Route tests use injected fakes, and a DB test covers the balance path | the `server/ai/creditsRoute.test.ts` file (fakes from `server/test/fake-ai.ts`); the `server/ai/creditsRoute.db.test.ts` file (real Postgres, skipped when no DB, like the other `*.db.test.ts` files) |
| 5 | All checks pass (format, typecheck, test, build) | `pnpm format:check && pnpm typecheck && pnpm test && pnpm build` |

## Ming verification after merge
None (ticket: "Manual: none"). F-706.7 consumes the endpoint, and the release rule D52/D55 applies.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/creditsRoute.js` | New: `handleAiCredits(req, res, { ai, userId, id, log })` (see Approach step 4) | Scope, AC1–AC3 (consult R1) | Yes |
| `server/api.js` | `match()` (lines 32-37): add `if (parts.length === 4 && a === "ai" && b === "credits") return { route: "/api/ai/credits", allow: "GET" };` next to `tag-photo`. Dispatch it before the tag-photo line at `:181`: `if (m.route === "/api/ai/credits") return await handleAiCredits(req, res, { ai, userId, id, log });`. Add the import | Routing, auth (consult F7, R1) | Yes |
| `server/ai/spend.js` | Add the pure exports `USER_KINDS`, `cheapestEstimate(provider, model)` and `wouldRefuse(spentMicroUsd, est)`. `reserve` uses `wouldRefuse` at `:81` (same predicate, so AC3 holds by construction). Add the meter method `capReached({ provider, model })` as a read-only transaction, and extend the `SpendMeter` typedef (`:17-40`). Move the spent SQL (duplicated at `:77` and `:141`) into one constant | AC3; ticket "only `spend.js` imports `spendPrices.js`" | Yes |
| `server/ai/appKeys.js` | Add `has(provider)`: an invalid provider gives `false` without touching the pool; otherwise read-only `select 1 from ai_app_keys where provider = $1`; never decrypts | `provider` field (consult F6, R5) | Yes |
| `server/test/fake-ai.ts` | `fakeAppKeys`: add `has()` with option `{ has?: boolean }` (default true) and a separate `hasCalls` list. `fakeCredits`: add `balance(userId)`, which records `balance:<userId>`, returns `{period:"2026-11", monthly, lasting, total, welcome}` from options, takes an optional `extra` field to prove that nothing leaks, and has a `fail` switch that throws. `fakeSpend`: add `capReached(p)`, which records `p` and returns `state.capReached` (option, default false) | Route tests with fakes (AC4, D45) | Yes |
| `server/ai/credits.test.ts` | Line 49/61 importer allow-list: `["app.js", "creditsRoute.js", "paidCall.js"]`, with the test title updated. The route imports only the `CREDIT_PRICES` constant | Costs come from `CREDIT_PRICES` (ticket) | Yes |
| `server/ai/creditsRoute.test.ts` | New route tests with fakes (see Tests) | AC1, AC3, AC4 | Yes |
| `server/ai/creditsRoute.db.test.ts` | New real-Postgres test through `createApp` with `ai: { kek }`, so `app.js:76-84` builds the real ledger, meter and app-key store | AC1, AC2, AC4 | Yes |
| `server/ai/spend.test.ts` | Unit tests for `wouldRefuse`, `cheapestEstimate` and `USER_KINDS` | AC3 | Yes |
| `server/ai/spend.db.test.ts` | Test the `capReached` boundary next to the existing `:142` reserve boundary test | AC3 | Yes |
| `server/ai/appKeys.test.ts` / `server/ai/appKeys.db.test.ts` | `has` rejects an invalid provider before touching the pool (unit). `has` is false before `put`, true after and false after `delete` (DB) | `provider` field | Yes |

There is no client change (F-706.7) and no change to `app.js`: `credits`, `spend` and `appKeys` are already in
`AiContext` (`server/app.js:76-84`, `server/ai/routes.js:21`).

## Data model / migration
None. The endpoint reads `credit_grants`/`credit_ops` through `ledger.balance()` (which may insert the lazy grant
rows, as F-706.1 already does), `ai_spend_ops` through the meter, and `ai_app_keys` (existence only).

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/ai/credits` | none (the query string is ignored) | `200 { credits: { balance: { period: "YYYY-MM", monthly: int, lasting: int, total: int }, welcome: "approved" \| "pending", capReached: boolean, costs: { photo_fill: 1, suggest: 1 }, provider: "gemini" \| null } }`, `Cache-Control: no-store` (from `sendJson`, `server/http.js:41`) | 200; 401 (upstream auth); 405 + `Allow: GET` (from `match`); 503 `server_misconfigured` (no AI context); 503 `db_unavailable` (`credits`, `spend` or `appKeys` null); DB errors through `mapDbError` (`internal` carries `requestId`) | Any signed-in user, own data only (the session `userId`) |

The body never contains spend numbers (cap, spent, remaining, estimates), the `sticker` cost, a key or a key hint.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `creditsRoute.test.ts › 200 shape: exact top-level and nested keys; balance has exactly period/monthly/lasting/total even when the ledger returns an extra field; costs exactly {photo_fill:1, suggest:1} (no sticker); body has no capMicroUsd/spentMicroUsd/remainingMicroUsd` | AC1, consult R2/F3 |
| `creditsRoute.test.ts › uses the session userId (fake records balance:<OWNER_A>); a ?userId=<OWNER_B> query is ignored` | AC1 |
| `creditsRoute.test.ts › welcome "pending" from the ledger is passed through` | AC2 (route side) |
| `creditsRoute.test.ts › capReached true/false comes from spend.capReached, called once with {provider:"gemini", model:"gemini-2.5-flash"}` | AC3 |
| `creditsRoute.test.ts › provider "gemini" when has() is true, null when false; appKeys.open is never called` | provider, consult R5 |
| `creditsRoute.test.ts › ai context null → 503 server_misconfigured` | Scope |
| `creditsRoute.test.ts › credits/spend/appKeys null → 503 db_unavailable` (one case each) | consult R6 |
| `creditsRoute.test.ts › ledger throws → mapped error, internal carries requestId, log has only {event:"ai_credits", id, code}` | consult R6 |
| `creditsRoute.test.ts › unauthenticated → 401; POST → 405 Allow: GET; response has Cache-Control: no-store` | Auth, consult R7 |
| `creditsRoute.test.ts › static: creditsRoute.js never matches /appKeys\.open\(\|openAppKey\|\.reserve\(\|\.commit\(\|\.refund\(\|\.settle\(/ and does not import spendPrices.js` | Read-only intent |
| `spend.test.ts › wouldRefuse: spent + est > CAP is true; spent + est = CAP is false; null est is true` | AC3 |
| `spend.test.ts › cheapestEstimate: gemini/gemini-2.5-flash = estimateMicroUsd(…, "photo_fill") = 10240 (< suggest 15040); unknown model → null; USER_KINDS = ["photo_fill", "suggest"]` | AC3, consult F5 |
| `spend.db.test.ts › capReached({gemini, gemini-2.5-flash}): preload spent = CAP − est − 1 → false; CAP − est → false and reserve then succeeds; CAP − est + 1 → true and reserve is cap_reached; unpriced model → true; inserts no row` | AC3 |
| `appKeys.test.ts › has rejects an invalid provider (false) before touching the pool` | provider |
| `appKeys.db.test.ts › has: false before put, true after put, false after delete; never decrypts (works with a wrong kek)` | provider |
| `creditsRoute.db.test.ts › new user: 200, welcome "pending", balance {period, monthly:60, lasting:0, total:60}; credit_grants has one monthly row and one pending welcome row for the user` | AC2, AC4 |
| `creditsRoute.db.test.ts › existing user (approved welcome row inserted by admin): welcome "approved", lasting 300, total 360` | AC2 (D53, "Existing accounts must read welcome=approved") |
| `creditsRoute.db.test.ts › user B's GET never shows A's lasting credits (A has 300 approved; B sees lasting 0, pending)` | AC1 |
| `creditsRoute.db.test.ts › provider null with no ai_app_keys row; "gemini" after appKeys.put("gemini", …); capReached false on an empty meter` | provider, AC3 smoke |

## Approach
0. **Before coding**, compare the contract with the F-706.7 plan:
   `git show origin/ticket/F-706.7:work/tickets/F-706.7/plan.md`. Record the result in `impl-log.md`. If the
   field names, value sets or codes differ from the API contract above, stop and report to the orchestrator; do not
   follow either version silently (see Assumptions A1).
1. **`spend.js`**:
   - Add `export const USER_KINDS = Object.freeze(["photo_fill", "suggest"])`.
   - Add `export function cheapestEstimate(provider, model)`: the minimum non-null `estimateMicroUsd` over
     `USER_KINDS`, or `null`.
   - Add `export function wouldRefuse(spent, est)`: `est === null || spent + est > MONTHLY_CAP_MICRO_USD`.
   - `reserve` keeps its early `unpriced` return and uses `wouldRefuse(spent, est)` instead of the inline comparison
     at `:81`.
   - New meter method `async capReached({ provider, model })`: `est = cheapestEstimate(...)`. If `est` is null,
     return `true` without a DB call. Otherwise read spent for `spendPeriod(now())` in
     `withSpendMeter(..., { readOnly: true })` and return `wouldRefuse(spent, est)`.
   - Keep the spent SQL in one constant used by reserve, status and capReached.
   - No other file imports `spendPrices.js`, and only `app.js` imports `spend.js` (`spend.test.ts:106-121` stays
     green).
2. **`appKeys.js`**: add `has(provider)` as in the files table. Update the header comment ("existence check, no
   decrypt").
3. **`api.js`**: add the match entry and dispatch line. Auth already runs upstream. A GET is not subject to the
   `sec-fetch-site` check (`:145-149`), which is acceptable (consult R3).
4. **`creditsRoute.js`** (`// @ts-check`, header comment):
   - If `!ai`, answer 503 `server_misconfigured`. Take `{ credits, spend, appKeys }` from `ai`; if any is null, answer
     503 `db_unavailable`.
   - In `try`, run in parallel:
     `[b, capReached, hasKey] = await Promise.all([credits.balance(userId), spend.capReached({ provider: SHARED_TEXT.provider, model: SHARED_TEXT.model }), appKeys.has(SHARED_TEXT.provider)])`.
     Comment: `balance()` is a write transaction on purpose. It applies the lazy grants (idempotent,
     `on conflict do nothing`) and takes the per-user lock, so clients fetch on mount and after a paid call, never on
     a timer.
   - Respond with `sendJson(res, 200, { credits: { balance: { period: b.period, monthly: b.monthly, lasting: b.lasting, total: b.total }, welcome: b.welcome, capReached, costs: { photo_fill: CREDIT_PRICES.photo_fill, suggest: CREDIT_PRICES.suggest }, provider: hasKey ? SHARED_TEXT.provider : null } })`.
   - In `catch`, follow `routes.js:95-99`: `mapDbError` plus
     `log({ event: "ai_credits", id, code: mapped.code, ...dbLogFields(err) })`, and add `requestId` on `internal`.
   - Imports: `../http.js`, `../errors.js`, `./credits.js` (`CREDIT_PRICES` only), `./shared.js`. No import of
     `spend.js` or `spendPrices.js`.
5. **Fakes and tests** as listed. Route tests start `createApp` with fakes, like `tagPhoto.test.ts:68-110`. The DB
   test uses `createTestDb({ owner: true })` + `runMigrations` + `createApp({ pool, ai: { kek }, auth: headerAuth() })`,
   mirroring `credits.db.test.ts:76-91` and `creditAdmin.db.test.ts:173`.
6. Run the checks (format, typecheck, test, build). Adding `capReached` to the `SpendMeter` typedef can break
   typecheck where a test passes a partial fake meter without a cast (for example the `spendMeter` fake in
   `adminCreditRoutes.test.ts:66`). Fix these by adding the method to the fake, not by loosening the typedef.

Rules: R1 holds (server-only; the client reads it through `WardrobeRepo` in F-706.7). R3/R4 hold: no key, hint or
ciphertext in the response or logs, and `has()` never decrypts. R5 holds: the balance is computed from grants and
ops, nothing is stored. R7: nothing outside this list. R8: new pure logic (`wouldRefuse`, `cheapestEstimate`) has
unit tests. R2's Supabase wording is outdated, and this ticket needs no migration.

## Specialist input used
`consult-software-architect.md`:
- F1–F7: adopted as the factual basis. The code was re-checked on main: `credits.js:242-258`, `spend.js:81,135-154`,
  `spendPrices.js:24-28,69-71`, `appKeys.js:40-58,111-133`, `api.js:32-37,145-149`.
- R1: adopted, with an extra finding. `credits.test.ts:61` allows only `app.js`/`paidCall.js` to import
  `credits.js`, so the allow-list gains `creditsRoute.js` for the `CREDIT_PRICES` constant.
- R2, R3, R5, R6, R7, R8, R9: adopted.
- R4: adopted in substance, changed in form. `spend.test.ts:114` asserts that only `app.js` imports `spend.js`, so
  the route cannot import an exported helper. The cap check is therefore a meter method `spend.capReached({provider,
  model})`, built on exported pure helpers that tests can import. The pure helper `wouldRefuse` is shared with
  `reserve`, so "exactly when refused" holds by construction. Kinds are limited to `USER_KINDS` (photo_fill,
  suggest), not all `KIND_CEILINGS`, so a future sticker price cannot affect this flag.
- Q1: default kept (one boolean, per the F-706.7 contract). Q2: default `capReached: true` for an unpriced model (A3).
  Q3: see A1. Q4: no rate limit (A4).

## Assumptions
- **A1 — F-706.7 contract diff not done at plan time.** The planner session had no shell, so
  `git show origin/ticket/F-706.7:work/tickets/F-706.7/plan.md` could not be run (git objects are compressed). The
  contract here comes from the three agreeing sources on main: `ticket.md:26`, F-706.4 `plan.md:247-251` and F-706.4
  consult R-G. The orchestrator (at the plan-approval gate) or the implementer (step 0) does the diff. A difference
  stops implementation.
- **A2 — The lazy grant runs on GET** (ticket and consult R3). A cross-site GET can at most create the user's own
  idempotent grant rows early. The response itself is not readable cross-origin.
- **A3 — Unpriced shared model gives `capReached: true`**, and `provider` still reflects key existence. Paid calls
  answer 503 `server_misconfigured` in that case anyway (`paidCall.js:138`), so the UI shows "AI off" and makes no
  call.
- **A4 — No rate limit on the GET.** Default per consult Q4. The per-user advisory lock bounds concurrent work per
  user. If needed later, a follow-up adds a `credits` limiter kind.
- **A5 — Snapshot, not authority.** The balance and capReached can be stale by the time the user taps; 402/503 from
  `paidCall` stay authoritative. F-706.7 refetches after each paid call and after 402 or `ai_cap_reached`.
- **A6 — Key present but undecryptable** still reports `provider: "gemini"`. The paid call then answers 409
  `key_unreadable`. This is accepted (consult risk 3).
- **A7 — Hotspots (expect a rebase).** `server/api.js` (`match()` and dispatch) and `server/test/fake-ai.ts` are
  shared with every AI/admin ticket. T-031 (BLOCKED, "Auth and server tidy-ups") may touch `server/api.js`.
  F-706.6.x and F-707.x (open branches) may touch `server/test/fake-ai.ts` or `server/ai/spend.js`. F-706.7 (BLOCKED)
  is the consumer and edits only client files.

## Blocking questions
None.

## Split proposal
None. Estimate: about 120 production lines (`creditsRoute.js` about 60, `spend.js` about 35, `appKeys.js` about 15,
`api.js` 4) and about 250 test lines.
