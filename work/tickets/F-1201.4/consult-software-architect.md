# Consult — software-architect — F-1201.4 (2026-12-13, batch 2026-12-13-2)

**Findings (merged code vs. the slice-b outline in work/tickets/F-1201.1/plan.md, lines 295-318)**

1. `server/ai/aiConfig.js` has `get()` and `invalidate()`, and app.js:96 puts one shared instance on `aiContext.aiConfig`. The outline's `readFresh()` and `update()` do not exist yet. Drift: `invalidate()` also sets `inflight = null`, which the plan did not say. That is better than the plan, because a GET after a PUT starts a new read instead of joining a stale one. Keep it. The static test at `aiConfig.test.ts:135-140` allows `ai_config` SQL and `withAiConfig*` only in aiConfig.js and db.js, so the UPDATE and `for update` SQL must live in aiConfig.js, as the outline says.
2. `aiConfigRules.js` already exports `isValidPrice` and `isValidCap` (bounds 0..`PRICE_MAX` and 0..`HARD_CAP_CEILING_MICRO_USD`). The body parser can reuse them directly, so no new bounds are needed.
3. `server/db.js:45` has `ADMIN_AUDIT_WRITERS = ["app-keys","credit-admin","character-admin"]`. `withAiConfigAdmin` does not exist. `inTx` refuses nested transactions, so `recordAudit` must run on the same client, which matches the outline.
4. `adminAudit.js` has no `AI_CONFIG_UPDATED` action and no `PUT /api/admin/ai-config` route entry. The tests enforce this in both directions:
   - `adminAudit.test.ts:79-93` scans api.js for `route: "...", allow: "..."` and requires the audited set to equal the non-GET admin routes. So the api.js match and the `AUDITED_ADMIN_ROUTES` entry must land in the same commit, and the match must stay on one line in that literal form.
   - `adminAudit.db.test.ts:129-145` compares `ADMIN_AUDIT_WRITERS` to the `admin_audit_insert` policy.
   - The `pg_policies` snapshot in `rls.db.test.ts:418-419` hard-codes the three writers and must be updated too.
5. The ai_config migration (`20261213160000`) already has `ai_config_admin_update` for `'ai-config-admin'`, and the read policy includes `'ai-config-admin'`. Only the `admin_audit_insert` `alter policy` migration (`…170000`) is missing, as planned. `db/migrations/README.md:33` lists the writers and needs an update.
6. `server/me.js` has `isOwner`, `canAdmin` and `OWNER_ONLY_ROUTES`. The PUT must **not** go into `OWNER_ONLY_ROUTES`, because admins are allowed to lower the cap. The owner-only raise is a value check in the handler.
7. `api.js` has no ai-config match. The blanket `canAdmin` gate (lines 164-173), the 405 handling and `forbidden_origin` come for free. Outline step 8 ("pass the shared `aiConfig` to `handleApi`") is unnecessary: `ai` is already in the context, so use `ai?.aiConfig ?? null`, the same way ai-keys uses `ai?.appKeys`. That means no change to app.js.

**Recommendations**
- AC3 / A9: on a no-op PUT, skip the UPDATE entirely: compare after `for update`, return the old row, write no audit row. Otherwise `updated_at` moves without an audit entry. Note that `creditAdmin.updateSettings` audits every PUT, so this ticket's behaviour will differ on purpose. Say so in a comment.
- AC1: compare `next.capMicroUsd > old.capMicroUsd` against the locked row inside `withAiConfigAdmin`. Return `forbidden_raise` before any write, then log `owner_only` in the route.
- AC2: in `parseAiConfigBody`, return `body/shape` when the top level or `prices` is not an exact object (reuse `exactObject`). After that, return per-field `priceInvalid` / `capInvalid` / `flagInvalid`.
- AC3: call `invalidate()` only after the transaction resolves, never inside fn.
- Keep audit keys `photoFill`, `suggest`, `outfitRender`, `capMicroUsd`, `tryOnEnabled`. None of them trips the `SECRET_KEY_RE` check in `recordAudit`.
- Follow the `nowIso()` pattern from creditAdmin for `updated_at` if tests use a fake clock. Otherwise use `now()`, as the plan says.

**Risks**
- High-risk path (`db/migrations`, `server/**`). If the `alter policy` migration, `ADMIN_AUDIT_WRITERS` and the rls snapshot drift apart, the DB tests fail. That is good, but all three must change together.
- No deadlock risk: `spend.reserve` reads the cap with a plain select after an advisory lock, and only the admin path takes the row lock.
- A cap change applies at once, because the meter reads it in its transaction. Prices and the try-on switch can lag up to 10 s in other processes; there is a single server today.

**Open questions**
- Should a no-op PUT still bump `updated_at`? I recommend no.
- Should GET read through `withAiConfig` (as in the outline) or `withAiConfigAdmin` read-only? `withAiConfig` keeps the write wrapper's surface smallest.

Files: /home/user/TuDoCuaTui-b-F-1201.4/server/ai/aiConfig.js, /home/user/TuDoCuaTui-b-F-1201.4/server/ai/aiConfigRules.js, /home/user/TuDoCuaTui-b-F-1201.4/server/db.js, /home/user/TuDoCuaTui-b-F-1201.4/server/ai/adminAudit.js, /home/user/TuDoCuaTui-b-F-1201.4/server/ai/adminAudit.test.ts, /home/user/TuDoCuaTui-b-F-1201.4/server/ai/adminAudit.db.test.ts, /home/user/TuDoCuaTui-b-F-1201.4/server/rls.db.test.ts, /home/user/TuDoCuaTui-b-F-1201.4/server/me.js, /home/user/TuDoCuaTui-b-F-1201.4/server/api.js, /home/user/TuDoCuaTui-b-F-1201.4/server/ai/adminValidate.js, /home/user/TuDoCuaTui-b-F-1201.4/db/migrations/20261213160000_ai_config.sql
