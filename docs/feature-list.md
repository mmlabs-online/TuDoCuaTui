# Tủ đồ của tôi — Feature List

> Backend superseded by D23 (2026-11-10): Supabase was removed in T-016; mentions of Supabase, Auth, RLS and Storage below are historical and are re-planned on the Node backend.

> **For Claude Code:** this file is the source of truth for planning. Read it together with `README.md`,
> `docs/data-model.md` and `supabase/migrations/`. Your job:
> 1. Turn each feature (`F-xxx`) into one or more tickets. Split anything estimated above **M** into tickets of at most 1 day each.
> 2. Keep the IDs, priorities, dependencies and milestones given here. Flag any conflict with the actual code instead of silently changing the scope.
> 3. Produce a plan, ordered by milestone and then by dependency, listing which tickets can run in parallel.
> 4. Use the ticket template at the bottom of this file.

---

## 1. Context

| | |
|---|---|
| Product | Personal wardrobe tracker: track items, where they are stored, how often they are worn; import and export the collection |
| Users | Single owner first (personal use). Data model is already per-user (RLS), so friends/family can sign up later without schema changes |
| Platform | Web app, mobile-first usage (photographing clothes at the closet) → PWA later |
| Frontend | React 19 + Vite 8 + Tailwind v4 + TypeScript. UI originally exported from Figma Make, now maintained only in this repo (D44) |
| Backend | Supabase: Postgres + Auth (email + password, shared stoktok accounts; D19) + Storage (private bucket `wardrobe`), on the shared stoktok project (D17) |
| Language | UI copy in Vietnamese; code, file names, DB ids and tickets in English |

### Current state (after PR #1 `feat/supabase-backend`)
- Schema: `tudo_locations`, `tudo_items`, `tudo_item_photos`, `tudo_wear_logs`, and the view `tudo_items_with_stats` (every DB object is prefixed `tudo_`, D17); RLS per user; storage policies on `{user_id}/{item_id}/...`.
- Data layer: `src/data/repo.ts` (the `WardrobeRepo` interface with **local** and **supabase** implementations), `src/data/useWardrobe.ts`, `src/data/mappers.ts` (Vietnamese label ↔ enum id).
- Local mode (localStorage + demo items) was removed in D44: the app always runs against the Node API; an unreachable server shows an error screen, never demo data.
- `AuthGate` provides email + password login (T-006, D19) and a sign-out button.
- **Known gaps:**
  - `ImportModal` is a mock (adds 4 demo items).
  - Search is not diacritic-insensitive.
  - `src/types/database.ts` is hand-written.
  - No tests, no CI.
  - Not yet verified against a real Supabase project.
  - `App.tsx` is monolithic.
  - Wear is limited to once per item per day (`unique(item_id, worn_on)`), always for today.

### Domain glossary
- **Item (món đồ):** one piece of clothing or accessory. Categories: `top, bottom, dress, set, shoes, ao_dai, outer, bikini, accessory, other` (D29; `bag`, `sport`, `home` retired).
- **Status (trạng thái):** `active` (Đang dùng), `stored` (Cất kho), `laundry` (Đang giặt-sửa), `lent` (Cho mượn), `out` (Muốn thanh lý).
- **Location (vị trí lưu trữ):** a closet, drawer or box. Can be nested (`parent_id`).
- **Wear log (lần mặc):** one row per item per day worn. `wear_count` and `last_worn` are derived from these rows, never stored.
- **Stale (lâu chưa mặc):** last worn 90 or more days ago, or never worn and added 90 or more days ago (D51).

---

## 2. Priorities & sizing

- **P0:** required for the milestone to be usable. **P1:** important, same milestone if capacity allows. **P2:** nice to have / later.
- Sizes: **S** ≤ ½ day, **M** ≈ 1 day, **L** 2–3 days (must be split), **XL** > 3 days (must be split into an epic).

## 3. Milestones

| Milestone | Goal | Exit criteria |
|---|---|---|
| **M1 — Usable MVP** | I can put my real wardrobe into the app and use it daily on my phone browser | Real Supabase project live; CRUD with photos works; real CSV/photo import; deployed URL; CI green |
| **M2 — Daily use** | Fast, pleasant daily logging from the phone | PWA installable; camera capture; back-dated wear; locations management; better search |
| **M3 — Smart wardrobe** | The app helps decide what to wear and what to let go of | AI auto-tagging; outfits; insights and declutter flow |
| **M4 — AI stylist** (milestone, not Ming step `M-4`) | Pick an occasion, get 3 outfits, and see one worn by a stylised 3D character at a bounded AI cost | Spike closed (F-705, direction chosen 2026-12-11); shared key, credits and $20 cap live (F-706); occasion suggestions live (F-707); try-on renders live (F-711) once the decision replacing D58 is recorded and its preconditions are met |

---

## 4. Features

### E0 — Foundation & DevEx

#### F-001 · Verify the Supabase backend end-to-end · P0 · M1 · S
Set up the real Supabase project and verify PR #1.
- **Acceptance criteria**
  - Project created, migration applied (`supabase db push`), redirect URLs configured for local and prod.
  - Manual test script in `docs/qa/smoke-test.md`: sign in → add an item with a photo → edit → wear today / undo → duplicate (photo copied) → delete (storage file removed).
  - Any bug found gets its own ticket.
- **Notes:** this task is mostly manual (owner). Claude Code writes the smoke-test doc and checklist.

#### F-002 · Generated DB types · P0 · M1 · S · depends on F-001
- Replace the hand-written `src/types/database.ts` with `supabase gen types typescript --linked`.
- Add a `pnpm db:types` script and document it in the README.
- **AC:** `tsc --noEmit` passes with the generated types; no `any` introduced.

#### F-003 · CI pipeline · P0 · M1 · S
- GitHub Actions on every PR: `pnpm install --frozen-lockfile`, `tsc --noEmit`, `oxfmt --check`, `pnpm build`, and `vitest run` (once F-005 exists).
- **AC:** the workflow runs on PRs to `main`; status checks are required in branch protection (owner sets this manually).

#### F-004 · Split `App.tsx` into modules · P0 · M1 · L
- Target structure:
  - `src/components/` for UI primitives: `Icon`, `Btn`, `Modal`, `Field`, `Confirm`, `Skeleton`, `Empty`
  - `src/features/items/` for `ItemCard`, `ItemGrid`, `Editor`, `FilterBar`, `StatsRow`
  - `src/features/import-export/`
  - `src/constants/wardrobe.ts` for the label lists, color map and frame colors (one source shared with `mappers.ts`)
- **AC:** no visual or behavioural change (compare screenshots before and after); `App.tsx` under 250 lines; build and typecheck pass.
- **Notes:** split into 3 tickets (primitives → items feature → modals). Do this **before** the larger UI features to avoid merge conflicts.

#### F-005 · Test setup · P0 · M1 · M
- Vitest + React Testing Library + jsdom.
- Unit tests for `mappers.ts` (round trip of every label) and for `createLocalRepo`.
- Helpers for filter, sort and the "stale" rule extracted from `App.tsx` and tested.
- **AC:** `pnpm test` is green in CI; coverage of `src/data/**` is at least 80%.

#### F-006 · RLS & DB tests · P1 · M1 · M · depends on F-001
- `supabase test db` (pgTAP) covering:
  - user A cannot read, update or delete user B's items, photos, wear logs or locations
  - user A cannot attach a wear log or photo to B's item
  - the storage policy blocks the path `{otherUser}/...`
- **AC:** the tests run locally with `supabase start` and are documented. Running them in CI is optional (P2).

#### F-007 · Deploy · P0 · M1 · S
- Deploy to Vercel or Cloudflare Pages (owner decides); preview deploy per PR; env vars configured.
- Add the production URL to the Supabase redirect URLs.
- **AC:** the prod URL works with email + password login on a phone (D19).

