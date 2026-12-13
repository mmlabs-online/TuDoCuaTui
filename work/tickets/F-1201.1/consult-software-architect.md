# Consult — software-architect — F-1201.1 (2026-12-13, batch 2026-12-13-1)

## Findings
- F-1200 is not in this checkout yet. `server/api.js:156` still lets only the owner into `/api/admin/*` (`isOwner`), and `adminRoutes.js:46`, `adminCreditRoutes.js:39` and `characterRoutes.js:69` repeat that owner check. The plan has to build on F-1200's admin/owner helper, not on `isOwner`.
- **Scope conflict:** `docs/feature-list.md:518` says "owner-only `GET`/`PUT`". The ticket and D61/OQ-36 (`feature-list.md:562`) say admins may do both and only raising the cap is owner-only. D61 is the later decision, so follow the ticket and record that the line-518 wording is superseded.
- Every place that reads the two constants:
  - `CREDIT_PRICES` / `creditPrice(kind)` in `server/ai/creditMath.js` is read by:
    - `credits.js:179`, the price written when the ledger reserves.
    - `creditsRoute.js:40-42`, the costs shown by `GET /api/ai/credits`.
    - `renderPlan.js:73` `renderCost`, which is called by `renderRoute.js:121` and by the lookup's displayed `cost` at `renderLookup.js:105`.
    - The `sticker: 10` entry, which F-1201 does not mention.
  - `MONTHLY_CAP_MICRO_USD` is read in `spend.js:73` (`wouldRefuse`, used by both `reserve` and `capReached`) and `spend.js:114,173,175` (the cap/remaining figures in `status()`, which the admin spend view shows).
- **Price 0 trap 1:** `renderRoute.js:121` reads `renderCost === 0` as "free answer, no draw". If the render price is 0, it returns the latest render or `null` and never draws.
- **Price 0 trap 2:** `credit_ops.credits` has `check (credits between 1 and 1000)` (`20261122120000_credit_ledger.sql:45`), so a reservation at price 0 fails in the DB.
- Commit and refund settle the stored row (`credits.js` settle path) and never read the price again. AC2 (open reservations keep their amount) holds if nothing re-reads the price at settle time.

## Recommendations
1. **Settings module** (`server/ai/settings.js`), with access path `withAiSettings` in `db.js`, built like `withSpendMeter` (maintenance-scoped, RLS in the same migration):
   - `get()` returns a frozen `{prices, capMicroUsd, tryOnEnabled}`.
   - TTL of about 10 s.
   - Concurrent misses share one DB read.
   - `invalidate()` is called after the PUT commits.
   - A failed read is not cached, and there is no fallback to the old constants. A failure throws `settings_unavailable`, which maps to a 503 before any reservation is made (fail closed, AC "DB read failure").
   - TTL plus invalidate is enough for one Node process. Note that a second replica would only see changes after the TTL.
2. **Cap: read it inside the `reserve` transaction, not from the cache.** It is one row read under the existing advisory lock, which makes "lowering the cap turns AI off at once" literally true (AC4) and fails closed by itself. `wouldRefuse(spent, est, cap)` takes the cap as a parameter. `capReached` and `status` can use the cached value.
3. **Prices: read once per request at the route boundary and pass them down** (pure functions, matches R8):
   - `creditPrice(kind, prices)` and `renderCost(r, {redraw, price})`.
   - `ledger.reserve(userId, opKey, kind, price)`, or have the ledger read the snapshot itself. Either way, the reserved row stores the price used.
   - Keep `CREDIT_PRICES` only as `DEFAULT_CREDIT_PRICES`, used for the migration defaults and tests.
4. **Separate "needs a draw" from "costs credits"** in `renderPlan` (for example `needsDraw(r, {redraw})`). For a price of 0, either skip the ledger reservation but keep the spend-meter reservation, or allow prices 1–100 only. Decide which before planning.
5. **Try-on switch in `renderRoute`:**
   - Check it after the free-answer branch (cached or existing renders stay viewable at 0 credits, OQ-28) and before `renderSlots`, `limiter`, `claimRender` and `runPaidCall`.
   - Return a distinct code, for example `409 try_on_off`.
   - `GET /api/ai/credits` adds `render.enabled`. The lookup's `cost` should not offer a paid draw while try-on is off.
   - Photo fill and suggest never read the flag.
6. **Validation:**
   - Pure parser: prices are integers 0–100 (or 1–100), cap is an integer from 0 to `HARD_CAP_CEILING_MICRO_USD` (20_000_000, a server constant).
   - DB `CHECK`s repeat the same limits.
   - Reject unknown keys. Accept only the kinds the ticket lists, unless sticker is added.
7. **Owner-only raise:** inside the PUT transaction, `select … for update` the current row and compare `newCap > oldCap`. If it is a raise and the caller is not the owner, answer 403. Comparing against the cached value would be racy.
8. **Audit (F-1202):** the PUT writes the settings row and the audit row with old and new values in one transaction (F-1202's AC). F-1202's insert helper therefore needs to take an open `client`; agree on that interface with the parallel plan now.

## Risks
- The client sees prices up to one TTL old. A user can see 13 credits and be charged a new price on the next tap. OQ-35 accepts this; mention it in the plan.
- Moving `renderCost` and `creditPrice` from sync constants to injected prices touches many tests (`creditMath`, `renderPlan`, `paidCall`, `credits`). `credits.test.ts:38` ties the migration's kind list to `Object.keys(CREDIT_PRICES)`.
- Price 0 has two failure paths (the free-answer branch and the DB check above).
- High tier (migration plus auth role), so the plan needs Ming's approval.

## Open questions
1. Price 0: does it mean "free, no ledger reservation", or should the minimum be 1?
2. Is `sticker` editable, or does it stay a constant?
3. Is the hard ceiling an env var or a code constant? OQ-25 says "server config", and a code constant is simpler and cannot be widened by mistake.
4. Should `PRICE_VERSION` or a settings version be stored on `credit_ops`, so price changes can be audited per reservation?
