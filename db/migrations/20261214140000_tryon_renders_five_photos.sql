-- T-040 (D64): a try-on render can use 5 garment photos (main pieces, outer, shoes, accessory), so
-- tryon_renders.photo_ids allows 1..5 ids (was 1..4 in 20261212120000_tryon_renders). Widening only: every existing
-- row passes and an older image (at most 4) still writes. No row is read or written; RLS and FORCE are unchanged.
-- Manual rollback (never run automatically; fails while a row holds 5 ids, delete those renders first):
--   alter table tryon_renders drop constraint tryon_renders_photo_ids_check;
--   alter table tryon_renders add constraint tryon_renders_photo_ids_check
--     check (cardinality(photo_ids) between 1 and 4 and array_position(photo_ids, null) is null);
alter table tryon_renders drop constraint tryon_renders_photo_ids_check;
alter table tryon_renders add constraint tryon_renders_photo_ids_check
  check (cardinality(photo_ids) between 1 and 5 and array_position(photo_ids, null) is null);