#### F-008 · Error monitoring · P2 · M2 · S
- Sentry (or similar) for frontend errors; no PII in events.

---

### E1 — Auth & Account

#### F-101 · Login screen polish · P1 · M1 · S
- Restyle `AuthGate` to the app's design language.
- Add a resend button with a 60 s cooldown, and clear errors for invalid email or rate limit.
- **AC:** matches the app style in light and dark mode; works on a 390px viewport.

#### F-102 · Google sign-in · P2 · M2 · S
- Supabase OAuth with Google, shown next to the email + password form (D19).

#### F-103 · Account menu · P1 · M2 · S
- Header avatar menu: email, theme toggle, export data, sign out.

#### F-104 · Delete account & all data · P2 · M3 · M
- Edge Function removes the storage folder `{uid}/`, then the DB rows (cascade), then the auth user. Requires typed confirmation.
- **Note (2026-12-13):** the Edge Function design above is historical (D23). On the Node backend, F-104 shares the deletion engine F-1204.1 (E12) and removes only this app's data, not the mmlabs Identity account. Not yet re-planned; see OQ-34.

---

### E2 — Items core

#### F-201 · Item editor hardening · P0 · M1 · M
- Save button shows a loading state and stays disabled while saving.
- Validation: name required (max 120 chars), price ≥ 0, purchase date not in the future.
- Unsaved-changes guard when closing the modal.
- **AC:** no double submits; error toasts use the messages from `useWardrobe.message()`.

#### F-202 · Photo pipeline · P0 · M1 · M
- Accept JPEG, PNG, WebP and **HEIC** (iPhone); convert HEIC client-side or show a clear error message.
- Show upload progress; reject files over 10 MB before resizing.
- Grid uses lazy-loaded images; signed URLs refresh automatically when expired (they currently live 1 hour).
- **AC:** a photo taken on iPhone and on Android uploads successfully; nothing broken after the app stays open for more than 1 hour.

#### F-203 · Multiple photos per item · P2 · M3 · M
- Gallery in the editor (up to 5 photos): reorder, set primary, delete.
- Schema already supports it (`item_photos.is_primary`); the repo currently replaces the single photo.

#### F-204 · Wear history on item detail · P1 · M2 · S
- List of dates from `wear_logs` (latest 30) plus "Đã mặc N lần trong 90 ngày".

#### F-205 · Bulk actions · P1 · M2 · M
- Multi-select mode on the grid; change status or location, or delete, for the selected items.
- **AC:** a single confirm for delete; changes are sent in batched requests, not N round trips where avoidable.

#### F-206 · Sold / donated tracking · P2 · M3 · S
- When status becomes `out`, optionally record the outcome (sold, donated, thrown away), the date and the sale price.
- Needs a migration (`disposed_at`, `disposal_type`, `sale_price`).

---

### E3 — Locations

#### F-301 · Locations management screen · P1 · M2 · M
- List, rename, reorder, delete (only when empty, or move its items to another location first), merge two locations.
- **AC:** renaming updates every item instantly, with no stale text anywhere.

#### F-302 · Nested locations · P2 · M2 · M · depends on F-301
- Closet → drawer hierarchy using `parent_id`; filtering by a parent includes its children.
- Breadcrumb labels on cards ("Tủ phòng ngủ › Ngăn 2").

---

### E4 — Search & Filters

#### F-401 · Diacritic-insensitive search · P0 · M1 · S
- Normalise with NFD, strip diacritics and handle `đ`, so "ao so mi" matches "Áo sơ mi".
- Search across name, brand, colors, tags, material, notes and location.
- **AC:** unit tests for the normaliser.

#### F-402 · Persist filters & sort · P1 · M2 · S
- Remember the last filters and sort in localStorage; "Xoá bộ lọc" resets them.

#### F-403 · Filter by tag · P1 · M2 · S
- Tag chips, plus a tag filter in the toolbar.

---

### E5 — Wear tracking

#### F-501 · Back-dated wear · P0 · M2 · S
- "Mặc hôm nay" keeps its current behaviour; add a "Chọn ngày" option (date picker, max today).
- **AC:** the unique-per-day rule shows a friendly message ("Đã ghi nhận ngày này rồi").

#### F-502 · Quick wear from the grid · P1 · M2 · S
- Long-press or hover action on a card to log today's wear without opening the editor.
- Optimistic update with rollback on error.

#### F-503 · Wear calendar · P2 · M3 · M
- Month view of what was worn each day (photo thumbnails).

---

### E6 — Import & Export (replace the mocks)

#### F-601 · CSV import · P0 · M1 · L
- Parse CSV with RFC 4180 quoting; detect `,` vs `;` delimiter; strip the UTF-8 BOM (Excel exports).
- Header aliases in Vietnamese and English (e.g. `Tên` / `name`, `Loại` / `category`, `Vị trí` / `location`).
- Values: category, status and season accept Vietnamese labels or ids, case- and diacritic-insensitive; multi-values are separated by `;` or `|`.
- Preview step: first 20 rows, per-row validation errors, and the count of rows that will be imported or skipped.
- Import sequentially with a progress bar; locations are find-or-create.
- **AC:** the template CSV from the UI round-trips; a 200-row file imports without errors; invalid rows are reported and do not block the valid ones.
- **Notes:** split into parser + validation (pure functions, unit tested) and preview UI + import.

#### F-602 · JSON backup & restore · P0 · M1 · M
- Export the full JSON (items + wear logs + locations, with photo paths) under `{version: 1}`.
- Restore upserts by id and is idempotent: running it twice changes nothing.
- **AC:** export, restore into an empty account and export again give identical JSON (except timestamps and photo URLs).

#### F-603 · Bulk photo import · P0 · M1 · M
- Select or drop N photos; each one becomes an item. The name comes from the file name, and a default location and status are chosen once for the batch.
- Process sequentially with progress; failed files are listed with a retry option.
- **AC:** 30 phone photos import in one go; the browser does not freeze (resize work off the main thread if needed).

#### F-604 · Real CSV export · P0 · M1 · S
- Export all fields plus `wear_count` and `last_worn`, with proper quoting (current code wraps values in `"` without escaping) and a UTF-8 BOM.
- The CSV must re-import through F-601.

#### F-605 · Export photos as ZIP · P2 · M3 · M
- Client-side ZIP (e.g. `fflate`) of all photos named `{item-name}-{id}.jpg`.

---

### E7 — AI

#### F-701 · Edge Function `tag-item-photo` · P1 · M3 · M
- Input: a storage path or an image. Output JSON: `{name, category, colors[], seasons[], material, brand, tags[]}`, restricted to the allowed ids.
- Calls a vision LLM server-side; the API key lives only in Supabase secrets; strict JSON validation (zod).
- Per-user rate limit (e.g. 100 calls/day) and a size limit on the image.
- **AC:** returns valid ids only; returns a clear error code on rate limit; unit-tested parser.

#### F-702 · "✨ Tự điền từ ảnh" in the editor · P1 · M3 · S · depends on F-701
- Fills empty fields only and never overwrites what the user typed; adds an undo option.

#### F-703 · AI in bulk photo import · P1 · M3 · S · depends on F-701, F-603
- A checkbox in the import modal; when on, each photo is tagged during import.

#### F-704 · Outfit suggestion · P2 · M3 · L
- "Hôm nay mặc gì?": suggests 3 outfits from active items using season, weather (optional) and stale items first. **Changed by D62 (F-712):** style first; wear data no longer used.
- Status: F-704.1 to F-704.5 are MERGED and T-032 is an open tidy-up. F-707 extends this flow and does not re-spec it.

#### AI stylist (F-705 to F-711) · overview

