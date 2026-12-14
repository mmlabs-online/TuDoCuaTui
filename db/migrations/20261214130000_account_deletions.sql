-- F-1204.1 (D61 OQ-29/31/32/33): account deletion engine. The job table (7-day grace, lease, counts), the admin
-- marker on accounts, and the narrow policies the purge needs. NOT part of backup and restore.
-- The purge runs in the pinned context (app.user_id = target + tudo.maintenance = 'account-deletion', only
-- server/accountDeletion.js). Scheduling runs unpinned (app.user_id = '').
-- Expand-only: an older image never reads the table, never sets 'account-deletion', and its accounts.touch leaves
-- admin_role at its default. Needs 20261214120000_accounts.sql (alters accounts).
--
-- Manual rollback (never run automatically):
--   alter policy admin_audit_insert on admin_audit with check (current_setting('tudo.maintenance', true) in ('app-keys', 'credit-admin', 'character-admin', 'ai-config-admin'));
--   drop policy credit_grants_account_purge on credit_grants; drop policy credit_ops_account_purge on credit_ops;
--   drop policy accounts_deletion_read on accounts; drop policy accounts_deletion_delete on accounts;
--   alter table accounts drop column admin_role;
--   drop trigger account_deletions_guard on account_deletions; drop function account_deletions_guard();
--   drop table account_deletions;
create table account_deletions (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  state text not null default 'scheduled' check (state in ('scheduled', 'purging', 'done', 'cancelled')),
  requested_by uuid not null,
  scheduled_at timestamptz not null,
  purge_after timestamptz not null,
  started_at timestamptz,
  finished_at timestamptz,
  cancelled_by uuid,
  attempts integer not null default 0 check (attempts >= 0),
  lease_expires_at timestamptz,
  drive_failures integer not null default 0 check (drive_failures >= 0),
  counts jsonb check (counts is null or (jsonb_typeof(counts) = 'object' and octet_length(counts::text) <= 1024)),
  check (purge_after = scheduled_at + interval '168 hours'),
  check ((state in ('done', 'cancelled')) = (finished_at is not null)),
  check ((state = 'cancelled') = (cancelled_by is not null))
);
create unique index account_deletions_active_uq on account_deletions (user_id) where state in ('scheduled', 'purging');
create index account_deletions_due_idx on account_deletions (purge_after) where state in ('scheduled', 'purging');
create index account_deletions_user_idx on account_deletions (user_id, id desc);

alter table account_deletions enable row level security;
alter table account_deletions force row level security;

-- Narrow named policies, no owner_only: the person being deleted must not see or change the job. No DELETE policy
-- (history stays; counts only). Terminal rows are frozen.
create policy account_deletions_read on account_deletions for select
  using (current_setting('tudo.maintenance', true) = 'account-deletion');
create policy account_deletions_insert on account_deletions for insert
  with check (current_setting('tudo.maintenance', true) = 'account-deletion' and state = 'scheduled');
create policy account_deletions_update on account_deletions for update
  using (current_setting('tudo.maintenance', true) = 'account-deletion' and state in ('scheduled', 'purging'))
  with check (current_setting('tudo.maintenance', true) = 'account-deletion');

-- The 7-day grace is enforced by the database: identity columns are frozen, and a job cannot be created with a
-- scheduled_at already in the past by the database clock (5 minutes of skew allowed; the app clock is injectable).
create function account_deletions_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.scheduled_at < now() - interval '5 minutes' then
      raise exception 'scheduled_at is in the past' using errcode = '23514';
    end if;
  elsif new.user_id is distinct from old.user_id or new.requested_by is distinct from old.requested_by
     or new.scheduled_at is distinct from old.scheduled_at or new.purge_after is distinct from old.purge_after then
    raise exception 'account_deletions identity and deadline columns are immutable' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger account_deletions_guard before insert or update on account_deletions
  for each row execute function account_deletions_guard();

-- True when the account's latest /api/auth/me token carried tudocuatui:admin (an observation, Q1).
alter table accounts add column admin_role boolean not null default false;

create policy accounts_deletion_read on accounts for select
  using (current_setting('tudo.maintenance', true) = 'account-deletion');
-- Only works inside withAccountPurge: with app.user_id = '' app_user_id() is null and nothing matches.
create policy accounts_deletion_delete on accounts for delete
  using (current_setting('tudo.maintenance', true) = 'account-deletion' and user_id = (select app_user_id()));

-- credit_grants and credit_ops have per-command policies with no delete policy (20261123120000_credit_admin.sql).
create policy credit_grants_account_purge on credit_grants for delete
  using (current_setting('tudo.maintenance', true) = 'account-deletion' and user_id = (select app_user_id()));
create policy credit_ops_account_purge on credit_ops for delete
  using (current_setting('tudo.maintenance', true) = 'account-deletion' and user_id = (select app_user_id()));

alter policy admin_audit_insert on admin_audit
  with check (current_setting('tudo.maintenance', true) in ('app-keys', 'credit-admin', 'character-admin', 'ai-config-admin', 'account-deletion'));
