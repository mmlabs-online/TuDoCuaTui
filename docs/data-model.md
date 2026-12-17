# Data model — Wardrobe app

Backend: self-hosted Postgres behind the Node API (D23); the authoritative schema is `db/migrations/` (tables without the `tudo_` prefix, photos on Google Drive via `item_photos`, D27). Single user without login for now: `user_id` (nullable uuid) is added by T-019.1, becomes NOT NULL in T-019.2 (and in T-019.3 for `ai_settings`, which is one row per user with `user_id` as primary key, D33), and RLS arrives in T-019.4 (D32): every table has RLS `ENABLE` + `FORCE` with the policy `user_id = app.user_id`, and `items_with_stats` is `security_invoker`. Credit ledger (F-706.1, D53): `credit_settings` (one row with the welcome and monthly amounts; app-wide, so it has a select-only policy instead of `owner_only`), `credit_grants` (welcome, monthly per UTC+7 month, manual; a welcome grant is pending while `approved_at` is null) and `credit_ops` (reserve, commit or refund per idempotency key; F-706.4 adds `request_hash`, `result` and `error_code` so a replayed key returns the stored answer, and reruns the welcome backfill once more for accounts that exist at deploy time). The balance is computed from them, never stored, and the tables are not part of backup and restore. Spend meter (F-706.2, D53): `ai_spend_ops` meters total spend against a monthly cap; one row per paid call, no user data, policies keyed on `tudo.maintenance = 'ai-spend'`, not part of backup and restore. Shared AI keys (F-706.3, D52): `ai_app_keys` stores one server-wide API key per provider (`claude`, `gemini`, `openai`), sealed with AES-256-GCM. App-wide, no user data, policies keyed on `tudo.maintenance = 'app-keys'` (`withAppKeys`), not part of backup and restore. The diagram below is the Supabase-era design and is kept as history. `suggest_cache` (F-707.3): one row per user, UTC+7 day, wardrobe fingerprint, occasion and weather bucket holding the 200 body of a paid outfit suggestion (RLS `owner_only`, no FK to `items`, never wear values). Try-on renders (F-711.1, D59(4)): `tryon_renders` has one row per user and cache key (state pending/ready, the Drive file id, the `item_photos` ids used, character reference id, style version, model, bytes, lease); `owner_only` RLS, not part of backup. Character references (F-711.3, D59(9)): `character_refs` has one app-wide row per generated character (`nu`, `nam`): version, prompt version, model, Drive file id, mime type, bytes. No user data (no `user_id`); readable by every session, written only with `tudo.maintenance = 'character-admin'` (`withCharacterAdmin`, owner route), no delete policy, not part of backup and restore. `accounts` (F-1203.1, D61) is the account registry: `user_id`, nullable `email` (personal data from the token), `first_seen_on`, nullable `last_active_on` (UTC+7 dates); written on `GET /api/auth/me`, readable only through the admin list (RLS), not part of backup and restore. Account deletion (F-1204.1): `account_deletions` (job table, counts only) and `accounts.admin_role`; neither is part of backup.

```mermaid
erDiagram
  auth_users ||--o{ tudo_locations : owns
  auth_users ||--o{ tudo_items : owns
  tudo_locations  ||--o{ tudo_locations : "parent_id (ngăn trong tủ)"
  tudo_locations  ||--o{ tudo_items : "location_id"
  tudo_items      ||--o{ tudo_item_photos : has
  tudo_items      ||--o{ tudo_wear_logs : "worn on"

  tudo_items {
    uuid id PK
    uuid user_id FK
    text name
    tudo_item_category category
    tudo_item_status status
    text brand
    text size
    text material
    numeric price "VND"
    date purchase_date
    uuid location_id FK
    text[] colors
    tudo_season[] seasons
    text[] tags
    text notes
  }
  tudo_locations {
    uuid id PK
    text name
    uuid parent_id FK
    int sort_order
  }
  tudo_item_photos {
    uuid id PK
    uuid item_id FK
    text storage_path "user/item/uuid.jpg"
    bool is_primary
  }
  tudo_wear_logs {
    uuid id PK
    uuid item_id FK
    date worn_on "unique per item/day"
  }
```

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Colors / seasons / tags | `text[]` / `tudo_season[]` columns + GIN index, not join tables | Personal-scale data; simpler queries and CSV import. Move to tables only if tags need rename/merge. |
| Locations | Separate table, with an optional `parent_id` | Filter/rename consistently; supports nested locations like "Tủ phòng ngủ → Ngăn 2". |
| Wear count / last worn | Derived from `tudo_wear_logs` via the `tudo_items_with_stats` view | No counter drift; enables stats later (cost per wear, wear by month). |
| Photos | Private bucket `wardrobe`, resized client-side to 1200px JPEG, served by signed URLs | Privacy; small files; storage RLS keyed on the first path segment = user id. |
| Price | `numeric(14,0)` VND | No float errors, no decimals needed. |
| Filtering | Client-side over the full list | Hundreds of items load in one query; instant UI. Revisit at more than 2k items. |

## Status / category / season ids
- category: `top, bottom, dress, set, shoes, ao_dai, outer, bikini, accessory, other` (D29; `bag`, `sport`, `home` retired, kept in the enum)
- status: `active, stored, laundry, lent, out`
- season: `spring, summer, autumn, winter`
- colors: `den, trang, xam, kem, be, nau, do, hong, cam, vang, xanhla, reu, xanhduong, navy, tim, hoatiet` (enforced by the API since T-038; no DB constraint, older rows may hold other values)

## Backlog (v2)
- `outfits`, `outfit_items`; "mặc cả bộ" writes one wear_log per item.
- AI auto-tag: Edge Function `tag-item-photo` that calls a vision LLM server-side (the key never reaches the client).
- Stats page: wears per month, cost per wear = price / wear_count.