Locked by Ming on 2026-11-21; open questions answered on 2026-11-22 and recorded as D52 (shared key, amends D33), D53 (credits and cap) and D54 (sticker data handling) in `work/decisions.md`. D58 (2026-12-11) switched the spike to Gemini + Claude SVG.

**Direction change (Ming, 2026-12-11):** Ming closed F-705 without blind scoring ("Chốt luôn, không chấm") and chose **full-body stylised 3D character try-on renders, generated per outfit with OpenAI `gpt-image-2.6-flare` (`/v1/images/edits`)**, passing a shared character reference render plus the outfit's garment photos, instead of Claude SVG stickers on a layered avatar compositor. Evidence: `work/tickets/F-705/result.md` (3 try-on renders, about $0.036–$0.050 each at unverified 2026-12-08 rates) and `work/tickets/F-705/security-review.md`. This reverses D58's provider choice. **Recorded as D59 (2026-12-12)**, which replaces D58. The sticker features F-708 and F-709 are retired; F-710 is deferred.

**Flow:** the user picks an occasion (fixed enum, no free text) → rules prefilter the wardrobe → a cheap text model picks 3 outfits from metadata only → the outfits are shown immediately → the user taps "Xem trên nhân vật" on one outfit → if a render for the same garment photos, character, style version and model exists it is shown at 0 credits; otherwise one image call sends the character reference plus the outfit's garment photos to OpenAI and returns one full-body render.

**Problem and outcome:** AI suggestions today need each user's own API key, so a user without a key cannot use them, and a suggestion gives no picture of the outfit on a body. No user research or usage data backs this yet; the spike (3 renders, judged by Ming without a blind score) and the metrics below are the first evidence. The outcome is that any signed-in user can see a suggested outfit worn by a consistent character without an API key, while total AI spend stays bounded.

**Success metrics** (no baseline yet; targets need Ming, see OQ-14):
- Share of suggestion sessions that open a try-on render.
- Render cache hit rate on try-on views.
- Render failure rate (provider error, refused or timed out).
- Monthly provider spend against the $20 cap.

**Locked decisions (Ming, 2026-11-21; items marked *superseded* were replaced by the 2026-12-11 direction):**
- *Superseded:* Avatar: preset, choose hair, skin and body. No face photos. (The "no face photos" intent carries over: the character is generated, never a user self-photo, see F-711.)
- *Superseded:* Stickers: generated on user tap, once per item. The tap-only rule carries over to renders: a garment photo is sent to the provider only after the user taps.
- *Superseded:* Provider: default Gemini; compare with OpenAI on the same 10 items before locking. (D58 then chose Gemini + Claude SVG; Ming chose OpenAI on 2026-12-11.)
- Shared key: the admin (existing `owner` role for v1, D50) manages one shared AI key; all users use it, limited by credits. **Amends D33 (BYOK); recorded as D52.** High tier; Ming approves the plan.
- Credits: a Postgres ledger (reserve, commit on success, refund on failure). The in-memory rate limiter is not sufficient.
- App-wide spend cap: $20/month. At the cap AI features turn off and the rest of the app works. A provider console cap is also set (Ming step).
- Legacy BYOK: stop using immediately; keep ciphertext until the admin key works; delete only after Ming confirms (irreversible).
- Sticker storage: Google Drive, not counted in the user's photo quota. (Carries over to renders.)

| Action | Credits |
|---|---|
| Cached suggestion, or viewing an existing render | 0 |
| AI photo fill | 1 |
| New AI suggestion | 3 (F-712.2, D62(5); stored in `ai_config.price_suggest`, set to 3 by migration `20261213170000`) |
| Draw or redraw a try-on render | 13 (OQ-17 answered 2026-12-12; D53 priced a sticker at 10) |
| Welcome grant | +300 |
| Monthly grant (no rollover) | +60 |

The admin can adjust the grant numbers and add credits manually.

**Known limit:** at D53's rate (300 credits = $1.20, so 1 credit ≈ $0.004) a render at about $0.05 is worth about 12.5 credits. The $20 cap covers about 400 renders a month app-wide. At the proposed 13 credits per render, a welcome grant buys 23 renders (about $1.15) and a monthly grant 4 renders, so about 17 new users spending their whole welcome grant in one month reach the cap. At 10 credits per render the app absorbs about 25% per render above the credit value; the cap still bounds spend because the meter counts the model's pessimistic estimate, not credits. The rates are from a 2026-12-08 read and were **not** re-verified; the live OpenAI price must be checked and entered in the F-706.2 price table before F-711.2 ships (D53: unpriced models are refused).

**Non-goals (v1):** user self-photos, face photos or personal likeness as the character; free-text occasions or free-text render prompts; per-user API keys; paid credit purchase; prompt caching (not prioritized); whole-wardrobe pre-rendering or Batch; transparent stickers or a layered compositor; sharing renders between users; multiple poses, angles or video; saving outfits (F-801 to F-803).

#### F-705 · Sticker spike on 10 hard items · P1 · M4 · M · DONE
- Original scope: the same 10 hard items with Gemini and OpenAI, then (D58) Gemini and Claude SVG. Spike code stays out of `server/` and production.
- **Outcome (Ming, 2026-12-11):** closed **without blind scoring**; the 8/10 gate was **not applied**. Gemini was not run (free tier, 429 "limit 0" on image models). Claude SVG stickers (v0, v1) were produced but not scored; the composite test showed that sets, sheer fabric, scale and layering break on a layered avatar. Three OpenAI `gpt-image-2.6-flare` try-on renders achieved the requested stylised 3D look, the same character across outfits when the first render is passed back as a reference, and faithful garments. Misses: footwear was ignored (heels instead of the requested sneakers) and a leaf print was simplified. Total spike spend about $1.75.
- **Consequence:** Ming chose the OpenAI 3D character try-on direction. F-708 and F-709 are retired, F-710 is deferred and F-711 replaces them, pending the decision that replaces D58 (M-57). Details: `work/tickets/F-705/result.md`.

#### F-706 · Shared AI key, credit ledger and spend cap · P1 · M4 · L (split) · High · depends on D52, D53
- **F-706.1 Ledger:** Postgres ledger with reserve, commit and refund; welcome and monthly grants applied lazily on first AI use (there is no users table, D50).
- **F-706.2 Spend cap:** app-wide monthly spend meter with a versioned model price table.
- **F-706.3 Shared key:** owner-only storage, replacement and test of one shared key, inactive until F-706.4.
- **F-706.4 Cutover:** photo fill, bulk tagging and suggestions use the shared key, credits and cap. BYOK keys are no longer read.
- **F-706.5 Admin API:** owner-only grant settings, manual credit add, approval of welcome credits for new accounts (D53), and spend view.
- **F-706.6 Admin screen:** UI for F-706.3 and F-706.5, including the list of accounts waiting for welcome-credit approval.
- **F-706.7 User credit UI:** balance, cost display, waiting-for-approval, out-of-credit and AI-off states; the BYOK form is retired. Ships in the same release as F-706.4.
- **F-706.8 Legacy ciphertext deletion:** not runnable until Ming confirms in writing that the admin key works (irreversible).
- **Status (2026-12-13):** F-706.1 to F-706.8 are merged. Further admin work (editable prices, cap and try-on switch, user list, data deletion, audit log) is specified in E12 (F-1201 to F-1204), not here.
- **AC:**
  - Concurrent requests cannot overspend: with a balance for one action, N parallel requests produce exactly one reservation (DB test).
  - The same idempotency key never charges or calls the provider twice, and replays the stored result.
  - A failed provider call refunds credits. Its estimated cost stays in the spend meter unless the provider confirms no charge, because a timed-out call may still be billed.
  - Reservations count against the cap before the provider call, so parallel calls cannot pass $20.
  - At the cap, AI routes answer a distinct error with no provider call, and all non-AI routes still work.
  - Monthly credits expire without rollover at the month boundary in UTC+7 (see OQ-4).
  - Non-owners get 403 on every key and admin route, and no response ever contains the key or its hint for them.
  - After F-706.4 no code path decrypts a BYOK key; existing ciphertext is unchanged until F-706.8.
  - The bulk import stops cleanly when credits run out: finished photos stay, the rest are reported as not tagged.
