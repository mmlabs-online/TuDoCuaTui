## Attempt 1
Verdict: PASS

Date: 2026-12-13. Scope: plan slice a only (config store, cached reader, wiring of prices / cap / try-on switch). ACs 1 and 6 and the API bounds part of AC4 moved to F-1201.4 (approved split, ticket Notes); the try-on screen "off" state is F-1201.5.

### Checks (run by reviewer)
- `pnpm typecheck` — exit 0
- `pnpm format:check` — exit 0
- `pnpm build` — exit 0
- `pnpm test` (TEST_DATABASE_URL set, real Postgres) — full run: `Test Files 2 failed | 209 passed (211)`, `Tests 2 failed | 3108 passed (3110)`. The two failures are known load flakes:
  - `server/ai/renderRoute.db.test.ts` "redraw replay: same Idempotency-Key twice …" → `ai_busy` (BUG-018, pre-existing).
  - `src/features/outfits/TryOnPanel.test.tsx` "generating longer than TRYON_SLOW_MS shows the slow note" (render called 0 times). This is the flake already recorded in F-712.1 review; no file under `src/features/outfits/` changed in this diff.
  - Re-run of both files twice: `Test Files 2 passed (2)`, `Tests 62 passed (62)` each time. Total count 3110 matches impl-log.

### Acceptance criteria
- [n/a] AC1 Non-admins 403 / owner-only cap raise — moved to F-1201.4. Groundwork: `server/ai/aiConfig.db.test.ts:83` (RLS: withUser / photo-sweep see 0 rows and cannot write; only 'ai-config-admin' updates; delete 0 rows everywhere) passes.
- [x] AC2 Price change applies to later reservations; open reservation settles at its reserved amount — `server/ai/aiConfig.db.test.ts:126` (A reserved at 13, price set to 5 + invalidate, B reserves 5; commit A stays 13; refund B restores 5; balance 60+100-13). By construction `credits.js` commit/refund never read a price; `reserve` stores the passed price (`server/ai/credits.js:177-184`).
- [x] AC3 Try-on off: distinct error, no provider call, no reservation; existing renders viewable at 0 credits; photo fill and suggestions unaffected — `renderRoute.db.test.ts` "try-on off: POST 409 tryon_off, fetch never called, no credit_ops / ai_spend_ops / tryon_renders row" (normal tap and redraw) and "try-on off: a ready render answers a normal tap … GET lookup returns renderId and cost 0"; `paidCall.test.ts` "outfit_render with tryOnEnabled false -> 409 tryon_off; appKeys.open, credits.reserve, spend.reserve and call never invoked" and "photo_fill and suggest proceed with tryOnEnabled false"; `tagPhoto.test.ts` / `suggestOutfits.test.ts` "try-on off does not affect …". Check placement: `server/ai/renderRoute.js:121-128` (free answer first, then config, before drive/slot/limiter/claim); `server/ai/paidCall.js:114-118` (also before appKeys.open and both reserves).
- [x] AC4 (slice-a part) Cap $0..$20 hard ceiling, prices whole 0–100; lowering the cap below this month's spend turns AI off at once — DB checks `aiConfig.db.test.ts:62`; parser `aiConfigRules.test.ts:69`; drift `aiConfigRules.test.ts:43`; immediate effect `spend.db.test.ts:182` (cap lowered → next reserve `cap_reached`, `capReached` true, remaining 0, rows unchanged) and `spend.db.test.ts:201` (cap 0, character_ref too). Cap read inside the reserve transaction after the advisory lock: `server/ai/spend.js:107-108`; also in `status()` and `capReached` (`spend.js:170`, `spend.js:199`). Never cached.
- [x] AC5 `GET /api/ai/credits` reflects new prices and try-on state within the TTL — `creditsRoute.db.test.ts:132` (unchanged before TTL, new after, fake now); reader TTL / shared miss / invalidate in `aiConfig.test.ts:33-107`.
- [n/a] AC6 Audit entry — moved to F-1201.4.

Money-path focus, checked in code:
- Fail closed: `aiConfig.js` re-throws read errors, rejects on 0 / 2 rows or an invalid row, never caches a failure, never serves an expired cache, no constant fallback (`aiConfig.test.ts:55`, `:73`). `DEFAULT_AI_CONFIG` is used only by tests (`server/test/aiConfig.ts`) and nowhere at runtime (grep). Route catches map the error via `mapDbError` before any reservation (`paidCall.js:115` sits before `appKeys.open`; render route catch + `finally` abandons any claim). `ai.aiConfig` null → 503 in paidCall, render, lookup and credits route.
- Price 0: `credit_ops_credits_check` widened to 0..1000 (migration, `aiConfig.db.test.ts:118`); a 0-credit op reserves, replays and commits, also with an empty balance and welcome pending (`aiConfig.db.test.ts:157`); a render priced 0 still draws because `needsDraw` is separate from the price (`renderRoute.db.test.ts` "render price 0 + try-on on"); the spend meter still reserves, so the cap remains the limit.
- No stale constant: `MONTHLY_CAP_MICRO_USD` removed; `CREDIT_PRICES` remains only as the kind list in `credits.js:180` and as defaults in `aiConfigRules.js`; static test `aiConfig.test.ts:135`, `:144`.
- `reserve` validates kind and price (integer 0..PRICE_MAX) before touching the pool (`credits.test.ts`).

### Issues
None blocking.

### Scope
Every changed file is in the plan's list or justified: `server/test/fake-ai.ts` (optional price arg; justified in impl-log). `work/backlog.md`, `work/batches/2026-12-13-1.md`, `work/tickets/F-1202/ticket.md` are batch bookkeeping (project practice). High paths changed (`db/migrations/**` equivalent, server AI money path) are all named in the plan, and the plan was approved (batch 2026-12-13-1).

### Rules (CLAUDE.md)
No violations found. R2 (repo uses `db/migrations/`): new file, RLS enable + force and named narrow policies in the same migration, no applied migration edited, catalog tests updated. R3: nothing new reaches the client. R5: spent still summed from `ai_spend_ops`. R6: copy only in `src/features/settings/copy.ts`. R7: no admin route, no provider switch. R8: parser, reader, `creditPrice`, `wouldRefuse`, `needsDraw`, `reserve` validation unit-tested.

### Blockers from review agents
None.

### Nits (do not block)
- `server/ai/renderRoute.js:126` and `server/ai/paidCall.js:115` both call `aiConfig.get()` for a render; within the TTL it is the same cached value, and the second read correctly catches a switch flipped in between. Fine as is.
- `renderCost` in `server/ai/renderPlan.js:81` is now test-only (impl-log notes it).

### Follow-ups (out of scope)
- With the render price at 0, `GET /api/ai/render` returns `cost: 0` for a tap that needs a new draw, the same value as a cached answer. The client copy then shows "0 credits" on a draw. F-1201.2 / F-1201.5 should decide whether the client needs a "needs draw" signal (for example `renderId === null` already distinguishes the first draw; a redraw of a stale render does not).
- Try-on screen "off" state from `render.enabled` / `tryon_off` (F-1201.5).
- F-1201.4: `withAiConfigAdmin`, `'ai-config-admin'` in `ADMIN_AUDIT_WRITERS`, the `admin_audit_insert` policy migration, routes, audit entry.
- De-flake `TryOnPanel.test.tsx` "slow note" timing test (already listed in F-712.1 follow-ups).

### Ming verification after merge
- Apply the migration on the home server (normal `migrate` one-shot) and confirm `/readyz` is green.
- Signed in, try-on and AI photo fill still show 1 / 1 / 13 credits; the admin spend view still shows the $20 cap.
