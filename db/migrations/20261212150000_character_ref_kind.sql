-- F-711.3: allow the character_ref kind in the AI spend meter (the owner's one-off character generation, D53).
-- Expand-only: an older image never writes character_ref. Credits are not involved, so the credit ledger is untouched.
-- Manual rollback (never run automatically; only while no character_ref row exists):
--   restore ai_spend_ops_kind_check with the four kinds photo_fill, suggest, sticker, outfit_render.
alter table ai_spend_ops drop constraint ai_spend_ops_kind_check;
alter table ai_spend_ops add constraint ai_spend_ops_kind_check
  check (kind in ('photo_fill', 'suggest', 'sticker', 'outfit_render', 'character_ref'));
