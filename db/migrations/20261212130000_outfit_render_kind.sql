-- F-711.2 (D59(5)): allow the outfit_render kind in the credit ledger and the spend meter.
-- Expand-only: an older image never writes outfit_render, so a rollback to an older image is safe.
-- Manual rollback (never run automatically; only while no outfit_render row exists):
--   alter table credit_ops drop constraint credit_ops_kind_check,
--     add constraint credit_ops_kind_check check (kind in ('photo_fill', 'suggest', 'sticker'));
--   (same for ai_spend_ops / ai_spend_ops_kind_check)
alter table credit_ops drop constraint credit_ops_kind_check;
alter table credit_ops add constraint credit_ops_kind_check
  check (kind in ('photo_fill', 'suggest', 'sticker', 'outfit_render'));
alter table ai_spend_ops drop constraint ai_spend_ops_kind_check;
alter table ai_spend_ops add constraint ai_spend_ops_kind_check
  check (kind in ('photo_fill', 'suggest', 'sticker', 'outfit_render'));
