# Security review — F-1201.1

## Attempt 1

Security review, F-1201.1 attempt 1: PASS from security. No blockers and no should-fix findings. I read the code only. I did not run the checks or tests; the green results come from the implementer's log.

**🔴 Blockers:** none.

**🟡 Should-fix:** none.

**🟢 Verified / notes**

1. **Migration** (`/home/user/TuDoCuaTui-b-F-1201.1/db/migrations/20261213160000_ai_config.sql`):
   - Lines 23-24: RLS is enabled and forced.
   - Line 13: the table holds exactly one row (`id boolean primary key ... check (id)`).
   - Lines 25-29: reads are allowed only for `ai-config`, `ai-config-admin` and `ai-spend`. Updates are allowed only for `ai-config-admin`, on both USING and WITH CHECK. There is no insert or delete policy, so with RLS forced, inserts and deletes are refused.
   - Lines 14-18: the CHECK bounds match `PRICE_MAX=100` and `HARD_CAP_CEILING_MICRO_USD` in `server/ai/aiConfigRules.js:9-11`. A misconfigured cap cannot go above $20.
   - Line 31: widening `credit_ops_credits_check` to 0..1000 is safe. The existing `credit_ops_parts_sum` and the part checks (>= 0) in `20261122120000_credit_ledger.sql:46-53` still hold for 0.
   - The table is reached through the `tudo.maintenance` setting, the same pattern the other tables use. No new exposure.
2. **Fail-closed reader** (`/home/user/TuDoCuaTui-b-F-1201.1/server/ai/aiConfig.js`):
   - Lines 41-46: a failed DB read, a missing row (row count not 1) or an invalid row (`parseAiConfigRow` throws, `aiConfigRules.js:49-60`) rejects. Nothing is cached in that case and the code never falls back to `DEFAULT_AI_CONFIG`.
   - Lines 54-57: a failed shared read clears itself in `finally`, so the next call reads the DB again.
   - Lines 46 and 66: the `gen` counter stops an older read from caching a stale value after `invalidate()`.
3. **Money path**:
   - `/home/user/TuDoCuaTui-b-F-1201.1/server/ai/spend.js:107-108`: the cap is read after the advisory lock in the same reserve transaction, and it is never cached.
   - `spend.js:18-25` (`readCapMicroUsd`): an invalid cap throws.
   - Cap 0 refuses every call (`wouldRefuse`, line 74).
   - `/home/user/TuDoCuaTui-b-F-1201.1/server/ai/credits.js:183`: the price is checked before the pool is touched. Line 216 stores it.
   - Commit and refund (`credits.js:144-159`) never recompute the amount, so a price change does not affect reservations already made.
   - **Price 0:** it still inserts a `credit_ops` row, so idempotency and replay still work. `paidCall.js:156` still runs `spend.reserve` with the provider estimate, so the dollar cap still applies.
4. **Try-on off**:
   - `/home/user/TuDoCuaTui-b-F-1201.1/server/ai/paidCall.js:115-116`: the config is read and `tryon_off` is returned before `appKeys.open`, `credits.reserve` and `spend.reserve`.
   - `/home/user/TuDoCuaTui-b-F-1201.1/server/ai/renderRoute.js:126-128`: the same check runs before the slot, limiter and claim. Only free answers (`needsDraw` false, line 121) come before it.
5. **Note:** in `paidCall.js:116`, the try-on check runs before the replay branch. If try-on is turned off, a client retrying a committed render with the same Idempotency-Key gets 409 instead of its stored result. This is fail-closed and `renderRoute` already serves ready renders earlier, so it is acceptable. It is worth one line in the docs.
6. **Note:** at price 0, credits no longer limit how often one user can call. The only limits left are the shared monthly dollar cap and the render slots/limiter. One user could use up the whole month's budget for everyone. This is a product choice for Ming (OQ-25/36), not a code defect.

**Follow-ups (out of scope)**
- F-1201.4: the admin PUT must call `invalidate()` and should validate input against the same rules as `aiConfigRules.js`. It also needs `'ai-config-admin'` added to the audit writers (the implementer has already logged this follow-up).
- Think about a per-user rate limit for price-0 kinds before any price is set to 0 in production.
