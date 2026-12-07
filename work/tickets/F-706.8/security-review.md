# Security review — F-706.8 (security-ai-generated-code-auditor)

## Attempt 1 — 2026-12-07
Verdict: no blockers, nothing should-fix; 4 low-severity notes (none needs a change in this diff). Reviewed the branch files (no git) and grepped the repo (excluding `work/`) for leftover BYOK paths.

### Findings
🟢 **1. The purge migration is correct and fails safely** (`db/migrations/20261207120000_ai_settings_purge_byok.sql`).
- `no force row level security` at :11 lifts FORCE; the update at :14-15 nulls all three columns together (satisfies `ai_settings_key_pair_chk`).
- The guard at :19-28 runs before FORCE is restored at :30: it checks `relforcerowsecurity` is false, then that no key value is left. Error messages are fixed text, no row data.
- The migrator wraps each file in a transaction (`server/migrator.js:231` begin, :243 `assertRlsForced`, :248 commit, :250 rollback): a failing guard rolls back the update and the FORCE change, and the version is not recorded. The ALTER takes ACCESS EXCLUSIVE, so no write slips in between.
- Same lift-and-restore pattern as `20261122120000_credit_ledger.sql:64/80` and `20261124120000_credit_ops_replay.sql:25/52`. FORCE ends restored; no policy changes.
- The only trigger on `ai_settings` is `ai_settings_updated_at` (bumps `updated_at`); no audit/history table copies the ciphertext.

🟢 **2. No server path writes or reads BYOK key material.**
- `sealKey|openKey|openStoredKey|getSecret`: no hits outside tests (leftover fake `getSecret` stubs in `server/ai/tagPhoto.test.ts:80`, `server/ai/suggestOutfits.test.ts:99`; plan follow-up).
- `key_ciphertext` in server code: only the null-out in `clearKey`, `server/ai/store.js:65`.
- `store.save` (`store.js:48-59`) inserts/updates only `provider` and `model`.
- `cutover.test.ts:30-41` locks this in.

🟢 **3. PUT `/api/ai-settings` rejects `apiKey`.** `server/ai/validate.js:45` allows only `provider` and `model` → 400 `bad_request` before the store (`routes.js:63-64`); rejected requests log only fixed fields (`routes.js:47`). Tests: `routes.test.ts:185-193` (sentinel key, empty string, number; store saved nothing), `validate.test.ts`, sentinel cases at `routes.test.ts:315-320`.

🟢 **4. Shared app-key crypto is intact.** `server/ai/crypto.js` keeps `importKek`, `sealAppKey`, `openAppKey`, the `app-v1` format and the `tudocuatui-app-key|v1|` binding, and the key/IV length checks; `appKeys.js:9` imports them; `validateApiKeyFormat`/`keyHintOf` still used for admin keys (`appKeys.js:13,70,74`). `byokPurge.db.test.ts:113-118` checks `ai_app_keys` and credit/spend tables are byte-identical before and after.

**Authorization unchanged.** `get`, `save`, `clearKey` go through `withUser(pool, userId, …)` with `where user_id = $1` / upsert on `user_id`; `need()` validates the user id; `isolation.db.test.ts:410-442` still covers per-user GET/PUT/DELETE and the copied-ciphertext case (seeded via `seedKey`, :336-340).

**Approval gate:** Ming's written D52 confirmation is in `work/tickets/F-706.8/ticket.md:49` (2026-12-07).

### Low-severity notes (no change needed here)
- 💭 Short window during deploy: between `migrate` and the container swap the old image could still store a new key from a hand-crafted PUT. Accepted by the plan; closed by the DROP COLUMN follow-up and detected by Ming's post-deploy count query.
- 💭 Old backups still hold ciphertext the live KEK can open (KEK still used for shared app keys). Q4 (30-day retention) limits this; rotating the KEK (re-sealing app keys) would make old dumps unreadable — suggested follow-up for Ming.
- 💭 The idempotence test (`byokPurge.db.test.ts:120-124`) re-runs via the admin (superuser) connection, so it does not exercise FORCE; the first test (:88-111) covers that path as the restricted owner. Informational.
- 💭 `parseTestBody` (`validate.js:50-60`) is now used only by `adminRoutes.js:111`; its comment still describes the retired `POST /api/ai-settings/test`. Stale comment → follow-up (R7).

### Follow-ups (out of scope)
1. Drop the BYOK columns and the pair check, or add `check (key_ciphertext is null)`.
2. Consider rotating the KEK once old dumps have expired.
3. Remove the fake `getSecret` stubs in `tagPhoto.test.ts` and `suggestOutfits.test.ts`.
4. Fix the stale `parseTestBody` comment.