- **Technical notes:** new tables follow D32 RLS. App-wide rows and admin reads across users do not fit the `owner_only` policy, so the plan must propose a narrow access path.

#### F-707 · Occasion and suggestion token optimization · P1 · M4 · L (split) · can run in parallel with F-706
- **F-707.1 Occasion rules:** fixed occasion enum and a pure prefilter in the rule pool; candidate cap lowered. Runs after BUG-012 and BUG-013, which change the same `eligibility()` logic.
- **F-707.2 Server contract:** the suggest route accepts the occasion and enforces the new candidate cap.
- **F-707.3 Same-day cache:** server-side cache in Postgres.
- **F-707.4 Occasion UI:** occasion picker in the outfits modal; AI runs only on an explicit action.
- **AC:**
  - Occasion is validated against the enum; free text is rejected with 400.
  - At most 20 candidates reach the provider, enforced on the server (target about 15 to 20, down from 40). F-712.2: 30.
  - The suggestion request contains no image data (test on the outgoing provider payload).
  - A repeat request on the same UTC+7 day with the same wardrobe fingerprint, occasion and weather bucket makes no provider call and costs 0 credits.
  - The fingerprint covers item ids and prompt metadata, not wear logs, so logging a wear does not spend a credit.
  - The existing shuffle action is a new AI suggestion (3 credits) and replaces the cached result.
  - Changing weather or place never triggers a paid call by itself. Today the modal calls the AI automatically on these changes; this must be removed.
  - A client disconnect after dispatch does not waste the call: the result is stored and committed, and a retry with the same idempotency key gets it.

#### F-708 · Sticker generation and storage pipeline · RETIRED (2026-12-11)
- Retired by Ming's 2026-12-11 try-on direction (F-705 outcome). F-708.1 to F-708.6 are not built; their board rows close as retired once the decision replacing D58 is recorded. No code was written for them.
- Carried over into F-711: tap-only sending, per-user cache, no automatic image retry, Drive storage outside `item_photos` quotas, and the rule that `server/photo-sweep.js` must not delete AI-generated files.
- Dropped: per-item stickers, transparency and background removal, and the whole-wardrobe Batch job (F-708.5, F-708.6). Renders are per outfit, so there is no finite set to pre-render.

#### F-709 · Avatar and chibi viewing screen · RETIRED (2026-12-11)
- Retired by the same direction. F-709.1 (avatar presets), F-709.2 (layered compositor) and F-709.3 ("Xem trên chibi") are not built. The F-705 composite showed that per-garment stickers on a layered avatar break on sets, sheer fabric, scale and layer seams. The viewing screen is re-specified as F-711.6.

#### F-710 · Real-photo outfit collage · P2 · M4 · M · DEFERRED
- Shows a suggested outfit as a collage of the user's existing item photos. No provider call, 0 credits.
- It was the fallback if F-705 failed. The spike was closed without a gate result, so F-710 is neither activated nor cancelled. It stays deferred and unscheduled.
- **Revisit when:** F-711 is blocked for long (for example, the OpenAI terms are not acceptable or the face-handling decision stalls), or after launch, data shows that many users hit "out of credits" or "AI off" on the try-on button and need a free view.
- **AC (unchanged):** uses the existing authenticated photo path; an item with no photo shows a placeholder; works at 390px and in dark mode.

#### F-711 · Outfit try-on render (stylised 3D character) · P1 · M4 · L (split) · High · depends on the decision replacing D58 (M-57), F-706.4, F-707.4
Direction chosen by Ming on 2026-12-11 (see F-705). **Preconditions before any user photo reaches OpenAI** (Ming steps, from the security review): Ming verifies OpenAI's data-use and retention terms for `/v1/images/edits` on the shared account, including abuse-monitoring retention; Ming sets an OpenAI console spend cap; Ming confirms the live price; Ming revokes or rotates the F-705 spike keys (M-58), unless one is promoted under M-57. F-711 tickets may be built and merged before then, but the OpenAI shared key stays unset, so no render route can call the provider.
- **F-711.1 Render storage:** per-user render table (D32 RLS, owner only) with the cache key, plus Drive storage under its own tag (for example `app=tudo-render`), outside `item_photos` quotas. High (migration).
- **F-711.2 OpenAI image adapter:** `/v1/images/edits` with `gpt-image-2.6-flare`; inputs are the character reference and the garment photos; output is 1024x1536 at medium quality; a compressed output format comes from the provider (WebP or JPEG), with no server re-encode (D48). Adds a priced row to the F-706.2 price table. No automatic retry.
- **F-711.3 Character reference:** owner-only creation of the generated character reference render (no user photo), stored app-wide with an id and a style version. Scope depends on OQ-19. API merged; the admin screen for it is F-1201.3.
- **F-711.4 Render route:** builds the cache key, then does a cache lookup, a credit reserve, an in-flight dedupe, one provider call, storage and a commit; refund on failure; idempotency key via the existing `credit_ops` replay.
- **F-711.5 Serving and lifecycle:** authenticated render read; a render is deleted when any item or photo in its key is removed; account deletion (F-104) covers renders; a photo-sweep exclusion test.
- **F-711.6 Try-on screen:** "Xem trên nhân vật" from a suggested outfit, with the cost shown before the tap; the AI notice naming OpenAI before the first render; states for generating, failed (retry only by tap), out of credits, waiting for approval, and AI off or at the cap.
- **F-711.7 Face handling (conditional):** only if Ming picks a browser crop or blur option in OQ-18. **Not scheduled:** OQ-18 answered (d) on 2026-12-12.
- **AC:**
  - A render is generated only after an explicit tap. No background, import, suggestion or batch flow sends a garment photo or calls the image model (test on the code paths).
  - Cache key = the sorted set of garment photo ids (immutable: a replace always makes a new id; D59(4) as amended by M-60) + the character reference id + the style version + the model, scoped to the caller. A hit makes no provider call and costs 0. Renders are never shared across users.
  - Each garment source is the item's primary photo (`is_primary`). Items with no photo are left out, the screen lists them as not shown, and if no garment photo remains there is no call and no charge. At most N garment photos per call (N from OQ-20).
  - No automatic retry: one provider call per attempt (test). A failed call refunds the user's credits; its estimate stays in the spend meter unless the provider confirms no charge (D53).
  - Dedupe without provider idempotency keys: the same idempotency key replays the stored result, and two concurrent requests with the same cache key from the same user produce exactly one provider call (DB test). If OpenAI supports an idempotency header on this endpoint, the plan may add it, but the server guard stays.
  - The outgoing request contains only the character reference, the garment photos (at most the downscale size fixed in the plan; a test asserts it) and the fixed prompt. There is no free text from the user.
  - Redraw is explicit and charged. The old render stays until the new one succeeds.
  - A style-version or character change does not regenerate existing renders (OQ-12 rule carried over); a new draw happens only on tap.
  - Stored render size is bounded (target at most about 400 KB, versus about 1.7 MB PNG in the spike), with no server-side re-encode.
  - Render files do not count in `item_photos` quotas, and **`server/photo-sweep.js` leaves them alone** (test).
  - The one-time AI notice (D54, D56) names OpenAI and the outfit-render flow and must be accepted before the first render. Wording is set in the decision replacing D58.
  - No user self-photo or face photo is ever used as the character reference; no upload path for one exists.
  - Works at 390px and in dark mode (R9); Vietnamese copy stays in one place (R6).
