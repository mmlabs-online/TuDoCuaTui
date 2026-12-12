-- F-711.1: per-user try-on renders (D59(4)). One row per user and cache key.
--   cache_key   opaque sha256 hex, built by F-711.4. The table never stores pixels, only the Drive file id.
--   photo_ids   the item_photos ids that went into the render. F-711.5 deletes renders when a photo or item is
--               removed. No FK (an array cannot have one); deletion goes through the app because the Drive file
--               must be deleted too.
--   state       'pending' (claimed, lease in claim_expires_at) or 'ready' (Drive file stored).
--   bytes       DB backstop 1 MiB; the enforced limit is the app constant RENDER_MAX_BYTES (400 KiB).
-- Expand-only: an older image ignores the table. Not part of backup and restore.
--
-- Manual rollback (never run automatically):
--   drop table tryon_renders;

create table tryon_renders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  cache_key text not null check (cache_key ~ '^[0-9a-f]{64}$'),
  state text not null check (state in ('pending', 'ready')),
  photo_ids uuid[] not null check (cardinality(photo_ids) between 1 and 4 and array_position(photo_ids, null) is null),
  character_ref_id text not null check (character_ref_id ~ '^[a-z0-9_-]{1,64}$'),
  style_version integer not null check (style_version between 1 and 1000000),
  model text not null check (model ~ '^[a-z0-9._-]{1,64}$'),
  drive_file_id text check (drive_file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  mime_type text check (mime_type in ('image/webp', 'image/jpeg')),
  bytes integer check (bytes between 1 and 1048576),
  claim_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ready_at timestamptz,
  unique (user_id, cache_key),
  check (
    (state = 'ready' and drive_file_id is not null and mime_type is not null and bytes is not null
                     and ready_at is not null and claim_expires_at is null)
    or
    (state = 'pending' and drive_file_id is null and mime_type is null and bytes is null
                       and ready_at is null and claim_expires_at is not null)
  )
);
create unique index tryon_renders_drive_file_id on tryon_renders (drive_file_id) where drive_file_id is not null;
create index tryon_renders_photo_ids on tryon_renders using gin (photo_ids);

alter table tryon_renders enable row level security;
alter table tryon_renders force row level security;
create policy owner_only on tryon_renders for all
  using (user_id = (select app_user_id()))
  with check (user_id = (select app_user_id()));
