-- F-711.5.2: the render orphan sweep (server/render-sweep.js) reads every user's tryon_renders rows through
-- withMaintenance(pool, "render-sweep", ...): read-only transaction, app.user_id = '' (owner_only matches nothing).
-- SELECT only: no insert/update/delete policy for this context. The qual is only the setting comparison: never a
-- subquery on item_photos (photo_sweep_read would make it true for every row) and no row predicate.
-- Expand-only: an older image never sets the value.
--
-- Manual rollback (never run automatically):
--   drop policy render_sweep_read on tryon_renders;
create policy render_sweep_read on tryon_renders for select
  using (current_setting('tudo.maintenance', true) = 'render-sweep');
