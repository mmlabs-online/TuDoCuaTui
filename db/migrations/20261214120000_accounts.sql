-- F-1203.1 (D61, amends D50(1)): the account registry. One row per user id: the email and the last sign-in day
-- from the verified token, and the first-seen day. Personal data (email); NOT part of backup and restore.
-- Rows come from the backfill below and from accounts.touch on GET /api/auth/me (server/accounts.js).
-- F-1204.1 deletes the row last, under its own maintenance value and DELETE policy (none here).
-- Exception to owner_only (like admin_audit): a normal user transaction sees 0 rows, own row included.
-- Expand-only: an older image never reads accounts or sets the account-* values.
--
-- Manual rollback (never run automatically):
--   drop policy account_admin_read on items; drop policy account_admin_read on item_photos;
--   drop policy account_admin_read on tryon_renders; drop policy account_admin_read on credit_grants;
--   drop policy account_admin_read on credit_ops;
--   drop index item_photos_user_idx; drop index credit_grants_user_idx;
--   drop table accounts;
create table accounts (
  user_id uuid primary key,
  email text check (email is null or (length(email) between 3 and 320 and email !~ '[[:cntrl:]]')),
  first_seen_on date not null,
  last_active_on date
);

-- Existing accounts: any user id with rows in the five tables (+ the owner). The tables are forced, so FORCE is
-- lifted for the read (README "RLS rules"). Asia/Ho_Chi_Minh is UTC+7 without DST (vnToday).
alter table items no force row level security;
alter table item_photos no force row level security;
alter table locations no force row level security;
alter table credit_grants no force row level security;
alter table tryon_renders no force row level security;

insert into accounts (user_id, email, first_seen_on, last_active_on)
select u, null,
       coalesce(min(at at time zone 'Asia/Ho_Chi_Minh')::date,
                (now() at time zone 'Asia/Ho_Chi_Minh')::date),
       null
  from (select user_id, created_at from items
        union all select user_id, created_at from item_photos
        union all select user_id, created_at from locations
        union all select user_id, created_at from credit_grants
        union all select user_id, created_at from tryon_renders
        union all select nullif(current_setting('tudo.owner_sub', true), '')::uuid, null) s(u, at)
 where u is not null
 group by u;

alter table items force row level security;
alter table item_photos force row level security;
alter table locations force row level security;
alter table credit_grants force row level security;
alter table tryon_renders force row level security;

alter table accounts enable row level security;
alter table accounts force row level security;

create policy accounts_touch_select on accounts for select
  using (current_setting('tudo.maintenance', true) = 'account-touch' and user_id = (select app_user_id()));
create policy accounts_touch_insert on accounts for insert
  with check (current_setting('tudo.maintenance', true) = 'account-touch' and user_id = (select app_user_id()));
create policy accounts_touch_update on accounts for update
  using (current_setting('tudo.maintenance', true) = 'account-touch' and user_id = (select app_user_id()))
  with check (current_setting('tudo.maintenance', true) = 'account-touch' and user_id = (select app_user_id()));
create policy account_admin_read on accounts for select
  using (current_setting('tudo.maintenance', true) = 'account-admin');

-- Cross-user aggregates (withAccountAdmin, read-only, only server/accounts.js). SELECT only; the qual is only the
-- setting comparison.
create policy account_admin_read on items for select
  using (current_setting('tudo.maintenance', true) = 'account-admin');
create policy account_admin_read on item_photos for select
  using (current_setting('tudo.maintenance', true) = 'account-admin');
create policy account_admin_read on tryon_renders for select
  using (current_setting('tudo.maintenance', true) = 'account-admin');
create policy account_admin_read on credit_grants for select
  using (current_setting('tudo.maintenance', true) = 'account-admin');
create policy account_admin_read on credit_ops for select
  using (current_setting('tudo.maintenance', true) = 'account-admin');

create index accounts_active_idx on accounts ((coalesce(last_active_on, date '0001-01-01')) desc, user_id);
create index item_photos_user_idx on item_photos (user_id);
create index credit_grants_user_idx on credit_grants (user_id);
