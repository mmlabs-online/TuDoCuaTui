# Consult — database-optimizer — F-1201.1 (2026-12-13, batch 2026-12-13-1)

**Findings**

- Template: `credit_settings` (db/migrations/20261122120000_credit_ledger.sql:18-24, 82-84). It is a single row (`id boolean primary key default true check (id)`) with per-column CHECK ranges. It is seeded by `insert ... default values`, so the column defaults are the seed. RLS is ENABLE + FORCE with a `select using (true)` policy. 20261123120000_credit_admin.sql:82 adds an UPDATE policy gated on `current_setting('tudo.maintenance', true) = 'credit-admin'`.
- Maintenance values live in server/db.js as one `withX` wrapper per value. Each sets `tudo.maintenance` and clears `app.user_id`. Examples are `withSpendMeter` ("ai-spend", :120), `withCreditAdmin` ("credit-admin", :160) and `withCharacterAdmin`. `MAINTENANCE_TASKS` (:40) lists only the read-only sweeps. Wrappers are documented as "only module X calls it".
- Prices today:
  - `CREDIT_PRICES` is a frozen constant in server/ai/creditMath.js:6: photo_fill 1, suggest 1, sticker 10, outfit_render 13. `creditPrice(kind)` returns null for unknown kinds.
  - Consumers are credits.js `reserve` (:179), creditsRoute.js:40-42 (GET /api/ai/credits costs) and renderPlan.js:73 (`CREDIT_PRICES.outfit_render`, price 0 when cached or no garments).
- Reservations already store their amount. `credit_ops.credits` plus `monthly_part` and `lasting_part` are written at reserve time (credits.js:203-217), and the table has a CHECK that the parts sum to `credits`. Commit and refund act on the stored row. So "open reservation settles at its reserved amount" needs no schema change. The only requirement is that settle never re-reads the price.
- Constraint clash: `credit_ops.credits` is CHECK 1..1000, and the migration file's `kind` CHECK lists only photo_fill, suggest and sticker. A later migration presumably adds outfit_render, so verify that. The spec allows price 0, so a 0-price kind must skip reserve entirely, as cached renders already do (renderPlan.js:73). Otherwise the insert fails.
- Spend cap: `MONTHLY_CAP_MICRO_USD = 20_000_000` is a constant in server/ai/spendPrices.js:9. spend.js uses it in `wouldRefuse` (:73, which `capReached` also reaches), in the `reserve` cap_reached result (:114) and in `status()` (:173-175). Spent is the sum of `ai_spend_ops.estimate_micro_usd` for the period, excluding 'released' rows (:46). `reserve` runs under `pg_advisory_xact_lock` in one `withSpendMeter` transaction, so a cap read in the same transaction is race-free. `wouldRefuse` is pure and sync. `capReached` and `status` open their own transactions. Unpriced models give `est === null`, which is refused (D53).
- A lowered cap turns AI off at once for free. `spent + est > cap` fails as soon as the new cap is read, provided the cap is not cached beyond the TTL. The hard ceiling ($20) must stay a server-config constant, since it is not DB-editable.

**Recommendations**

1. New migration, expand-only, with a header and rollback comment as in the credit ones. Table `app_settings`, using the same single-row `id boolean` pattern. Columns:
   - `price_photo_fill`, `price_suggest`, `price_sticker` and `price_outfit_render`, each `int not null check (between 0 and 100)`.
   - `monthly_cap_micro_usd bigint not null check (between 0 and 20000000)`.
   - `tryon_enabled boolean not null default true`.
   - `updated_at`, and optionally `updated_by uuid`.
   - Defaults of 1, 1, 10, 13, 20000000 and true equal today's constants. Seed with `insert ... default values`.
   - Add a unit test that fails if the migration defaults and the JS constants drift.
2. RLS: ENABLE and FORCE. Make SELECT policies match the readers. A new maintenance value `ai-settings` gets SELECT only for server read paths (reserve, spend, render, credits route). A write wrapper `withAiSettingsAdmin` (value `ai-settings-admin`) gets UPDATE only, with USING and WITH CHECK, and no insert or delete. Add both to db.js with "only X calls it" docs. Do not use `select using (true)` as credit_settings does, because the ticket asks for a narrow access path.
3. Settings reader module, e.g. server/ai/appSettings.js:
   - Reads the row through `withSettings` (readOnly) with a short TTL (about 10-30 s).
   - Invalidates its cache on a successful PUT in the same process.
   - Fails closed. On a DB error with no fresh cache, it throws or returns "AI off". Do not fall back to the constants or to a stale cache beyond the TTL.
   - Maps the failure to a refusal (503 or cap_reached) and never to a provider call. This follows how an unpriced model is already refused.
   - Validates the row shape on read, since a non-integer or out-of-range value means fail closed.
4. Thread the settings in by injection, not by importing constants. `creditPrice(kind, settings)`, `wouldRefuse(spent, est, capMicroUsd)` and `createSpendMeter(pool, {settings})` follow the existing `{ now }` opts style. Keep `CREDIT_PRICES` and `MONTHLY_CAP_MICRO_USD` as the defaults and seed source. Note that `estimateMicroUsd` (the model price table) is unchanged.
5. Reserve: `credits.reserve` takes the price from the settings and stores it in `credits`, as it does now. Price 0 must short-circuit before the insert, using the same path as the cached-render price-0 case. Commit and refund must not call `creditPrice`. The DB test should reserve at price 13, change it to 5, commit the old op, and check that it settles at 13 while a new reserve stores 5.
6. Render route: check `tryon_enabled` first, before any reservation, key lookup or provider call. Return a distinct error code, such as `tryon_disabled`. The existing-render read path must not consult the flag or price (0 credits).
7. `GET /api/ai/credits` reads costs and tryon state from the same reader, so they stay within one TTL of the DB. renderPlan.js:73 must take the price from the settings too.
8. Admin PUT: the owner-only cap check compares the new cap to the stored value inside the same transaction (`select ... for update`) to avoid races. Non-owner admins get 403 when the cap goes up and may lower it. Write the audit entry in the same transaction. Check how the existing admin routes in adminCreditRoutes.js and creditAdmin.js audit, and reuse that. Log fixed fields only, no amounts, per that file's convention. The audit table needs its own RLS.

**Risks**
- A per-process TTL cache means a cap raise or lower is delayed up to the TTL on other instances. This is fine on a single home server. The "lowered cap turns AI off at once" criterion holds only if the cap is read in the reserve transaction or the cache is invalidated on PUT. Prefer reading the cap inside the `reserve` transaction (cheap, under the advisory lock).
- Several callers (`capReached`, `status`, `reserve`) each need the cap. Missing one leaves the old constant in use. Add a grep test or a single accessor.
- A 0-price kind that still reaches the insert fails the `credits >= 1` CHECK.
- Migration risk tier is High (db/migrations), so the plan gate applies. Note that R2 in CLAUDE.md names `supabase/migrations/`, but the repo uses `db/migrations/`.

**Open questions**
- Should the cap be stored in micro-USD, or in whole dollars with a conversion (OQ-35/36 wording)?
- Should ceilings for prices and the cap be validated at the API, the DB, or both? I recommend both.
- Where do audit entries live? Is there an existing audit table, or does this ticket add one?
- Does `tryon_enabled=false` also hide the price in `GET /api/ai/credits`?
