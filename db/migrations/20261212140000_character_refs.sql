-- F-711.3 (D59(9)): the two app-wide generated characters used as try-on references. No user data: the table has
-- no user_id. Expand-only: an older image ignores the table. Not part of backup or restore (app-wide).
-- Manual rollback (never run automatically): drop table character_refs;
create table character_refs (
  id text primary key check (id ~ '^[a-z0-9]{1,32}$'),
  version integer not null check (version between 1 and 1000000),
  prompt_version integer not null check (prompt_version between 1 and 1000000),
  model text not null check (model ~ '^[a-z0-9._-]{1,64}$'),
  drive_file_id text not null unique check (drive_file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  mime_type text not null check (mime_type in ('image/webp', 'image/jpeg')),
  bytes integer not null check (bytes between 1 and 1048576),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table character_refs enable row level security;
alter table character_refs force row level security;
-- Readable by every session: the row holds only metadata and a Drive id that is usable server-side only.
create policy character_refs_read on character_refs for select using (true);
-- Writes only through server/db.js withCharacterAdmin (a guard against app bugs, as for the credit admin path).
create policy character_admin_insert on character_refs for insert
  with check (current_setting('tudo.maintenance', true) = 'character-admin');
create policy character_admin_update on character_refs for update
  using (current_setting('tudo.maintenance', true) = 'character-admin')
  with check (current_setting('tudo.maintenance', true) = 'character-admin');
-- No delete policy: a character is replaced, never removed.
