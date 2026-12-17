# Database migrations

Plain SQL applied by `node server/migrate.js` (the `migrate` one-shot service, D24).

- File name: `YYYYMMDDHHMMSS_snake_case.sql`. Any other `.sql` name is a configuration error.
- Versions (the 14-digit prefix) must be unique; the migrator refuses to run (exit 2) if two files share one.
- Forward-only. Never edit an applied migration (its checksum is recorded); add a new file.
- Each file runs in its own transaction. Do not write `begin`/`commit`, `create index concurrently`,
  `create extension`, `grant` or `create role`.
- Expand then contract: every prefix of the sequence must work with the previous app image, so a
  rollback to an older image stays safe. Add columns/tables first, remove them in a later release.
- Exception: `20261114120000_user_ownership_contract` (T-019.2) is not image-rollback-safe (an older image cannot
  write after it). Rollback = fix forward or restore the pre-release backup (M-18). It requires `TUDO_OWNER_SUB`
  whenever rows exist and checks that there is one owner equal to it. `20261114180000_ai_settings_per_user`
  (T-019.3) is not image-rollback-safe either (old AI code uses `where id`) and clears the stored AI key.
  `20261114200000_row_level_security` (T-019.4) needs the `withUser` image: an older image on that schema reads no rows.
- Ownership (D32): `user_id` is added nullable and backfilled in an expand migration (T-019.1), made NOT NULL with
  uniques and composite FKs in the contract migrations (T-019.2/.3), and RLS `ENABLE` + `FORCE` arrives in its own
  migration (T-019.4).
- RLS rules (T-019.4): a migration that reads or writes rows of the five tables wraps the work in
  `alter table <t> no force row level security;` ... `alter table <t> force row level security;` in the same file.
  Without that the owner sees 0 rows and the update silently changes nothing. The runner fails a file that leaves a
  table unforced. A new table gets `enable` + `force row level security` and an `owner_only` policy in the same
  migration (a catalog test enforces it). An app-wide table without user data (`credit_settings`, F-706.1;
  `ai_spend_ops`, F-706.2; `ai_app_keys`, F-706.3) gets `enable` + `force` and narrow named policies instead of `owner_only`.
  Since F-706.5 `credit_grants` and `credit_ops` use per-command user policies (`credit_*_user_*`) instead of `owner_only`,
  plus admin policies on `tudo.maintenance = 'credit-admin'` (`withCreditAdmin`).
  Neither the credit tables, `ai_spend_ops`, `ai_app_keys` nor `suggest_cache` (F-707.3, a per-user `owner_only` cache) nor `tryon_renders` (F-711.1, per-user `owner_only`, Drive file ids of try-on renders) are part of backup and restore. `create or replace view items_with_stats` must say
  `with (security_invoker = true)`; the runner checks that too.
