-- F-707.3: same-day outfit-suggestion cache (one row per user, UTC+7 day, wardrobe fingerprint, occasion, weather bucket).
--   fingerprint     sha256 hex over the loaded candidates' ids and prompt metadata (never wear_count / last_worn, R5).
--   occasion        an occasion id, or 'none' when the request had no occasion.
--   weather_bucket  'c{0|1}h{0|1}r{0|1}:{season}', e.g. 'c1h0r0:winter'.
--   result          the 200 body ({ outfits: [{ itemIds, reason }] }) of the paid call that filled the row.
-- Expand-only: an older image never reads this table. Not part of backup and restore. No FK to items: a stale row is
-- never read because the fingerprint changes when the active candidate set or its metadata changes.
--
-- Manual rollback (never run automatically):
--   drop table suggest_cache;

create table suggest_cache (
  user_id uuid not null,
  day date not null,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  occasion text not null check (occasion ~ '^[a-z_]{1,32}$'),
  weather_bucket text not null check (weather_bucket ~ '^c[01]h[01]r[01]:[a-z]{1,16}$'),
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, day, fingerprint, occasion, weather_bucket)
);

alter table suggest_cache enable row level security;
alter table suggest_cache force row level security;
create policy owner_only on suggest_cache for all
  using (user_id = (select app_user_id()))
  with check (user_id = (select app_user_id()));