- **Technical notes:** the character reference is app-wide, which does not fit the `owner_only` policy (same issue as F-706), so the plan must propose a narrow access path. The existing shared-key table already allows `openai` (F-706.3), and `server/ai/openai.js` exists; the plan must check what it covers. Pure logic (cache-key builder, eligibility, garment cap) gets unit tests (R8).

#### F-712 · Style-first outfit suggestions, provider switch and dominant colours · P1 · M4 · L (split) · High · D62
Users found AI outfits ugly and unreasonable: the pool and prompt favoured never-worn and long-unworn items, and styling was one line. D62 makes style the only priority.
- **F-712.1 Style first:** wear signals removed from the pool, prompt and rule-based suggestions; style-first prompt with colour, pattern, formality and shoe rules; server drops outfits with 2+ patterned items or more than 3 non-neutral colours.
- **F-712.2 Provider switch:** `TUDO_SUGGEST_PROVIDER` picks Claude Sonnet 5.5 (default) or Gemini 3.8 Flash; one automatic fallback to the other on provider errors or a missing key; suggestion price 3 credits; candidate cap 30.
- **F-712.3 Dominant colours:** pick 0–3 colours from the fixed list next to the occasion; soft preference; part of the cache key.
- **AC:**
  - No wear data (count, last worn) reaches the prompt or orders the candidate pool.
  - Outfits with 2+ patterned items or more than 3 non-neutral colours never reach the user.
  - The configured provider answers; on its provider error the other provider is called once; the user is charged 3 credits once per tap.
  - Selected colours are validated against the fixed list (max 3) and never block a result.

#### Open questions — AI stylist

Each has a proposed default. None of these defaults is a decision until Ming confirms it. Brainstorm options, token-saving rationale and the architecture consult are in [ai-stylist-notes.md](ai-stylist-notes.md); those notes are advice, not decisions.

*Before F-706 starts*
- **OQ-1 Sign-up abuse.** Join policy is `open` (D38), and each verified account gets 300 credits ($1.20), so about 17 accounts can use the whole monthly cap and turn AI off for everyone. Default: add a daily limit on new welcome grants, adjustable by the admin. Alternative recommended in review, because a daily limit only slows the drain: existing users get 300 credits and new users get theirs after admin approval. **Answered (D53):** existing accounts get 300 once; new accounts get theirs after the admin approves.
- **OQ-2 Existing users.** Do accounts that already exist get the 300 welcome credits? Default: yes, once. **Answered (D53):** default.
- **OQ-3 Owner credits.** D38 exempts the owner from global AI ceilings. Does the owner also skip credits and the cap? Default: the owner uses credits like anyone and can top up; the $20 cap applies to everyone. **Answered (D53):** default.
- **OQ-4 Credit expiry and month boundary.** Does the welcome grant expire, and which credits are spent first? Default: welcome and manual credits never expire; monthly credits are spent first; months follow UTC+7. The provider's billing month may differ. **Answered (D53):** default.
- **OQ-5 Legacy key removal by a user.** Should a user still be able to delete their own stored key before F-706.8? Ming's rule (2026-11-21) does not say whether it covers a user removing their own key. Default: yes, keep `DELETE /api/ai-settings/key`, because it is that user's own secret. **Answered (D52):** default.
- **OQ-6 Provider data terms.** Under the shared key, every user's photos go to a provider account Ming owns, and a photo may show a person wearing the item. D40 removed the Drive privacy notice. Default: use a paid tier whose terms exclude training, and show a one-time notice before the first photo is sent. **Answered (D54):** default.
- **OQ-16 Cutover order.** F-706.4 starts charging credits, while the outfits modal still calls the AI automatically until F-707.4 lands. Default: F-707.4 ships before or in the same release as F-706.4, so no user is charged without tapping. **Answered (D52):** default.

*Before F-707 starts*
- **OQ-7 Occasion list.** The enum values are not decided, and items have no occasion field. Default: Ming supplies 4 to 6 occasions; the rules map them from category and existing tags only, with no schema change. Proposed list: "Đi làm", "Đi chơi", "Hẹn hò", "Dự tiệc", "Du lịch". **Answered (Ming 2026-11-22):** the proposed list, mapped from category and tags.

*Before F-708 and F-709 start (historical; F-708 and F-709 were retired on 2026-12-11)*
- **OQ-8 Spike judge.** Who scores "recognizable"? Default: Ming, blind, viewing stickers only. **Answered (Ming 2026-11-22):** default. **Moot:** Ming closed F-705 without scoring (2026-12-11).
- **OQ-9 Fit on the avatar.** The 8/10 gate tests recognizability, not whether stickers align on a body. Default: record a composite on one preset in the spike as a non-gating note. **Answered (Ming 2026-11-22):** default. Done in F-705; it showed the compositor's limits.
- **OQ-10 Mixed providers.** If OpenAI wins for images, the app has no OpenAI text adapter and "one shared key" no longer covers both steps. Default: keep Gemini for text and allow one key per provider. **Answered (D52):** default. Applies to F-711: the OpenAI key is a second shared key (F-706.3 already allows `openai`).
- **OQ-11 Not enough credits for all missing stickers.** **Moot** (one render per outfit). Replacement for F-711: with too few credits, nothing is sent and the screen shows the shortfall (proposed default, part of OQ-17).
- **OQ-12 Style version bump.** Do existing stickers regenerate? Default: no; keep showing them, and a new draw happens only on a redraw tap. **Answered (D54):** default. Proposed to carry over to renders and to character changes in the decision replacing D58.
- **OQ-13 Avatar art and persistence.** **Moot:** no preset art or compositor. Replaced by OQ-19.

*Before F-711 starts (the try-on direction, Ming 2026-12-11). Each needs an answer in the decision replacing D58 (M-57) or a recorded answer from Ming.*
- **OQ-17 Credit price per render.** A render costs about $0.036–$0.050 (2026-12-08 rates, not re-verified); D53 priced a sticker at 10 credits (about $0.04). Options: (a) 13 credits, which covers $0.05 at $0.004 per credit; (b) keep 10 and absorb about 25%, with the cap still bounding spend; (c) a price that depends on the number of garments. Proposed default: (a) 13, flat, with redraw at the same price and nothing sent when the balance is short. **Answered (Ming, 2026-12-12):** default — (a) 13 credits, flat; redraw same price; nothing sent when short. To be recorded in the decision replacing D58 (M-57).
- **OQ-18 Faces in garment photos.** Production has no blur step (the spike blurred faces by hand), and many item photos show a person wearing the item. Options: (a) a manual crop step in the browser before the first send of each item photo, saved and reused, so the hash covers the crop; (b) automatic face blur in the browser, which needs a face-detection dependency (a stack decision); (c) a garment-only rule (flat-lay or hanger photos only), which the app cannot enforce; (d) an explicit notice that the whole photo, including any face, goes to OpenAI, while the prompt tells the model to ignore the person. Proposed default: (d) for v1, with (a) as F-711.7 if Ming wants it before launch. Not a decision. **Answered (Ming, 2026-12-12):** default — (d) for v1 — the whole photo is sent and the notice says any face in it goes to OpenAI; F-711.7 (crop) is not scheduled. To be recorded in the decision replacing D58 (M-57).
- **OQ-19 Character.** One app-wide generated character, or a choice? The spike validated one character (a young Vietnamese woman with a bob haircut), so a single character does not fit every user. Options: (a) one character in v1; (b) a small generated set (for example 2 to 4, covering at least women and men), with the choice saved per device and the id in the cache key; (c) per-user generated characters from presets (more provider calls and storage). Proposed default: (b) with 2 characters, created once by the owner. Not a decision. **Answered (Ming, 2026-12-12):** default — (b) 2 characters, created once by the owner. To be recorded in the decision replacing D58 (M-57).
- **OQ-20 Garments per render and footwear.** How many garment photos go into one call, and which categories? In the spike footwear was ignored (heels instead of the requested sneakers). Options: send main, outer and shoes photos and drop accessories; or send shoes too and accept misses. Proposed default: at most 4 photos (main pieces, outer, shoes), with accessories left out and listed as not shown. **Answered (Ming, 2026-12-12):** default — at most 4 photos (main pieces, outer, shoes); accessories left out and listed as not shown. To be recorded in the decision replacing D58 (M-57). **Amended 2026-12-14 (D64):** accessories are drawn; at most 5 photos.
- **OQ-21 Input size.** The server does not re-encode (D48), and the stored photos are larger than the spike's 292 px inputs. Options: (a) send the stored photo as it is (more image tokens, about +$0.002–$0.006 per garment, to be confirmed); (b) the browser keeps a small try-on copy at upload; (c) add a server image dependency (stack decision). Proposed default: (a), with the outgoing size capped by a test. **Answered (Ming, 2026-12-12):** default — (a) send the stored photo as it is, outgoing size capped by a test. To be recorded in the decision replacing D58 (M-57).
- **OQ-22 Character changes and old renders.** If the owner regenerates the character reference, do users keep seeing renders of the old character? Proposed default: yes, until a redraw tap (consistent with OQ-12). **Answered (Ming, 2026-12-12):** default — yes, old renders stay until a redraw tap. To be recorded in the decision replacing D58 (M-57).