- `20261124120000_credit_ops_replay` (F-706.4) reruns the welcome backfill for accounts that exist at deploy time and approves their pending welcome row; `credit_grants` is forced, so the file lifts `force` on it too (with the five tables) for the write.
- `20261207120000_ai_settings_purge_byok` (F-706.8) nulls `key_ciphertext`/`key_hint`/`key_updated_at` of every `ai_settings` row. It is irreversible (restore only from the pre-deploy dump), lifts FORCE on `ai_settings` for the write, and its guard runs before FORCE is restored. DROP COLUMN is a later contract step.
- `20261212130000_outfit_render_kind` (F-711.2) adds `outfit_render` to the `credit_ops` and `ai_spend_ops` kind checks (expand-only; no new table, RLS unchanged).
- `20261213120000_render_sweep_read` (F-711.5.2) adds the SELECT-only policy `render_sweep_read` on `tryon_renders` for `tudo.maintenance = 'render-sweep'` (`withMaintenance`, the render orphan sweep). No write policy; expand-only.
- `20261213140000_admin_audit` (F-1202) adds the append-only `admin_audit` table (actor, action, target, old/new values; no secrets or user content). Insert policy for `tudo.maintenance` in `app-keys`, `credit-admin`, `character-admin` (list: `ADMIN_AUDIT_WRITERS` in `server/db.js`), select policy for `admin-audit` (`withAdminAudit`); no update/delete policy and the `admin_audit_guard` triggers block update, delete and truncate (23514). Expand-only; not part of backup and restore.
- `20261213160000_ai_config` (F-1201.1) adds the one-row `ai_config` table (credit price per action, monthly spend cap, try-on switch; defaults equal the former constants). Select policy for `tudo.maintenance` in `ai-config` (`withAiConfig`), `ai-config-admin` and `ai-spend` (the meter reads the cap); update-only policy for `ai-config-admin` (the F-1201.4 writer); no insert or delete policy. Widens `credit_ops_credits_check` to 0..1000 (a price-0 action still records its op). Expand-only; not part of backup and restore.
- `20261213170000_ai_config_suggest_price` (F-712.2, D62(5)) sets `ai_config.price_suggest = 3` where it is still 1 (the F-1201.1 default), under the transaction-local `tudo.maintenance = 'ai-config-admin'` so the forced RLS lets the update through. Data only, no schema change; a value already changed in admin stays.
- `20261213180000_ai_config_audit` (F-1201.4) adds `ai-config-admin` to the `admin_audit_insert` writers (`withAiConfigAdmin`, the AI config update; `alter policy`, expand-only; manual rollback in the file header).
- `20261214120000_accounts` (F-1203.1, D61 amends D50(1)) adds the `accounts` registry (`user_id`, nullable `email`, `first_seen_on`, nullable `last_active_on`; UTC+7 dates). Backfills one row per user id found in items, item_photos, locations, credit_grants or tryon_renders (+ `TUDO_OWNER_SUB`) with email and last-active null (lifts FORCE on those five tables for the read). Exception to `owner_only`: `accounts_touch_*` policies for `tudo.maintenance = 'account-touch'` (`withAccountTouch`, caller's own row only) and SELECT-only `account_admin_read` for `account-admin` (`withAccountAdmin`) on `accounts`, `items`, `item_photos`, `tryon_renders`, `credit_grants` and `credit_ops`; a normal user transaction sees 0 rows. No delete policy. Adds indexes on `accounts` (last active), `item_photos (user_id)`, `credit_grants (user_id)`. Expand-only; holds an email (personal data); not part of backup and restore; manual rollback in the file header.
- `20261214130000_account_deletions` (F-1204.1, D61 OQ-31/32) adds `account_deletions` (the deletion job: state `scheduled|purging|done|cancelled`, 168-hour grace checked by a constraint, lease, counts only; one active job per user by a partial unique index) with read/insert/update policies for `tudo.maintenance = 'account-deletion'` and no delete policy. Adds `accounts.admin_role`, `accounts_deletion_read`/`accounts_deletion_delete`, purge DELETE policies `credit_grants_account_purge`/`credit_ops_account_purge` (pinned to `app.user_id`), and adds `account-deletion` to the `admin_audit_insert` writers. Needs `20261214120000_accounts`. Expand-only; not part of backup and restore; manual rollback in the file header.
- `TUDO_OWNER_SUB` (a UUID, the owner's Identity `sub`) is passed by `server/migrate.js` as the transaction-local
  setting `tudo.owner_sub`. If rows exist and it is unset the migration fails and rolls back; on an empty database
  it is a no-op. A malformed value exits 2. The value is never printed.
- In `do $$ ... $$` blocks close with `end $$;`, never a bare `end;` (the runner rejects transaction-control
  statements); `end if;` is fine.
- Never store derived values (R5): `wear_count` and `last_worn` live in the view only.
- `20261214140000_tryon_renders_five_photos` (T-040, D64) widens the `tryon_renders.photo_ids` check from 1..4 to 1..5 ids (a render can use main pieces, outer, shoes and an accessory). Expand-only; no rows touched; manual rollback in the file header.
