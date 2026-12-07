-- F-706.8 (D52): delete the legacy BYOK ciphertext. IRREVERSIBLE.
-- Nulls key_ciphertext, key_hint and key_updated_at of every ai_settings row (provider and model stay). BYOK has not
-- been read since F-706.4. Expand-safe: the previous image reads key_hint null, so hasKey is false and nothing breaks.
-- The columns stay; DROP COLUMN is a later contract step.
--
-- Manual rollback: none; the ciphertext is gone. The only copy is the pre-deploy dump of the release pipeline's
-- `backup` step (pg-backup /backup.sh, ops/backup/RESTORE.md) and the earlier nightly dumps.

-- ai_settings is FORCE RLS: without lifting it the owner role sees only its own row (or none) and the update
-- silently changes nothing. The ALTER also takes ACCESS EXCLUSIVE, so no write can interleave.
alter table ai_settings no force row level security;

-- All three together: ai_settings_key_pair_chk requires (key_ciphertext is null) = (key_hint is null).
update ai_settings set key_ciphertext = null, key_hint = null, key_updated_at = null
 where key_ciphertext is not null or key_hint is not null or key_updated_at is not null;

-- Guard BEFORE force is restored: under FORCE the owner sees no other user's rows, so a count would pass trivially.
-- It therefore first asserts that FORCE is really lifted, then that no key value is left. Constant messages, no row data.
do $$
begin
  if (select relforcerowsecurity from pg_class where oid = 'ai_settings'::regclass) then
    raise exception 'byok purge: row level security still forced';
  end if;
  if exists (select 1 from ai_settings
              where key_ciphertext is not null or key_hint is not null or key_updated_at is not null) then
    raise exception 'byok purge incomplete';
  end if;
end $$;

alter table ai_settings force row level security;
