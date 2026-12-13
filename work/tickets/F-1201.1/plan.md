Status: READY

# Plan: F-1201.1, AI settings store and API (slice F-1201.1a: store, migration, readers)

## Scope summary
From `docs/feature-list.md` E12, F-1201.1 (line 518):
> **F-1201.1 Settings store and API:** one app-wide settings row (new migration, a narrow access path as in F-706 because it does not fit `owner_only`) holding the credit price per action, the monthly spend cap and the try-on switch; owner-only `GET`/`PUT`; defaults equal today's constants so the migration changes nothing. Prices and the cap are read by the reserve path, not cached longer than a short TTL fixed in the plan.

F-1201 AC (lines 522-529):
> - Non-admins get 403 on every new route (test).
> - A price change applies to reservations made after it; an open reservation commits or refunds at the amount it reserved (DB test).
> - `GET /api/ai/credits` shows the new prices and the try-on state within the TTL.
> - Try-on off: the render route answers a distinct error with no provider call and no reservation; the try-on screen shows an "off" state; existing renders stay viewable at 0 credits (OQ-28 default). Photo fill and suggestions are unaffected.
> - The cap cannot be set above the hard ceiling (OQ-25) or below 0. Lowering it below this month's spend turns AI off at once; nothing is refunded.
> - Prices are whole numbers within bounds fixed in the plan (for example 0 to 100); a price of 0 needs an extra confirmation, because the cap is then the only limit.
> - Every change writes an audit entry (F-1202) with old and new values.
> - **Technical notes:** the D53 rule that unpriced models are refused stays in code; this screen never edits the model price table.

From the open-question answers (lines 562-568) and `work/decisions.md` D61 ("Ming confirmed the proposed default of every E12 open question"):
> OQ-25: the owner may set any value from $0 to a hard ceiling of $20 held in server config; raising the ceiling needs a new decision [...]
> OQ-28: existing renders stay viewable at 0 credits, only new draws are blocked, and the switch covers try-on only (not photo fill or suggestions).
> OQ-35: no notice beyond the cost already shown before every tap (F-711.6), and no price above 100 credits without a new decision.
> OQ-36: replacing or deleting AI provider keys (F-706.3) and raising the spend cap stay owner-only; every other admin action is open to admins.
> OQ-24: not in v1; a provider or model change stays a decision plus a release.

D53: "unpriced models are refused; at the cap every AI route returns a distinct error with no provider call". D59(5): "Drawing or redrawing a render costs 13 credits [...] D53's sticker price of 10 no longer applies". D60: "`/api/admin/*` is allowed for admin or owner".

**Scope conflict (flagged):** line 518 says "owner-only `GET`/`PUT`". The ticket and D61/OQ-36 are later: admins may use both routes, and only raising the cap is owner-only. This plan follows D61 (consult-software-architect finding 2).

The ticket is larger than one cycle (see `## Split proposal`). **This plan covers slice F-1201.1a**: the migration, the settings reader, and every consumer (reserve, spend meter, render, credits route). It changes no behaviour while the row holds its defaults. Slice **F-1201.1b** (admin `GET`/`PUT`, owner-only cap raise, audit) is outlined, and its API contract, which F-1201.2 builds on, is fixed in `## API contract`.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Non-admins get 403; raising the cap as a non-owner admin gets 403 | **Slice F-1201.1b** (`server/ai/adminAiConfigRoutes.test.ts`). In this slice: no new route exists; `server/ai/aiConfig.db.test.ts` › "RLS: withUser and photo-sweep see 0 rows and cannot write; only 'ai-config-admin' can update" proves the narrow DB path |
| 2 | A price change applies to reservations made after it; an open reservation commits or refunds at its reserved amount (DB test) | `server/ai/aiConfig.db.test.ts` › "price change: op A reserved at 13, price set to 5, op B reserves 5; A commits at 13, B refunds 5; balances match" |
| 3 | Try-on off: distinct error, no provider call, no reservation; existing renders viewable at 0 credits; photo fill and suggestions unaffected | `server/ai/renderRoute.db.test.ts` › "try-on off: POST 409 tryon_off, fetch never called, no credit_ops / ai_spend_ops / tryon_renders row" and "try-on off: a ready render still answers a normal tap (cached, 0 credits) and the GET lookup returns it"; `server/ai/paidCall.test.ts` › "outfit_render with tryOnEnabled false -> 409 tryon_off before appKeys.open and credits.reserve; photo_fill and suggest proceed"; `server/ai/tagPhoto.test.ts` / `suggestOutfits.test.ts` › "try-on off does not affect …" |
| 4 | Cap is between $0 and the $20 hard ceiling in server config; prices whole numbers 0–100; lowering the cap below this month's spend turns AI off at once | DB bounds: `aiConfig.db.test.ts` › "check constraints: price -1/101/1.5, cap -1/20000001 rejected (23514); single row"; parser bounds: `aiConfigRules.test.ts` › "parseAiConfigRow …" (API body bounds are slice b); immediate: `spend.db.test.ts` › "cap lowered below this month's spend -> next reserve cap_reached and capReached true with no TTL wait; nothing refunded" |
| 5 | `GET /api/ai/credits` reflects new prices and try-on state within the TTL | `server/ai/creditsRoute.db.test.ts` › "costs and render.enabled follow ai_config within AI_CONFIG_TTL_MS (cached before, new after)"; `server/ai/aiConfig.test.ts` › TTL / invalidate cases |
| 6 | Every change writes an audit entry with old and new values | **Slice F-1201.1b** (`adminAudit.db.test.ts` and `aiConfig.db.test.ts` cases listed in the split outline) |