*Before launch*
- **OQ-14 Targets.** Set numeric targets and an owner for the success metrics. Default: review after 30 days of data.
- **OQ-15 Bulk fill cost.** A 300-photo AI import uses the whole welcome grant, leaving nothing for try-on renders. Default: show the credit cost in the import modal before starting.

---

### E8 — Outfits

#### F-801 · Outfit schema · P1 · M3 · S
- Migration: `outfits(id, user_id, name, notes, created_at)` and `outfit_items(outfit_id, item_id, position)`, both with RLS.
- Add `wear_logs.outfit_id` (nullable).

#### F-802 · Outfit builder · P1 · M3 · L · depends on F-801
- Pick items from the grid into a canvas or collage; name and save the outfit; list and edit outfits.

#### F-803 · Wear an outfit · P1 · M3 · S · depends on F-802
- "Mặc bộ này hôm nay" writes one wear log per item, all sharing the `outfit_id`.

---

### E9 — Insights & Declutter

#### F-901 · Stats page · P1 · M3 · M
- Items by category, color and location; total value; **cost per wear** (price / wear_count); top 10 most worn; never worn.
- Computed in SQL views or RPC functions, not on the client, once there are more than about 1k items.

#### F-902 · Declutter flow · P2 · M3 · M
- Suggests items that are stale for 180 days or more, never worn, or have a high cost per wear.
- Swipe-style keep / let go → sets status `out`.

---

### E10 — PWA & Mobile

#### F-1001 · Installable PWA · P0 · M2 · M
- Manifest, icons and a service worker (`vite-plugin-pwa`); app-shell caching.
- Splash screen and theme colour match the design.
- **AC:** Lighthouse PWA "installable" passes; installs on iOS Safari and Android Chrome.

#### F-1002 · Camera capture · P0 · M1 · S
- Photo inputs use `accept="image/*" capture="environment"` on mobile, while keeping the gallery option.

#### F-1003 · Offline read cache · P2 · M2 · M
- Show the last loaded wardrobe when offline (TanStack Query persist, or the service worker caching API responses); writes are disabled with a banner.

---

### E11 — Quality

#### F-1101 · Accessibility pass · P1 · M2 · S
- Keyboard navigation in modals (focus trap, Esc to close), aria labels on icon buttons, colour contrast AA, visible focus rings.

#### F-1102 · Large-wardrobe performance · P2 · M3 · M
- Virtualise the grid once there are more than 300 items; memoise filtering; serve thumbnails at a smaller size (signed URL with transform, or a stored thumbnail).

#### F-1103 · Data-layer refactor to TanStack Query · P2 · M2 · M
- Only if F-1003 or F-502 need caching or optimistic updates beyond what `useWardrobe` handles cleanly. Keep the `WardrobeRepo` interface unchanged.

### E12 — Admin console

**Request (Ming, 2026-12-13, idea, not a decision):** "Trang admin cho TuDoCuaTui để cấu hình dữ liệu AI (provider, nhân vật/characters, chi phí credits, giới hạn chi tiêu, bật/tắt tính năng thử đồ) và quản lý dữ liệu người dùng (danh sách user, credits, dung lượng ảnh, xóa dữ liệu)."

**Problem and outcome:** part of the AI setup is already editable by the owner (keys, grants, approvals, manual credits). Credit prices, the spend cap and the character list are code constants, so changing them needs a code change and a release. Try-on can only be turned off by unsetting the OpenAI key. The owner cannot see who uses the app, how much they store, or remove an account's data on request. Evidence is Ming's request only: there is no usage data, and join is `open` (D38), so the number of accounts is unknown. The outcome is that the owner can tune AI cost and availability and answer "who uses this, and remove my data" without a deploy, and without the admin view becoming a way to read other people's wardrobes.

**Who is admin (D60, amends D50(2)).** An account is admin when its mmlabs Identity token carries the role `tudocuatui:admin` (granted in mmlabs Identity, Ming step). The owner (`TUDO_OWNER_SUB`) stays admin as well, so the console works before the role is granted and if Identity is misconfigured. Built in F-1200, before any other E12 ticket. Owner-only actions and limits on admins: OQ-36 to OQ-38.

**What already exists (merged on `main`, see `work/backlog.md`)**

| Need from the request | Status | Where |
|---|---|---|
| Provider keys (text and image), store, replace and test | Built | F-706.3 API `/api/admin/ai-keys`, F-706.6 screen |
| Welcome and monthly grant amounts | Built | F-706.5 `/api/admin/credits/settings`, F-706.6.2 screen |
| Welcome-credit approvals for new accounts | Built (list shows the user id only) | F-706.5 `/api/admin/credits/pending`, F-706.6.2 screen |
| Add credits manually to one account | Built | F-706.5 `/api/admin/credits/users/:userId/grants`, F-706.6.2 screen |
| This month's spend against the cap | Built (read only) | F-706.5 `/api/admin/spend` |
| Characters: generate the reference render | API built, **no admin screen** | F-711.3 `/api/admin/characters`, `/api/admin/characters/:id/generate`; ids and labels in `src/constants/characters.ts` and `server/ai/characters.js` |
| Credit price per action | Price stored in `ai_config` (F-1201.1; photo fill 1, suggestion 3 via migration `20261213170000`, render 13); `CREDIT_PRICES` in `server/ai/creditMath.js` is the default/fallback (D53, D59(5), D62(5)). Admin screen: not built | New: F-1201 |
| Spend cap amount | **Not built**: code constant `MONTHLY_CAP_MICRO_USD` ($20, D53) | New: F-1201 (OQ-25) |
| Try-on on/off | **Not built** as a switch. Today try-on is off only when the OpenAI key is unset or the cap is reached | New: F-1201 |
| Provider or model choice | **Not configurable**, by decision: text provider per D52, image model per D59(1); a model needs a priced row (D53) | Non-goal v1 (OQ-24) |
| User list, credits per user, photo storage per user | **Not built**. There is no users table (D50); `item_photos` stores no byte size; renders and character refs do | New: F-1203 |
| Delete a user's data | **Not built**. F-104 (self-delete) is not built either and still describes the retired Supabase design | New: F-1204, shared with F-104 |
| Record of admin actions | **Not built** (logs carry fixed fields only, no ids or amounts) | New: F-1202 |

