# Consult — database-optimizer — F-706.8 (2026-12-07, batch 2026-12-07-2)

**Findings**
- BYOK storage is `ai_settings` (one row per user, PK `user_id`, FORCE RLS `owner_only`). Columns: `provider`, `model`, `key_ciphertext` (check `^v[0-9]+:...`), `key_hint`, `key_updated_at`. The constraint `ai_settings_key_pair_chk` requires `(key_ciphertext is null) = (key_hint is null)`. Migrations: `20261112160000_ai_settings`, `20261114180000_ai_settings_per_user`, `20261114200000_row_level_security`.
- Precedent: `20261114180000_ai_settings_per_user.sql` already ran `update ai_settings set key_ciphertext=null, key_hint=null, key_updated_at=null where key_ciphertext is not null`. It did this under `lock table ... access exclusive`, with a manual-rollback comment block.
- The table must stay. `credit_ledger` (20261122120000) and `credit_ops_replay` (20261124120000) select `user_id from ai_settings` as the user set for welcome grants. Their `no force RLS` / `force RLS` toggles on `ai_settings` also mean it has to exist when a fresh DB replays the migrations. `server/migrator.js:123` also lists `ai_settings` in its RLS map. The `provider` and `model` columns remain the user's non-secret preference.
- The shared key is separate: `ai_app_keys` (20261122160000, FORCE RLS, select/insert/update/delete policies, ciphertext prefix `app-v1:`). The ledger and meter tables are `credit_grants`, `credit_ops` and the F-706.2 spend meter (20261122140000). A migration that only touches `ai_settings` key columns leaves all of them unchanged.
- Server code still touching BYOK ciphertext:
  - `server/ai/store.js`: `save` writes `key_ciphertext`/`key_hint` when `sealed` is present. `getSecret` (line ~82) selects the ciphertext. `clearKey` (line ~100) nulls the three key columns.
  - `server/ai/routes.js`: PUT and `DELETE /api/ai-settings/key` (the `clearKey` call is at line ~93). `server/api.js` lines 27-31 and 157 route them.
  - `server/ai/crypto.js` has `sealKey`, `openKey` and `openStoredKey`.
  - `server/ai/cutover.test.ts` asserts that no code path decrypts a BYOK key. A grep for callers found `getSecret` only in `store.js`, so it looks dead. The planner should confirm this.
- Pure SQL is enough for a DB test that checks no ciphertext remains. The check should also confirm that `ai_app_keys`, `credit_grants`, `credit_ops` and the spend meter rows are byte-identical before and after.

**Recommendations**
1. Migration shape: new file `db/migrations/<ts>_ai_settings_purge_byok.sql` containing `update ai_settings set key_ciphertext=null, key_hint=null, key_updated_at=null where key_ciphertext is not null or key_hint is not null;`. Do not drop the table (see Findings). Do not drop the columns in this ticket. The pair check and `hasKey` (derived from `key_hint !== null`) still compile against them, and the running server selects `COLUMNS`, so a DROP would 42703 an older image. Treat DROP COLUMN as a later contract step (new ticket, after F-706.7 and this ticket have shipped and no image reads the columns).
2. Expand/contract safety: nulling is compatible with the current server and with the previous image, because `hasKey` just becomes false and `getSecret` returns null. Order: F-706.4 and F-706.7 deployed first (already dependencies), then this migration. Retiring the server code is optional. If the plan removes `getSecret`/`sealKey`/`openKey`, do it in the same PR only if the cutover and crypto tests are updated. Keep the `DELETE /key` route and `clearKey` while F-706.7 may still show the "Xoá key cũ" row while hasKey. Once the purge has run, hasKey is always false and the route is dead. So retire it in a follow-up after a client release no longer calls it, not in the same release. If PUT still accepts a key, a user could re-store ciphertext after the purge. Plan must either confirm PUT rejects `key`, or have `save` ignore or reject sealed keys, so the "no ciphertext remains" AC holds afterwards.
3. RLS: no change needed. The migration runs as the migrator role, so it should be checked against the FORCE RLS on `ai_settings`. Follow the 20261124120000 pattern: `alter table ai_settings no force row level security;` → update → `force row level security;`, or lock the table as 20261114180000 did. Otherwise, with no `tudo.owner_sub` set, the update may match 0 rows and silently delete nothing. Add a guard at the end: `do $$ begin if exists (select 1 from ai_settings where key_ciphertext is not null or key_hint is not null or key_updated_at is not null) then raise exception 'byok purge incomplete'; end if; end $$;`. The error text must not echo row data.
4. Irreversibility and backup (D45): put the manual-rollback comment as "none; ciphertext is not recoverable except from the release-pipeline pre-deploy backup". Never run `server/migrate.js` from a dev machine. Ming's written confirmation of the shared key goes in `## Notes / answers from Ming` before IMPLEMENT, as the AC says. The plan should name the backup artifact the pipeline takes and how long it is kept. Ciphertext is only openable with the KEK, so the backup also holds secrets. After this migration, retention of the backup is a residual BYOK-ciphertext exposure; set an expiry.
5. Tests (DB): seed two users with `v2:` ciphertext and a hint, plus an `ai_app_keys` row, credit grants/ops and spend rows. Run the migration SQL. Assert that all `key_*` columns are null, `provider`/`model` are preserved, the row count is unchanged, and the other tables are identical. Also run it a second time to show it is idempotent. Add a test that PUT with a key cannot store ciphertext afterwards.

**Risks**
- Silent no-op from FORCE RLS (see above); the guard catches it.
- Rolling back to an older image after the purge is safe for data, but a user's saved BYOK key is gone for good.
- The pair check `(key_ciphertext is null) = (key_hint is null)`: a partial update (one column only) would violate it, so null all three together.
- Dropping `ai_settings` later would break fresh-DB migration replay and `migrator.js` RLS verification.
- Any hidden caller of `getSecret` or `openStoredKey` (re-verify by grep before deleting code).

**Open questions**
- Is the planned PUT body still allowed to carry `key` after F-706.7? If so, should the server reject it with a 4xx?
- Is the "Xoá key cũ" row definitely shipping in F-706.7, and what is the release gap before the route is retired?
- Is DROP COLUMN in scope now, or deferred to a separate ticket? (I recommend deferring.)
- What is the retention policy for pre-migration backups?