## Ming verification after merge
- Apply the migration on the home server (the normal `migrate` one-shot of the deploy) and confirm `/readyz` is green.
- Signed in, open the try-on screen and AI photo fill: costs still read 1 / 1 / 13 and nothing changed (defaults equal the old constants). The admin spend view still shows the $20 cap.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `db/migrations/20261213160000_ai_config.sql` (new) | Table `ai_config` (one row, defaults = today's constants), RLS enable + force, `ai_config_read` and `ai_config_admin_update` policies; widen `credit_ops_credits_check` to `0..1000` | AC2-AC5, price 0 (A3) | Yes |
| `db/migrations/README.md` (after line 32) | One bullet on `20261213160000_ai_config` (readers, writer, not in backup, credits check widened) | Docs convention | Yes |
| `server/migrator.js` (lines 112-134) | `AI_CONFIG_VERSION = "20261213160000"`; `ai_config` in `RLS_TABLES` | RLS forced guard | Yes |
| `server/db.js` (new function after line 191) | `withAiConfig(pool, fn)`: always read-only, value `'ai-config'`, blanks `app.user_id`; "Only server/ai/aiConfig.js calls it" | Narrow read path | Yes |
| `server/ai/aiConfigRules.js` (new, pure) | `PRICED_KINDS`, `PRICE_MAX = 100`, `HARD_CAP_CEILING_MICRO_USD`, `DEFAULT_CAP_MICRO_USD`, `DEFAULT_AI_CONFIG`, `parseAiConfigRow(row)` | One home for the bounds and defaults (R8) | Yes |
| `server/ai/aiConfig.js` (new) | `AI_CONFIG_TTL_MS = 10_000`; `readCapMicroUsd(client)`; `createAiConfig(pool, { now, ttlMs })` → `{ get(), invalidate() }`. The only module with `ai_config` SQL | Cached reader, fail closed | Yes |
| `server/ai/creditMath.js` (lines 5-21) | `creditPrice(kind, prices)` reads the injected prices (null for a kind not in `PRICED_KINDS`); `CREDIT_PRICES` stays as defaults + DB kind list; comment updated | Prices from settings | Yes |
| `server/ai/credits.js` (lines 171-180) | `reserve(userId, opKey, kind, price)`: kind must be a `CREDIT_PRICES` key, price an integer `0..PRICE_MAX`, else throw before the pool; stores `price` as now. Commit/refund untouched | AC2 | Yes |
| `server/ai/spendPrices.js` (lines 8-9) | Remove `MONTHLY_CAP_MICRO_USD` (moved to `aiConfigRules.js` as `DEFAULT_CAP_MICRO_USD`) | No stale cap constant left (consult risk) | Yes |
| `server/ai/spend.js` (lines 2-15, 67-74, 105-117, 164-200) | `wouldRefuse(spent, est, capMicroUsd)`; `reserve` reads the cap with `readCapMicroUsd(client)` after the advisory lock; `status()` and `capReached` read it in their own transaction | AC4 "at once" | Yes |
| `server/ai/paidCall.js` (typedef lines 81-94, lines 101-117) | Read `ai.aiConfig.get()` first; `outfit_render` with try-on off → `stop(409, "tryon_off")`; price = `creditPrice(kind, cfg.prices)`; `credits.reserve(userId, opKey, kind, price)`; `aiConfig` null → 503 | AC2, AC3, fail closed | Yes |
| `server/ai/renderPlan.js` (lines 8, 66-73) | `needsDraw(r, { redraw })`; `renderCost(r, { redraw }, price)` = `needsDraw ? price : 0` | Price-0 trap 1 | Yes |
| `server/ai/renderRoute.js` (lines 120-129) | Free answer on `!needsDraw(...)`; then `cfg = await ai.aiConfig.get()`; `!cfg.tryOnEnabled` → `fail(409, "tryon_off")` before the drive check, slot, limiter and claim | AC3 | Yes |
| `server/ai/renderLookup.js` (lines 13, 94-107) | `cost`: 0 when no draw is needed (no config read), else `cfg.prices.outfit_render` | AC5 consistency | Yes |
| `server/ai/creditsRoute.js` (lines 1-50) | Read `ai.aiConfig.get()` in the `Promise.all`; costs from `cfg.prices`; add `render.enabled: cfg.tryOnEnabled`; header comment | AC5 | Yes |
| `server/ai/routes.js` (line 18) | `AiContext` typedef gains `aiConfig?: ReturnType<typeof createAiConfig> \| null` | Types | Yes |
| `server/ai/catalog.js` (lines 37-67) | `tryon_off: 409` | Distinct code (AC3) | Yes |
| `src/shared/ai/errors.ts` (lines 4-34) | `tryon_off: 409` (parity with server; `server/ai/parity.test.ts`) | Parity | No |
| `src/features/settings/copy.ts` (lines 52-82) | `AI_ERRORS.tryon_off: "Thử đồ trên nhân vật đang tạm tắt"` (the `Record<AiErrorCode,…>` type requires it) | R6, typecheck | No |
| `server/app.js` (deps typedef lines 27-29, defaults lines 52-54, `aiContext` lines 82-102) | Dep `aiConfig = pool ? createAiConfig(pool, { now }) : null`; `aiContext.aiConfig = aiConfig` (one instance, slice b invalidates it) | Wiring | Yes |
| `server/README.md` (lines 67, 186, 188) | `GET /api/ai/credits` gains `render.enabled`; `POST /api/ai/render` 409 `tryon_off`; spend cap read from `ai_config` (ceiling $20 in code) | Docs | Yes |
| `server/test/aiConfig.ts` (new) | `fakeAiConfig(over?)` → `{ get, invalidate }` with `DEFAULT_AI_CONFIG` values; `failingAiConfig(err)` | Test plumbing | Yes |
| `server/ai/aiConfigRules.test.ts` (new) | Pure parser and constants, migration drift | AC4, R8 | Yes |
| `server/ai/aiConfig.test.ts` (new) | Reader: TTL, shared miss, no failure caching, invalidate, `readCapMicroUsd`; static source rules | AC5, fail closed | Yes |
| `server/ai/aiConfig.db.test.ts` (new) | Real Postgres: seed, checks, RLS, AC2 price change | AC2, AC4 | Yes |
| `server/ai/creditMath.test.ts` (lines 14-30) | `creditPrice(kind, prices)` cases | Signature | Yes |
| `server/ai/credits.test.ts` (3 reserve call sites) | Pass a price; add "throws on price -1, 101, 1.5, '13' before connect()" | Signature, R8 | Yes |
| `server/ai/credits.db.test.ts` (line 119 and 36 reserve call sites) | Line 119: `credits: 0` becomes `"ok"`, add `credits: -1` → 23514; local `reserve(u, k, kind)` helper passes `CREDIT_PRICES[kind]`; add a 0-price reserve case | A3, signature | Yes |
| `server/ai/creditAdmin.db.test.ts` (3 reserve call sites) | Pass a price | Signature | Yes |
| `server/ai/spend.test.ts` (lines 146-151) | `wouldRefuse(spent, est, cap)`; import `DEFAULT_CAP_MICRO_USD` | Signature | Yes |
| `server/ai/spend.db.test.ts` (16 cap references) | Import `DEFAULT_CAP_MICRO_USD`; new cap-lowering and status cases | AC4 | Yes |
| `server/ai/spendPrices.test.ts` (3 references) | Drop the `MONTHLY_CAP_MICRO_USD` assertion (moved to `aiConfigRules.test.ts`) | Moved constant | Yes |
| `server/ai/renderPlan.test.ts` (4 references) | `needsDraw` and `renderCost(…, price)` incl. price 0 | Price-0 trap 1 | Yes |
| `server/ai/paidCall.test.ts` (setup ~line 30, 8 ctx sites) | `ai.aiConfig: fakeAiConfig()`; reserve receives the price; try-on and failure cases | AC3, fail closed | Yes |
| `server/ai/tagPhoto.test.ts` (ctx line 113), `server/ai/suggestOutfits.test.ts` (ctx line 150) | Pass `aiConfig: fakeAiConfig()` to `createApp`; one "try-on off does not affect" case each | AC3 | Yes |
| `server/ai/creditsRoute.test.ts` (ctx line 52, shape test line 76) | `aiConfig` fake; shape gains `render.enabled`; config throws → mapped error | AC5 | Yes |
| `server/ai/creditsRoute.db.test.ts` | TTL case | AC5 | Yes |
| `server/ai/renderRoute.db.test.ts` | Try-on off and price-0 cases | AC3, A3 | Yes |
| `server/db.test.ts` | `withAiConfig` runs `begin read only`, sets `'ai-config'`, blanks `app.user_id` | Wrapper | Yes |
| `server/rls.db.test.ts` (catalog lines 375-386; pg_policies snapshot from line 394) | Add `ai_config` and its two policies | Catalog | Yes |
| `server/schema.db.test.ts` (lines 250-266) | `ai_config` in the forced list | Catalog | Yes |
| `server/migrator.db.test.ts` (lines 703-725) | `ai_config` in "all tables forced" | Catalog | Yes |

Before editing, grep for other callers: `rg "creditPrice\(|\.reserve\(|renderCost\(|wouldRefuse\(|MONTHLY_CAP_MICRO_USD" server src` (`photoQuota.reserve` is unrelated).

## Data model / migration
`db/migrations/20261213160000_ai_config.sql` (expand-only: an older image never reads `ai_config` and never writes a 0-credit op):

```
-- F-1201.1 (D61: OQ-25, OQ-28, OQ-35, OQ-36): app-wide AI config, one row: credit price per user action, monthly
-- spend cap, try-on switch. Defaults equal the former constants (CREDIT_PRICES 1/1/13, $20 cap), so this changes nothing.
-- Readers: 'ai-config' (withAiConfig, the cached reader in server/ai/aiConfig.js) and 'ai-spend' (withSpendMeter reads
-- the cap inside each meter transaction). Writer: 'ai-config-admin' (F-1201.1b), UPDATE only. No insert/delete policy.
-- The $20 bound repeats HARD_CAP_CEILING_MICRO_USD (server/ai/aiConfigRules.js); raising it needs a decision (OQ-25).
-- credit_ops.credits may now be 0: a price-0 action still records its op (idempotency and replay).
-- Not part of backup or restore.
-- Manual rollback (never run automatically; the credits check only while no 0-credit op exists):
--   drop table ai_config;
--   alter table credit_ops drop constraint credit_ops_credits_check,
--     add constraint credit_ops_credits_check check (credits between 1 and 1000);
create table ai_config (
  id boolean primary key default true check (id),
  price_photo_fill int not null default 1 check (price_photo_fill between 0 and 100),
  price_suggest int not null default 1 check (price_suggest between 0 and 100),
  price_outfit_render int not null default 13 check (price_outfit_render between 0 and 100),
  monthly_cap_micro_usd int not null default 20000000
    check (monthly_cap_micro_usd between 0 and 20000000),
  tryon_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into ai_config default values;
alter table ai_config enable row level security;
alter table ai_config force row level security;
create policy ai_config_read on ai_config for select
  using (current_setting('tudo.maintenance', true) in ('ai-config', 'ai-config-admin', 'ai-spend'));
create policy ai_config_admin_update on ai_config for update
  using (current_setting('tudo.maintenance', true) = 'ai-config-admin')
  with check (current_setting('tudo.maintenance', true) = 'ai-config-admin');
alter table credit_ops drop constraint credit_ops_credits_check;
alter table credit_ops add constraint credit_ops_credits_check check (credits between 0 and 1000);
```

- `int` for the cap: 20,000,000 fits, and pg returns a JS number (no bigint string parsing).
- The column check on `credit_ops.credits` was declared inline, so Postgres named it `credit_ops_credits_check`. `aiConfig.db.test.ts` asserts the name in `pg_constraint`. If it differs, the implementer fixes the migration before it is applied.
- There is no index beyond the primary key (single row).
- The table name avoids `ai_settings`, which is the existing per-user table, and the route name avoids `/api/ai-settings`.

## API contract
**This slice:**
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/ai/credits` | unchanged | unchanged plus `credits.render.enabled: boolean` (the try-on switch); `costs` come from `ai_config` (cached ≤ 10 s) | 200, 503 `db_unavailable` (config unreadable), 500 `internal` (invalid row) | signed-in user |
| GET | `/api/ai/render` (lookup) | unchanged | `cost` = 0 when a ready render answers or no garment is left, else the configured render price | unchanged | signed-in user |
| POST | `/api/ai/render` | unchanged | unchanged | adds **409 `tryon_off`** (switch off and a draw is needed; nothing reserved, no provider call) | signed-in user |
| POST | `/api/ai/tag-photo`, `/api/ai/suggest-outfits` | unchanged | unchanged (charged the configured price) | adds 503/500 when the config cannot be read (fail closed, before any reservation) | signed-in user |
| GET | `/api/admin/spend` | unchanged | `capMicroUsd` / `remainingMicroUsd` now from `ai_config` | unchanged | admin or owner (F-1200) |

**Slice F-1201.1b (contract fixed here; F-1201.2 builds on it):**
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/admin/ai-config` | none | 200 `AiConfigView` = `{ prices: { photo_fill: int, suggest: int, outfit_render: int }, capMicroUsd: int, capCeilingMicroUsd: 20000000, priceMax: 100, tryOnEnabled: boolean, updatedAt: string (ISO), canRaiseCap: boolean }` (fresh DB read, not the cache) | 200, 403 `forbidden`, 405 (`Allow: GET, PUT`), 503 `db_unavailable` | admin or owner (`canAdmin`); `canRaiseCap` = `isOwner` |
| PUT | `/api/admin/ai-config` | Exact body `{ prices: { photo_fill, suggest, outfit_render }, capMicroUsd, tryOnEnabled }` (a full replace, with no extra or missing keys). Prices are integers `0..100`. The cap is an integer `0..20000000` in micro-USD. | 200 `AiConfigView` (after commit; the in-process cache is invalidated) | 200, 400 `invalid_input` `{ field: "body" \| "prices.photo_fill" \| "prices.suggest" \| "prices.outfit_render" \| "capMicroUsd" \| "tryOnEnabled", reason: "shape" \| "priceInvalid" \| "capInvalid" \| "flagInvalid" }`, 403 `forbidden` (non-admin; or `capMicroUsd` > the stored cap while not the owner, logged `owner_only`), 403 `forbidden_origin`, 405, 503 `db_unavailable` | admin or owner. Only the owner may raise the cap; lowering it and every other field is open to admins |

Audit (slice b): action `ai_config.updated`, `targetUserId` null. `oldValue` and `newValue` are both `{ photoFill, suggest, outfitRender, capMicroUsd, tryOnEnabled }` (flat, no secrets). The row is written in the same transaction, and only when at least one value changed (A9).

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/aiConfigRules.test.ts` › "DEFAULT_AI_CONFIG equals CREDIT_PRICES (photo_fill, suggest, outfit_render), DEFAULT_CAP_MICRO_USD 20_000_000 and tryOnEnabled true; HARD_CAP_CEILING_MICRO_USD 20_000_000; PRICE_MAX 100; all frozen" | defaults |
| `server/ai/aiConfigRules.test.ts` › "migration defaults and checks match the constants" (readFileSync of `20261213160000_ai_config.sql`, comments stripped: `default 1/1/13`, `default 20000000`, `between 0 and 100` ×3, `between 0 and 20000000`) | drift (consult rec 1) |
| `server/ai/aiConfigRules.test.ts` › "parseAiConfigRow: valid row → frozen {prices, capMicroUsd, tryOnEnabled, updatedAt}; price -1, 101, 1.5, '13', null; cap -1, 20000001, 1e7+0.5, '20000000'; tryon_enabled 'true' / null; undefined row → throws" | AC4, fail closed |
| `server/ai/aiConfig.test.ts` › "get reads once and serves the cache within AI_CONFIG_TTL_MS; reads again after ttl (fake now)" | AC5 |
| `server/ai/aiConfig.test.ts` › "concurrent misses share one DB read" | TTL design |
| `server/ai/aiConfig.test.ts` › "a failed read rejects, is not cached, and the next get retries; an expired cache is never served after a failure (no stale fallback, no constants)" | fail closed |
| `server/ai/aiConfig.test.ts` › "invalidate forces the next read; an invalidate during an in-flight read stops that result from being cached" | slice b PUT |
| `server/ai/aiConfig.test.ts` › "readCapMicroUsd: 0 rows, 2 rows, out of range, non-integer → throws; valid → number" | AC4, fail closed |
| `server/ai/aiConfig.test.ts` › "static: only aiConfig.js, db.js and migrations mention ai_config / withAiConfig; no non-test source mentions MONTHLY_CAP_MICRO_USD; spend.js, paidCall.js, creditsRoute.js, renderPlan.js, renderLookup.js never import CREDIT_PRICES" | consult risk "a missed caller keeps the old constant" |
| `server/ai/aiConfig.db.test.ts` › "seeded single row equals DEFAULT_AI_CONFIG; second insert 23505; id false 23514" | defaults |
| `server/ai/aiConfig.db.test.ts` › "check constraints: each price -1 / 101, cap -1 / 20000001 → 23514; 0 and the maxima accepted (restored in finally)" | AC4 |
| `server/ai/aiConfig.db.test.ts` › "RLS: withUser select 0 rows, update/delete 0 rows, insert 42501; withMaintenance('photo-sweep') 0 rows; withAiConfig and withSpendMeter see 1 row, update 0 rows; 'ai-config-admin' (set_config in an admin-pool tx) updates 1 row; delete 0 rows under every value" | narrow path (AC1 groundwork) |
| `server/ai/aiConfig.db.test.ts` › "credit_ops_credits_check exists with 0..1000" (pg_constraint) | A3 |
| `server/ai/aiConfig.db.test.ts` › "price change: op A reserved at the configured 13, ai_config price set to 5 + invalidate, op B reserves 5; commit A → credits 13 and balance −13; refund B → balance restored; A's row never changes credits" | **AC2** |
| `server/ai/aiConfig.db.test.ts` › "a 0-price kind reserves a 0-credit op, replays on the same key, commits; balance unchanged (also with welcome pending and empty balance)" | A3 |
| `server/ai/credits.db.test.ts` › line 119 flipped (`credits: 0` ok), `credits: -1` → 23514 | A3 |
| `server/ai/credits.test.ts` › "reserve throws on an unknown kind, or a price of -1, 101, 1.5 or '13', before connect()" | R8 |
| `server/ai/creditMath.test.ts` › "creditPrice(kind, prices): configured value for photo_fill/suggest/outfit_render incl. 0; null for sticker, 'nope', '', 'toString'" | R8 |
| `server/ai/spend.test.ts` › "wouldRefuse(spent, est, cap): spent+est > cap true, = cap false, null est true, cap 0 refuses any est > 0" | AC4 |
| `server/ai/spend.db.test.ts` › "cap lowered below this month's spend → next reserve cap_reached (capMicroUsd = new cap), capReached true, status remaining 0, existing rows unchanged (nothing refunded); restore in finally" | **AC4 immediate** |
| `server/ai/spend.db.test.ts` › "cap 0 → every priced reserve is cap_reached; character_ref too" | OQ-25 $0 |
| `server/ai/renderPlan.test.ts` › "needsDraw: no garments false; latest and no redraw false; latest + redraw true; no latest true" and "renderCost uses the given price, incl. 0" | price-0 trap 1 |
| `server/ai/paidCall.test.ts` › "outfit_render with tryOnEnabled false → 409 tryon_off; appKeys.open, credits.reserve, spend.reserve and call never invoked" | AC3 |
| `server/ai/paidCall.test.ts` › "photo_fill and suggest proceed with tryOnEnabled false" | AC3 |
| `server/ai/paidCall.test.ts` › "credits.reserve receives the configured price (photo_fill 4, outfit_render 0)" | AC2, A3 |
| `server/ai/paidCall.test.ts` › "aiConfig.get rejects → runPaidCall rejects before any reserve; aiConfig null → 503 db_unavailable" | fail closed |
| `server/ai/tagPhoto.test.ts` › "try-on off does not affect tag-photo (200, charged)"; `suggestOutfits.test.ts` › same for suggest | AC3 |
| `server/ai/creditsRoute.test.ts` › shape test: costs from the fake config (e.g. 2/3/0) and `render.enabled` false; "aiConfig.get throws → mapped error, log fields only" | AC5 |
| `server/ai/creditsRoute.db.test.ts` › "costs and render.enabled follow ai_config within AI_CONFIG_TTL_MS: update price 7 + tryon off → unchanged before ttl, new after (fake now)" | **AC5** |
| `server/ai/renderRoute.db.test.ts` › "try-on off: POST 409 tryon_off, fake fetch never called, no credit_ops / ai_spend_ops / tryon_renders row added" | **AC3** |
| `server/ai/renderRoute.db.test.ts` › "try-on off: a ready render answers a normal tap (200 cached, 0 credits, balance unchanged); GET lookup returns renderId and cost 0" | **AC3** OQ-28 |
| `server/ai/renderRoute.db.test.ts` › "render price 0 + try-on on: a first tap draws (provider called once), a 0-credit op is committed" | price-0 trap 1 + 2 |
| `server/db.test.ts` › "withAiConfig runs begin read only and sets tudo.maintenance 'ai-config' with app.user_id blank" | wrapper |
| `server/rls.db.test.ts`, `server/schema.db.test.ts`, `server/migrator.db.test.ts` catalog lists | R2 equivalent |

## Approach
1. **Migration** as above. `server/migrator.js`: `AI_CONFIG_VERSION`, `ai_config: AI_CONFIG_VERSION` in `RLS_TABLES`. README bullet.
2. **`server/db.js`**: `withAiConfig(pool, fn)` → `inTx(pool, ["select set_config('tudo.maintenance', $1, true), set_config('app.user_id', '', true)", "ai-config"], true, fn)`, with a JSDoc in the style of `withSpendMeter` ("Only server/ai/aiConfig.js calls it"). The write wrapper `withAiConfigAdmin` comes in slice b.
3. **`server/ai/aiConfigRules.js`** (pure, imports only `CREDIT_PRICES` from `creditMath.js`; it must not import `spendPrices.js` because `spend.test.ts:122` allows only spend.js to do so):
   - `PRICED_KINDS = Object.freeze(["photo_fill", "suggest", "outfit_render"])`, `PRICE_MAX = 100` (OQ-35), `HARD_CAP_CEILING_MICRO_USD = 20_000_000` (OQ-25, the "server config"; A6), `DEFAULT_CAP_MICRO_USD = 20_000_000`.
   - `DEFAULT_AI_CONFIG = Object.freeze({ prices: Object.freeze({ photo_fill: CREDIT_PRICES.photo_fill, suggest: CREDIT_PRICES.suggest, outfit_render: CREDIT_PRICES.outfit_render }), capMicroUsd: DEFAULT_CAP_MICRO_USD, tryOnEnabled: true })`. Used for tests and documentation only, never as a runtime fallback.
   - `parseAiConfigRow(row)` takes `{ price_photo_fill, price_suggest, price_outfit_render, monthly_cap_micro_usd, tryon_enabled, updated_at }` and returns the frozen `AiConfig` `{ prices, capMicroUsd, tryOnEnabled, updatedAt }`. It throws `Object.assign(new Error("ai config invalid"), { code: "ai_config_invalid" })` on any non-integer, any value out of range or a non-boolean. Slice b's body parser reuses the bounds.
4. **`server/ai/aiConfig.js`**:
   - `SELECT_SQL = "select price_photo_fill, price_suggest, price_outfit_render, monthly_cap_micro_usd, tryon_enabled, updated_at from ai_config"`. Exactly one row is required; 0 or 2 rows throws (fail closed).
   - `readCapMicroUsd(client)`: `select monthly_cap_micro_usd from ai_config` on the caller's open transaction. It validates the value as an integer in `0..HARD_CAP_CEILING_MICRO_USD` and throws otherwise.
   - `createAiConfig(pool, { now = Date.now, ttlMs = AI_CONFIG_TTL_MS } = {})` holds `cached = { value, at } | null`, `inflight: Promise | null` and `gen = 0`.
     - `get()`: if `cached` exists and `now() - cached.at < ttlMs`, return `cached.value`. Otherwise reuse `inflight`, or start `withAiConfig(pool, c => c.query(SELECT_SQL))` and parse the result. The result is stored only if `gen` has not changed since the read started; `inflight` is cleared in `finally`. A rejection propagates and nothing is stored.
     - `invalidate()`: `cached = null; gen++`.
   - DB errors are re-thrown unchanged, so the routes' `mapDbError` answers 503 `db_unavailable` for connection failures. An invalid row gives 500 `internal`. Both happen before any reservation or provider call. There is no fallback to the constants or to a stale cache.
5. **Credits** (`creditMath.js`, `credits.js`): `creditPrice(kind, prices)` returns `prices[kind]` for `PRICED_KINDS`, else null. `ledger.reserve(userId, opKey, kind, price)` validates `Object.hasOwn(CREDIT_PRICES, kind)` and `Number.isInteger(price) && price >= 0 && price <= PRICE_MAX` before touching the pool, then stores `price` exactly as today. `settle`/`commit`/`refund` never read a price (AC2 holds by construction; the DB test proves it).
6. **Spend meter** (`spend.js`): drop the `MONTHLY_CAP_MICRO_USD` import and `import { readCapMicroUsd } from "./aiConfig.js"`.
   - `wouldRefuse(spent, est, cap)` returns `est === null || spent + est > cap`.
   - `reserve`: after `pg_advisory_xact_lock`, `const cap = await readCapMicroUsd(client)`, then the spent query. The `cap_reached` result returns `capMicroUsd: cap`.
   - `status()` and `capReached` read the cap in their own `withSpendMeter` transaction.
   - The cap is never cached, so lowering it applies to the next call. The unpriced check stays before the pool (D53).
7. **Paid-call runner** (`paidCall.js`, after the null checks, which now include `aiConfig`):
   - `const cfg = await ai.aiConfig.get();`
   - `if (kind === "outfit_render" && !cfg.tryOnEnabled) return stop(409, "tryon_off");` This runs before `appKeys.open` and both reserves, and it also catches the switch flipping between the route's check and here.
   - `const price = creditPrice(kind, cfg.prices); if (price === null) throw new Error("unknown kind");`
   - `credits.reserve(userId, opKey, kind, price)`.
   - The config read sits outside the refund `try`, because nothing is reserved yet.
8. **Render** (`renderPlan.js`, `renderRoute.js`, `renderLookup.js`):
   - `export const needsDraw = ({ garments, latest }, { redraw }) => garments.length > 0 && (!latest || redraw);` and `renderCost(r, opts, price) => needsDraw(r, opts) ? price : 0`.
   - The route's free answer becomes `if (!needsDraw(r, { redraw }))`. This keeps existing renders viewable without reading the config, so OQ-28 holds even when the config is unreadable.
   - Then `const cfg = await ai.aiConfig.get(); if (!cfg.tryOnEnabled) return fail(409, "tryon_off");`, placed before `if (!drive || !folders)`. The `done` log carries `code: "tryon_off"`. `ai.aiConfig` null gives 503 `db_unavailable`.
   - Lookup: `cost: needsDraw(r, { redraw: false }) ? (await ai.aiConfig.get()).prices.outfit_render : 0`.
9. **Credits route** (`creditsRoute.js`): add `ai.aiConfig.get()` to the `Promise.all` and take `costs` from `cfg.prices` (the same three keys). Add `render: { provider, capReached, enabled: cfg.tryOnEnabled }`. Costs are still shown when try-on is off (A8). Update the header comment.
10. **Error code**: `tryon_off: 409` in `server/ai/catalog.js` and `src/shared/ai/errors.ts` (the parity test), plus `AI_ERRORS.tryon_off` in `src/features/settings/copy.ts`. The existing copy tests in admin, outfits and settings then cover it automatically.
11. **Wiring** (`app.js`): `aiConfig` dep defaulting to `pool ? createAiConfig(pool, { now }) : null`, put on `aiContext`. Typedef in `routes.js`. Slice b passes the same instance to the admin route.
12. **Tests** as listed; `server/test/aiConfig.ts` fake for the unit route tests. DB tests that change `ai_config` restore the defaults in `finally` (the admin test pool updates it directly, as `creditAdmin.db.test.ts:45` does for `credit_settings`).
13. Run the checks: `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

Rules:
- R1: client data access is unchanged, and the client parser already drops extra fields (`src/data/aiCredits.ts:34`).
- R2: in this repo the migrations live in `db/migrations/`. The new table gets enable + force and named narrow policies in the same file, no applied migration is edited, and the catalog tests are updated.
- R3: nothing new reaches the client environment.
- R5: nothing derived is stored, since the spent figure is still summed from `ai_spend_ops`.
- R6: the new copy goes only in `settings/copy.ts`.
- R7: no admin route in this slice, and no provider or model switch (OQ-24).
- R8: unit tests cover the parser, reader, `creditPrice`, `wouldRefuse` and `needsDraw`.
- D53: unpriced models are still refused before the pool, and the model price table is untouched.
- E12 privacy boundary: nothing user-related is added to any response.

## Specialist input used
- consult-database-optimizer:
  - Rec 1 (single-row table, per-column checks, defaults = constants, drift test): adopted, with these changes:
    - The table is named `ai_config`, because `ai_settings` already exists.
    - There is no `price_sticker` column (A2).
    - The cap column is `int`, not `bigint`.
    - There is no `updated_by`, because the audit row records the actor.
  - Rec 2 (ENABLE + FORCE, maintenance-scoped SELECT and an UPDATE-only admin policy, no `using (true)`): adopted. `'ai-spend'` is added to the readers so the cap can be read inside the meter transaction.
  - Rec 3 (reader with a short TTL, invalidate on PUT, fail closed, row validation): adopted, with a 10 s TTL.
  - Rec 4 (injection rather than constants): adopted for prices (`creditPrice(kind, prices)`, explicit price on `reserve`). The cap is not injected; it is read from the DB in-transaction (Rec 8 / risk 1).
  - Rec 5 (reserve stores the price; settle never re-reads it; DB test 13 → 5): adopted. On price 0, the plan does not short-circuit before the insert. It widens the `credits` check to allow 0 instead (A3).
  - Rec 6 (try-on check before any reservation, distinct code): adopted, placed after the free-answer branch per the architect's Rec 5.
  - Rec 7 (credits route and `renderPlan` use the same reader): adopted.
  - Rec 8 (`for update` compare, audit in the same transaction): this goes to slice b.
  - Risks: the per-process TTL is accepted for a single server. The "missed caller" risk is covered by a static test.
- consult-software-architect:
  - Rec 1 (settings module, shared miss, `invalidate`, no failure caching, no fallback): adopted as `aiConfig.js`.
  - Rec 2 (read the cap inside the reserve transaction): adopted, and extended to `status` and `capReached`.
  - Rec 3 (prices read once per request and passed down): adopted, via `paidCall` and the route boundary.
  - Rec 4 (separate "needs a draw" from "costs credits"): adopted as `needsDraw`.
  - Rec 5 (try-on placement, distinct code, `render.enabled`, photo fill and suggest never read the flag): adopted, with the code `tryon_off` at 409. The lookup does not hide the cost (A8).
  - Rec 6 (pure parser plus DB checks): row parser now, body parser in slice b.
  - Rec 7 (owner-only raise with `for update`): slice b.
  - Rec 8 (F-1202 `recordAudit(client, …)`): slice b, matching the F-1202 plan.
  - Open question 4 (store a settings version on `credit_ops`): rejected, because `credit_ops.credits` already records the amount and the audit log records the change.

## Assumptions
- A1: **Builds on two earlier plans.**
  - F-1200 (`/home/user/TuDoCuaTui-b-F-1200/work/tickets/F-1200/plan.md`): `canAdmin`/`isOwner` in `server/me.js`, with `isAdmin` passed to admin handlers. The owner-only cap raise uses `isOwner(userId, ownerSub)` in slice b's handler, per F-1200 A7.
  - F-1202 (`/home/user/TuDoCuaTui-b-F-1202/work/tickets/F-1202/plan.md`): `recordAudit(client, { actorUserId, action, oldValue, newValue })`, `ADMIN_AUDIT_WRITERS` in `server/db.js`, `ADMIN_AUDIT_ACTIONS` / `AUDITED_ADMIN_ROUTES` in `server/ai/adminAudit.js`, and widening `admin_audit_insert` with `alter policy` in our own migration (slice b).
  - This branch is based on main without F-1200 and F-1202. Implementation starts after both are merged (rebase first), so the migration order `…140000_admin_audit` → `…160000_ai_config` holds.
- A2: **`sticker` price is not editable and not stored.** D59(5) retired it, and no route reserves it (`USER_KINDS` and `KIND_TARGET` exclude it). `CREDIT_PRICES.sticker` stays only for the DB kind list (`credits.test.ts:38`).
- A3: **Price 0 is allowed (0–100) and means "free for the user".** The action still reserves a 0-credit `credit_ops` row, which keeps idempotency and replay, so the `credits` check is widened to `0..1000`. The spend meter still reserves, so the cap is the only limit. A render at price 0 still draws, because `needsDraw` is separate from the cost.
- A4: **The extra confirmation for price 0** (feature list line 527) is a UI step in F-1201.2. The API accepts 0 without a flag.
- A5: **The cap is stored and sent in integer micro-USD**, matching `GET /api/admin/spend` `capMicroUsd`. The screen converts to dollars.
- A6: **The hard ceiling is the code constant** `HARD_CAP_CEILING_MICRO_USD` (OQ-25 "server config"). It is not an env var, so it cannot be widened by a typo. The DB check repeats it, and a drift test ties the two.
- A7: **TTL is 10 s, per process.** The cap is read in-transaction (no TTL) and prices are cached for at most 10 s. A user may see the old price for up to 10 s and pay the new price on the next tap, which OQ-35 accepts. A second replica would lag by up to the TTL; there is a single home server today.
- A8: Try-on off does not hide `costs.outfit_render` in `GET /api/ai/credits`; it adds `render.enabled: false`.
- A9: (slice b) An audit row is written only when a value actually changed. A no-op PUT returns 200 with no row.
- A10: When the config cannot be read, every paid AI route fails closed (503/500 before any reservation), photo fill and suggest included. That is the ticket's "DB read failure fails closed". Free render answers and existing renders do not read the config.
- A11: **Follow-up, not this ticket:** the try-on screen's "off" state (feature list line 525). The client should use `render.enabled` from `GET /api/ai/credits` and map `tryon_off` in `src/features/outfits/tryOn.ts:206` `BLOCKING_RENDER_CODES`. Until then the screen shows the generic `tryon_off` message. This client piece is not in the ticket's scope or ACs; it goes to the follow-up list (suggest folding it into F-1201.2).
- A12: The cap applies to `character_ref` generation too, because it uses the same meter.
- A13: Hotspots:
  - Edited by F-1200 and F-1202 (both PLANNING, batch 2026-12-13-1): `server/db.js`, `server/app.js`, `server/migrator.js`, `server/README.md`, `db/migrations/README.md`, `rls.db.test.ts`, `schema.db.test.ts`, `migrator.db.test.ts`, `db.test.ts`.
  - Also edited by F-1202: `server/ai/adminCreditRoutes.js` (only slice b touches nearby code).
  - `src/features/settings/copy.ts` may be touched by F-1201.2.
  - Expect rebases.

## Blocking questions
None.

## Split proposal
Slice a is estimated at ~330 lines of server product code (migration included) and ~550 lines of tests, including the mechanical `reserve(…, price)` churn. Slice b adds ~230 product lines and ~350 test lines. Together they exceed one implement/review cycle.

- **F-1201.1a (this plan):** the `ai_config` table with RLS, the cached reader, and every consumer (credit reserve, spend meter, render POST and lookup, credits route), plus `tryon_off`, price 0 and fail-closed behaviour. ACs 2, 3, 4 (DB bounds and immediate effect) and 5. Safe on its own: with the seeded defaults nothing changes for users. The only way to change a value is a DB update, which is Ming's step if needed before slice b.
- **F-1201.1b (admin API, ACs 1, 4 for API bounds, and 6):** not planned in detail here. Outline:
  1. Migration `db/migrations/20261213170000_ai_config_audit.sql`: `alter policy admin_audit_insert on admin_audit with check (current_setting('tudo.maintenance', true) in ('app-keys', 'credit-admin', 'character-admin', 'ai-config-admin'));` plus a rollback comment.
  2. `server/db.js`: `withAiConfigAdmin` (value `'ai-config-admin'`, read-write; "only aiConfig.js calls it"), and `'ai-config-admin'` added to `ADMIN_AUDIT_WRITERS`.
  3. `server/ai/adminAudit.js`:
     - `ADMIN_AUDIT_ACTIONS.AI_CONFIG_UPDATED = "ai_config.updated"`;
     - `AUDITED_ADMIN_ROUTES["PUT /api/admin/ai-config"] = "ai_config.updated"`.
  4. `server/ai/aiConfig.js`:
     - `readFresh()` (via `withAiConfig`);
     - `update(next, { actorUserId, canRaiseCap })`, which runs in `withAiConfigAdmin`:
       1. `select … from ai_config for update`;
       2. if `next.capMicroUsd > old.capMicroUsd && !canRaiseCap`, return `{ status: "forbidden_raise" }` with no write;
       3. update the values and `updated_at = now()`;
       4. if anything changed, call `recordAudit(client, { actorUserId, action: AI_CONFIG_UPDATED, oldValue, newValue })` as the last statement;
       5. return `{ status: "ok", config }`.
     - `invalidate()` runs after the commit.
  5. `server/ai/adminValidate.js`: `parseAiConfigBody(body)` (exact keys, bounds from `aiConfigRules.js`).
  6. `server/ai/adminAiConfigRoutes.js`: `handleAdminAiConfig`, with `canAdmin` as the second layer. A `forbidden_raise` result gives 403 `forbidden`, logged with `code: "owner_only"`. Logs carry fixed fields only, with no amounts.
  7. `server/api.js`: match `/api/admin/ai-config` with `allow: "GET, PUT"`, plus dispatch.
  8. `server/app.js`: pass the shared `aiConfig` to `handleApi`.
  9. `server/README.md`: rows for the new route.
  10. Tests:
      - Route: 403 for a member, an admin non-owner raising the cap gets 403 with the row unchanged, an admin may lower the cap and change prices and the switch, 400 cases, 405, 503.
      - DB: concurrent raise vs. lower under `for update`; audit row with old/new values in the same transaction, rolled back with the update when the audit insert fails; a no-op PUT writes no row; the cache is invalidated so `GET /api/ai/credits` shows the change at once in-process.
      - `adminAudit.test.ts`: static route coverage updated.
- **F-1201.2 (settings screen)** depends on F-1201.1b and uses the `GET`/`PUT /api/admin/ai-config` contract in `## API contract`: `AiConfigView` and the `invalid_input` fields/reasons. It shows the price-0 extra confirmation (A4), converts micro-USD to dollars (A5), and hides or disables the cap-raise control when `canRaiseCap` is false while still allowing a lower value.