**Privacy boundary (D61, OQ-26 default confirmed by Ming 2026-12-13).** The admin screen is a cost and account tool, not a viewer.
- *May see:* an account identifier (OQ-27), first-seen and last-active **date**, counts (items, stored photos against the 500 cap, renders), render storage in bytes, credit balance per bucket and the grant history, welcome-approval state, and whether the AI notices were accepted (yes/no).
- *May not see:* photo or render contents, thumbnails or Drive links; item names, brands, notes, prices, tags or locations; wear logs; outfit suggestions; AI prompts or outputs. No "view as user" or impersonation. A response from an admin route never contains another user's photo id, Drive file id or item id (test).
- Opening these contents for support needs a new decision from Ming.

**Non-goals (v1):** an admin list or role editor inside this app (roles are granted in mmlabs Identity); switching the AI provider or model from the screen; editing character descriptions or adding a third character (D59(9) fixes two); editing the price table; banning or signing out accounts (that is mmlabs Identity, not this app); deleting the mmlabs Identity account; bulk deletion; analytics dashboards beyond the counts above.

**Success metrics** (no baseline): number of releases made only to change a price, cap or switch (target 0 after F-1201); time from a deletion request to completed deletion; zero admin responses containing another user's content (test, not a metric target).

#### F-1200 · Admin role from mmlabs Identity · P1 · M4 · S · High (auth) · depends on D60
- The token verifier (`server/identity.js`) also returns whether the token's `roles` claim contains exactly `tudocuatui:admin`. Today it only checks that some `tudocuatui:` role exists, and `tudocuatui:member` is the only role defined in Identity.
- `/api/admin/*` is allowed for an admin or the owner; everyone else gets 403 as now. Owner-only routes (OQ-36) stay 403 for an admin who is not the owner.
- `GET /api/auth/me` returns `role: "owner" | "admin" | "user"`; the client shows the admin entry for owner and admin (`useIsOwner` becomes an admin check, with a separate owner check for owner-only sections).
- Owner exemptions from rate limits and quotas (D38) stay tied to `TUDO_OWNER_SUB` only; the admin role grants no exemption (OQ-37 default) and no exemption from the spend cap (D53).
- The privacy boundary of E12 applies to every admin, owner included.
- **AC:**
  - A token with `tudocuatui:admin` passes `/api/admin/*` (except owner-only routes); a token with only `tudocuatui:member` gets 403; a role string that only starts with or contains `admin` (for example `tudocuatui:admin2`, `other:admin`) does not count (tests).
  - The owner without the admin role still passes every admin route (test).
  - An admin who is not the owner gets no rate-limit or quota exemption (test).
  - Removing the role takes effect when the user's token is renewed (at most the 12 h token lifetime, D46), unless OQ-38 picks an immediate check.
- **Ming steps:** create the role `tudocuatui:admin` for the `tudocuatui` app in mmlabs Identity (org-admin) and grant it; confirm the role name appears in the access token's `roles` claim.

#### F-1201 · AI settings without a release · P1 · M4 · L (split) · High · depends on F-1200, F-1202
- **F-1201.1 Settings store and API:** one app-wide settings row (new migration, a narrow access path as in F-706 because it does not fit `owner_only`) holding the credit price per action, the monthly spend cap and the try-on switch; owner-only `GET`/`PUT`; defaults equal today's constants so the migration changes nothing. Prices and the cap are read by the reserve path, not cached longer than a short TTL fixed in the plan.
- **F-1201.2 Settings screen:** a section on the existing admin screen for prices, cap and the try-on switch, next to the existing spend view, with a confirmation that shows old and new values. Vietnamese copy in one place (R6), 390px and dark mode (R9).
- **F-1201.3 Characters screen:** lists both characters with their reference state, style version and date; generate or regenerate through the existing F-711.3 route, showing the provider cost before the tap and that old renders stay until the user redraws (OQ-22). No upload of any image (D59(9)).
- **AC:**
  - Non-admins get 403 on every new route (test).
  - A price change applies to reservations made after it; an open reservation commits or refunds at the amount it reserved (DB test).
  - `GET /api/ai/credits` shows the new prices and the try-on state within the TTL.
  - Try-on off: the render route answers a distinct error with no provider call and no reservation; the try-on screen shows an "off" state; existing renders stay viewable at 0 credits (OQ-28 default). Photo fill and suggestions are unaffected.
  - The cap cannot be set above the hard ceiling (OQ-25) or below 0. Lowering it below this month's spend turns AI off at once; nothing is refunded.
  - Prices are whole numbers within bounds fixed in the plan (for example 0 to 100); a price of 0 needs an extra confirmation, because the cap is then the only limit.
  - Every change writes an audit entry (F-1202) with old and new values.
- **Technical notes:** the D53 rule that unpriced models are refused stays in code; this screen never edits the model price table.

#### F-1202 · Admin audit log · P1 · M4 · S · High (migration) · depends on F-1200
- An append-only table of admin actions: who (the acting account's user id, so actions of different admins are told apart), when, action, target user id (if any), old and new values. No secrets, no key hints, no user content. Owner can read it in the admin screen (latest first, paged). Existing actions (key replace, grant settings, approvals, manual credits, character generate) start writing to it.
- **AC:** no admin route succeeds without its audit row in the same transaction (test); the table has no update or delete path from the app; a key change records only "replaced", never the key or hint (test).
- Retention: OQ-29.

#### F-1203 · User list for the admin · P1 · unscheduled · M (split) · security review · depends on F-1202, OQ-26, OQ-27
- **F-1203.1 API:** admin-only, paged list of accounts. With no users table (D50), an account is any user id that has rows in items, photos, locations, credit grants or renders; the plan must say how this is computed without a full scan per request. Per account: the fields under "May see" only, read through aggregate queries (counts and sums), never row contents.
- **F-1203.2 Screen:** the list with sort by last active, credits or storage; links to the existing approve and add-credit actions; account detail shows the same aggregates and the grant history.
- **Photo storage:** stored photo count against the 500 cap is available now; photo bytes are not stored (OQ-30).
- **AC:** non-admin 403; the response schema contains only the allowed fields (a test fails if an item, photo or Drive field appears); reading the list makes no Drive call (unless OQ-30 picks the Drive option); works with 0 accounts and with more than one page.

#### F-1204 · Delete a user's data (admin) · P2 · unscheduled · L (split) · High · depends on F-1202, F-1203, OQ-31 to OQ-34
- **F-1204.1 Deletion engine (shared with F-104):** removes one account's rows (items, photos, wear logs, locations, renders, AI-notice and per-user settings) and its Drive files (the user's photo folder and `app=tudo-render` files), in an order that survives a crash and can be re-run until done. Drive failures leave tagged files for the existing sweeps. What happens to credit ledger and spend rows is OQ-32.
- **F-1204.2 Admin route and screen:** admin-only (or owner-only, OQ-36), with the safeguards below.
- **Safeguards (all required):**
  - The owner's own account, the acting admin's own account and any other admin's account cannot be deleted from this screen (403 and no button).
  - Before confirming, the screen shows what will be removed (counts and render bytes) and states that it cannot be undone.
  - Typed confirmation of the account identifier, not a click; the server checks it again.
  - A grace period before the purge (OQ-31); during it the account is blocked from writing and the deletion can be cancelled.
  - Idempotent: a repeated request does nothing extra; a re-run after a crash finishes the job.
  - An audit entry when scheduled, cancelled and completed, with counts only.
  - The mmlabs Identity account is not touched; the screen says so.
- **AC:** after completion no row with that user id remains in user-data tables and no Drive file tagged with it remains, except the tagged files the sweep will remove (DB test plus a Drive mock test); deleting one account never touches another account's rows or files (test); deletion is refused while a render or upload for that account is in flight, or waits for it (the plan picks one).
- If the person signs in again later, they start as a new, empty account; welcome credits follow OQ-33.

