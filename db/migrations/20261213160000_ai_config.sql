-- F-1201.1 (D61: OQ-25, OQ-28, OQ-35, OQ-36): app-wide AI config, one row: credit price per user action, monthly
-- spend cap, try-on switch. Defaults equal the former constants (CREDIT_PRICES 1/1/13, $20 cap), so this changes nothing.
-- Readers: 'ai-config' (withAiConfig, the cached reader in server/ai/aiConfig.js) and 'ai-spend' (withSpendMeter reads
-- the cap inside each meter transaction). Writer: 'ai-config-admin' (F-1201.4), UPDATE only. No insert/delete policy.
-- The $20 bound repeats HARD_CAP_CEILING_MICRO_USD (server/ai/aiConfigRules.js); raising it needs a decision (OQ-25).
-- credit_ops.credits may now be 0: a price-0 action still records its op (idempotency and replay).
-- Not part of backup or restore.
-- Manual rollback (never run automatically; the credits check only while no 0-credit op exists):
--   drop table ai_config;
--   alter table credit_ops drop constraint credit_ops_credits_check,
--     add constraint credit_ops_credits_check check (credits between 1 and 1000);
create table ai_config (
  id boolean primary key default true check (id),
  price_photo_fill int not null default 1 check (price_photo_fill between 0 and 100),
  price_suggest int not null default 1 check (price_suggest between 0 and 100),
  price_outfit_render int not null default 13 check (price_outfit_render between 0 and 100),
  monthly_cap_micro_usd int not null default 20000000
    check (monthly_cap_micro_usd between 0 and 20000000),
  tryon_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into ai_config default values;
alter table ai_config enable row level security;
alter table ai_config force row level security;
create policy ai_config_read on ai_config for select
  using (current_setting('tudo.maintenance', true) in ('ai-config', 'ai-config-admin', 'ai-spend'));
create policy ai_config_admin_update on ai_config for update
  using (current_setting('tudo.maintenance', true) = 'ai-config-admin')
  with check (current_setting('tudo.maintenance', true) = 'ai-config-admin');
alter table credit_ops drop constraint credit_ops_credits_check;
alter table credit_ops add constraint credit_ops_credits_check check (credits between 0 and 1000);
