-- F-1202 (D61, OQ-29): append-only record of admin actions. App-wide, no user content. Kept indefinitely.
-- Writers: the admin transactions whose tudo.maintenance value is in server/db.js ADMIN_AUDIT_WRITERS.
-- Reader: withAdminAudit ('admin-audit'). No update/delete policy; admin_audit_guard blocks update, delete, truncate.
-- A later admin path adds its value with: alter policy admin_audit_insert on admin_audit with check (...);
-- DB-owner hand correction: alter table admin_audit disable trigger admin_audit_guard; (same tx), then enable.
-- Not part of backup or restore.
-- Manual rollback (never run automatically):
--   drop table admin_audit; drop function admin_audit_guard();
create table admin_audit (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_user_id uuid not null,
  action text not null check (action ~ '^[a-z0-9_]{1,32}\.[a-z0-9_]{1,31}$'),
  target_user_id uuid,
  old_value jsonb check (old_value is null or (jsonb_typeof(old_value) = 'object' and octet_length(old_value::text) <= 2048)),
  new_value jsonb check (new_value is null or (jsonb_typeof(new_value) = 'object' and octet_length(new_value::text) <= 2048))
);
alter table admin_audit enable row level security;
alter table admin_audit force row level security;
create policy admin_audit_insert on admin_audit for insert
  with check (current_setting('tudo.maintenance', true) in ('app-keys', 'credit-admin', 'character-admin'));
create policy admin_audit_read on admin_audit for select
  using (current_setting('tudo.maintenance', true) = 'admin-audit');
create function admin_audit_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'admin_audit is append-only' using errcode = '23514';
end $$;
create trigger admin_audit_guard before update or delete on admin_audit
  for each row execute function admin_audit_guard();
create trigger admin_audit_guard_truncate before truncate on admin_audit
  for each statement execute function admin_audit_guard();