#### Open questions — Admin console

Each has a proposed default. Ming confirmed every default on 2026-12-13 ("dùng mặc định"), recorded as D61; OQ-23 is D60.

*Before F-1201 starts*
- **OQ-23 Who is admin.** **Answered (D60, Ming 2026-12-13):** the Identity role `tudocuatui:admin`, plus the owner (`TUDO_OWNER_SUB`). Built in F-1200.
- **OQ-36 Owner-only actions.** **Answered (D61, Ming 2026-12-13: default).** An admin who is not the owner could change keys, prices, the cap and delete accounts. Default: replacing or deleting AI provider keys (F-706.3) and raising the spend cap stay owner-only; every other admin action is open to admins. Alternative: all admin actions open to every admin.
- **OQ-37 Exemptions.** **Answered (D61, Ming 2026-12-13: default).** Default: rate-limit and quota exemptions (D38) stay with `TUDO_OWNER_SUB` only, not the admin role.
- **OQ-38 Revoking the role.** **Answered (D61, Ming 2026-12-13: default).** The role travels in the token, so a removed role still works until the token is renewed (up to 12 h, D46). Default: accept this delay for v1; to cut someone off at once, Ming also removes their `tudocuatui:` membership in Identity and waits for renewal, or changes `TUDO_OWNER_SUB` if it is the owner. Alternative: an immediate server-side check against Identity on each admin request (needs an Identity admin API and a service credential).
- **OQ-24 Provider and model from the screen.** **Answered (D61, Ming 2026-12-13: default).** The request says "provider". Keys per provider already exist (F-706.3). Switching the provider or model changes data flow and the AI notice wording (D54, D59(7)). Default: not in v1; a provider or model change stays a decision plus a release.
- **OQ-25 Spend cap edits.** **Answered (D61, Ming 2026-12-13: default).** D53 fixes $20/month. Default: the owner may set any value from $0 to a hard ceiling of $20 held in server config; raising the ceiling needs a new decision and a matching provider-console cap (Ming step). The console cap stays the outer limit.
- **OQ-28 Try-on switched off.** **Answered (D61, Ming 2026-12-13: default).** Default: existing renders stay viewable at 0 credits, only new draws are blocked, and the switch covers try-on only (not photo fill or suggestions). Alternative: hide try-on entirely.
- **OQ-35 Price changes and user trust.** **Answered (D61, Ming 2026-12-13: default).** A higher render price applies on the user's next tap. Default: no notice beyond the cost already shown before every tap (F-711.6), and no price above 100 credits without a new decision.

*Before F-1203 starts*
- **OQ-26 Privacy boundary.** **Answered (D61, Ming 2026-12-13: default).** Default: the "May see / May not see" list in the E12 overview, with no photo or render contents, no item details and no impersonation.
- **OQ-27 Account identifier.** **Answered (D61, Ming 2026-12-13: default).** There is no users table (D50), so today the admin sees only the user id (as in the approval list). Options: (a) id only; (b) store the email (and last sign-in date) from the token on sign-in in a new table, which adds personal data and amends D50; (c) look it up from mmlabs Identity on demand, which needs an Identity admin API and a service credential. Default: (b), because the approval list and typed delete confirmation are error-prone with ids only. Needs Ming because it amends D50.
- **OQ-30 Photo bytes.** **Answered (D61, Ming 2026-12-13: default).** `item_photos` has no size column. Options: (a) show photo count against the 500 cap only; (b) record the byte size on new uploads and backfill from Drive once; (c) ask Drive each time. Default: (a) for v1, (b) later if storage cost matters.

*Before F-1204 starts*
- **OQ-31 Grace period.** **Answered (D61, Ming 2026-12-13: default).** Default: 7 days between scheduling and purge, cancellable by the owner; the account cannot write during it. Alternative: immediate purge after typed confirmation (simpler, no undo).
- **OQ-32 Credit ledger and spend rows.** **Answered (D61, Ming 2026-12-13: default).** Default: the user's credit balance and grants are deleted; app-wide spend meter rows are kept without the user id, so monthly cost totals stay correct.
- **OQ-33 Re-joining after deletion.** **Answered (D61, Ming 2026-12-13: default).** A deleted person who signs in again is a new account. Default: the welcome grant needs admin approval again (D53 rule for new accounts), so delete-and-rejoin cannot farm credits.
- **OQ-34 Who asks for deletion.** **Answered (D61, Ming 2026-12-13: default).** Default: admin deletion is for a person's own request (by message to Ming) or an abandoned account; the user's self-service delete is F-104, which shares the F-1204.1 engine and should ship first or together. Ming decides whether F-104 is scheduled.
- **OQ-29 Audit log retention.** **Answered (D61, Ming 2026-12-13: default).** Default: kept indefinitely (small table); entries about a deleted account keep only the user id and counts.

---

## 5. Dependency summary

```
F-001 → F-002, F-006, F-007
F-004 → (recommended before) F-201, F-205, F-601, F-603, F-802
F-005 → tests for F-401, F-601, F-701
F-301 → F-302
F-603 + F-701 → F-703
F-701 → F-702, F-704
F-801 → F-802 → F-803
D52, D53 → F-706.1, F-706.2, F-706.3 → F-706.4 + F-706.7 (same release) → F-706.8 (Ming confirms)
F-706.1 → F-706.5 → F-706.6; F-706.3 → F-706.6
BUG-012, BUG-013 → F-707.1 → F-707.2 → F-707.3 → F-707.4 (F-707 can run in parallel with F-706)
F-705 (DONE 2026-12-11) → F-708, F-709 retired; F-710 deferred
Decision replacing D58 (M-57) + F-706.4 + F-707.4 → F-711.1, F-711.2, F-711.3 → F-711.4 → F-711.5 → F-711.6
OQ-18 = crop/blur → F-711.7 → F-711.6
D62 → F-712.1 → F-712.2 → F-712.3 (Ming M-69 before the Claude release)
Ming verifies OpenAI terms + sets console cap + confirms price → OpenAI shared key set (first real render)
D60 + Ming creates the Identity role → F-1200 → F-1202 → F-1201.1 → F-1201.2; F-1200 + F-711.3 → F-1201.3
OQ-26, OQ-27 + F-1202 → F-1203.1 → F-1203.2
OQ-31 to OQ-34 + F-1203 → F-1204.1 (shared with F-104) → F-1204.2
```

## 6. Suggested order inside M1
1. F-001, F-003, F-005 (in parallel)
2. F-002, F-007, F-004 (split into 3 tickets)
3. F-401, F-201, F-202, F-1002
4. F-604, F-602, F-601, F-603
5. F-101, F-006

## 7. Conventions
- Branch: `feat/F-601-csv-import`, `fix/F-202-heic-upload`.
- One PR per ticket. The PR title starts with the feature ID.
- Every DB change is a new file in `supabase/migrations/`, with RLS in the same migration; never edit an applied migration.
- UI copy is in Vietnamese and kept in one place per feature (no scattered string literals once F-004 is done).
- **Definition of Done:**
  - typecheck, format, build and tests pass in CI
  - acceptance criteria met
  - works on mobile at 390px and in dark mode
  - no data left in another user's scope
  - README or docs updated if setup changed

## 8. Ticket template

```md
### [F-xxx] <short imperative title>
**Epic:** E? — <name> · **Milestone:** M? · **Priority:** P? · **Size:** S/M/L
**Depends on:** F-xxx, … (or none)

**Goal**
<one or two sentences: user value>

**Scope**
- …

**Out of scope**
- …

**Acceptance criteria**
- [ ] …

**Technical notes**
- Files: `src/...`, `supabase/migrations/...`
- Risks / open questions: …

**Test plan**
- Unit: …
- Manual: …
```