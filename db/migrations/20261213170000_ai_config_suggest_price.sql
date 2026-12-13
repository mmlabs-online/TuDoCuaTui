-- F-712.2 (D62(5)): a new AI suggestion costs 3 credits. F-1201.1 created ai_config.price_suggest with default 1 and the
-- charged price comes from that row, so CREDIT_PRICES.suggest = 3 alone changed nothing. Set it to 3 where it is still 1;
-- a value Ming already changed in the admin screen is left alone. The column default stays 1 (never edit an applied migration).
-- ai_config is forced: the update runs under the 'ai-config-admin' maintenance setting (transaction-local), like its writer.
-- Manual rollback (never run automatically): update ai_config set price_suggest = 1 where price_suggest = 3;
select set_config('tudo.maintenance', 'ai-config-admin', true);
update ai_config set price_suggest = 3, updated_at = now() where price_suggest = 1;
select set_config('tudo.maintenance', '', true);
