Status: READY

# Plan — T-034: Give the admin console its own /admin page

## Scope summary
- `docs/feature-list.md` E12 (D60, D61): who sees the admin entry (owner or `tudocuatui:admin`) and the sections that
  already exist. E12 does not say modal or page; ticket.md records Ming's 2026-12-14 request ("tạo route qua page
  admin riêng"). No conflict with the feature list or `work/decisions.md`; no new decision needed.
- Ticket scope (quoted): "New client path `/admin` showing the existing admin sections (today in `AdminModal`) as a
  full page"; "The header gear button navigates to `/admin` instead of opening the modal"; "A 'back to wardrobe'
  control"; "Browser back/forward and a direct load or reload of `/admin` work"; "A signed-in account whose role is
  `user` sees a 'no permission' message with a link back, never the sections"; "Routing with the History API only
  (`pushState` / `popstate`); no router library".
- Out of scope (quoted): any change in `server/**`; new admin features or changes to section content, API calls or
  owner-only rules (OQ-36); sub-routes per section.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Gear click changes URL to `/admin`, shows admin sections as a page, wardrobe not shown underneath | `App.test.tsx › admin page › gear navigates to /admin and hides the wardrobe` (assert `location.pathname === "/admin"`, `.wardrobe-panel` absent, a section `aria-labelledby=admin-spend-title` present) |
| 2 | Direct load/reload of `/admin` as owner or admin shows the page after sign-in | `App.test.tsx › admin page › direct load of /admin as admin and as owner` (`history.replaceState(null,"","/admin")` before render; `QUẢN TRỊ VIÊN` / `CHỦ SỞ HỮU` eyebrow found) |
| 3 | Back from `/admin` returns to `/`; forward returns to `/admin` | `App.test.tsx › admin page › popstate back and forward` (`history.back()`/`forward()` or `window.history.pushState` + `dispatchEvent(new PopStateEvent("popstate"))`; assert page swaps) |
| 4 | `user` on `/admin` sees no-permission message + link to `/`; no admin data call | `App.test.tsx › admin page › a user sees no permission and no admin data call` (fetch stub: only `/api/auth/me` among `/api/admin*` / `/api/ai/admin*` URLs; `NO_PERMISSION` text and `a[href="/"]` present; no `section[aria-labelledby]`) |
| 5 | "Back to wardrobe" control goes to `/` | `App.test.tsx › admin page › back control returns to /` (click; pathname `/`, wardrobe shown) |
| 6 | Owner-only sections only for owner (same rule as modal) | Existing `AdminPage.test.tsx › a non-owner admin sees keys and Test but no Set/Replace...` stays green with `isOwner` prop unchanged; page passes `isOwner` and `canEditKeys={isOwner}` as before |
| 7 | 390px and dark mode (R9); Vietnamese copy in `copy.ts` (R6) | One-off Playwright check at 390px, light and dark, recorded in `impl-log.md`; reviewer greps that new strings live only in `src/features/admin/copy.ts` |
| 8 | (guard, from technical notes) role pending shows loading, not "no permission"; `/verify-email` and `/reset-password` unaffected | `useAdminRole.test.tsx › ready is false until me() settles`; `appPaths.test.ts`; existing `tokenPages`/`boot` tests stay green |

## Ming verification after merge
- Open `https://<host>/admin` on the real deployment as owner and as a plain user, and use back/forward on a phone.
  Static fallback to `index.html` is already in `server/static.js` (not changed here).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/shared/appPaths.ts` (new) | `ADMIN_PATH = "/admin"`, `isAdminPath(pathname)` (exact or one trailing `/`, case-sensitive, same rule as `tokenPageOf`) | Pure path helper, unit-testable | No |
| `src/shared/appPaths.test.ts` (new) | Tests for `isAdminPath` | R8 | No |
| `src/lib/useAppPath.ts` (new) | `useAppPath()` returns `{ pathname, navigate(path) }`: state from `location.pathname`, `navigate` does `history.pushState` then updates state (no-op if same path), `popstate` listener updates state | History API only, no router lib | No |
| `src/features/admin/AdminModal.tsx` → `src/features/admin/AdminPage.tsx` (rename via git mv) | Drop `Modal`; render a full-page layout: top bar with "back to wardrobe" link/button (`<a href="/">` with click handler calling `onBack`, so it works in a new tab), eyebrow + title, then the same `admin-body` sections in the same order. Props: `client`, `isOwner`, `onBack` | Page instead of modal; section list and props unchanged | No |
| `src/features/admin/useAdminRole.ts` | Return also `ready: boolean` (false until `me()` settles; on rejection `ready=true`, `canAdmin=false`, fails closed) | Distinguish loading from `user` | No |
| `src/features/admin/useAdminRole.test.tsx` | Add `ready` cases; keep existing | R8 | No |
| `src/features/admin/AdminModal.test.tsx` | Update import to `AdminPage` and render props (`onBack`); keep describe names/tests otherwise (do not rename file, to keep the diff small) | Component renamed | No |
| `src/features/admin/copy.ts` | Add `back: "Về tủ đồ"`, `noPermission: { title, body, link }` (Vietnamese); `close` removed only if unused after the change (grep first) | R6 | No |
| `src/features/layout/Header.tsx` | No code change expected: `onAdmin` is already a callback and the label `ADMIN_COPY.open` stays. Listed only to confirm; touch only if a link semantic is wanted | Ticket names it | No |
| `src/App.tsx` | Hotspot. Replace `adminOpen` state with `useAppPath()`; gear `onAdmin={canAdmin ? () => navigate(ADMIN_PATH) : undefined}`. When `isAdminPath(pathname)`: if `!ready` show `COPY.loading`; if `ready && !canAdmin` show no-permission block with link `/`; if `canAdmin` render `<AdminPage client={aiAdmin} isOwner={isOwner} onBack={() => navigate("/")} />`; in all three cases do not render Header/Hero/grid/wardrobe modals. Remove the `AdminModal` import and block (lines 19, 79, 155, 344-346) | The route itself | No |
| `src/App.test.tsx` | Replace the two "opens the admin modal" tests (lines 150-163) with page tests per the table; reset `history` to `/` in `afterEach` | R8 | No |
| `src/index.css` | Small `.admin-page` rules (max width, padding, top bar, dark-mode via existing CSS vars); reuse `.admin-body` (line 3275) | R9 | No |

No file matches a High path.

## Data model / migration
None.

## API contract
None. Admin sections keep their existing calls; `/admin` adds no endpoint. No `server/**` change.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `src/shared/appPaths.test.ts › isAdminPath` | `/admin` true, `/admin/` true, `/Admin`, `/admin/keys`, `/adminx`, `/`, `/verify-email`, `/reset-password` false |
| `src/features/admin/useAdminRole.test.tsx › ready is false until me() settles` | Loading vs resolved |
| same › `me() rejection: ready true, canAdmin false` | Fail closed |
| `src/App.test.tsx › admin page › gear navigates to /admin and hides the wardrobe` | AC 1 |
| `src/App.test.tsx › admin page › direct load of /admin as admin and as owner` | AC 2, AC 6 (eyebrow per role) |
| `src/App.test.tsx › admin page › popstate back and forward` | AC 3 |
| `src/App.test.tsx › admin page › a user sees no permission and no admin data call` | AC 4 |
| `src/App.test.tsx › admin page › loading role shows loading, not no-permission` | AC 8 (deferred `me()`) |
| `src/App.test.tsx › admin page › back control returns to /` | AC 5 |
| `src/features/admin/AdminModal.test.tsx` (existing, retargeted to `AdminPage`) | AC 6 and all section behaviour unchanged |

## Approach
1. Add `appPaths.ts` + test (pure logic first).
2. Add `ready` to `useAdminRole` + tests.
3. Add `useAppPath` hook (`pushState`, `popstate`, same-path no-op).
4. `git mv` `AdminModal.tsx` to `AdminPage.tsx`; swap `Modal` for page layout and `onBack`; add copy; CSS.
5. Wire `App.tsx`: path state, gear navigates, three admin states, wardrobe hidden on `/admin`. Hooks stay at the top of `App` so hook order never changes between routes.
6. Update tests; run checks (`pnpm typecheck`, `pnpm format:check`, `pnpm test`, `pnpm build`).
7. One-off Playwright run at 390px, light and dark, against `pnpm dev`; record in `impl-log.md`.
Rules: R1 (no new fetch in components; role still from `aiAdmin.me()` via the existing hook), R6 (copy in `copy.ts`), R9 (390px + dark), R7 (no section or API changes). Token pages stay handled before the auth gate; `/admin` is handled only inside `App`, after sign-in.

## Specialist input used
None (fast lane, no consult files).

## Assumptions
- `me()` is the role check, not "admin data": it is allowed on `/admin` for a `user`; AC 4 only forbids reading/writing admin data (spend, keys, pending, credits, audit...).
- `useWardrobe` still loads the wardrobe while `/admin` is shown (App's hooks stay mounted); not changed, to keep the diff small.
- `me()` network failure on `/admin` shows the no-permission message (fails closed, server still enforces access). Not a new error UI.
- Unauthenticated load of `/admin` shows the sign-in gate, and after sign-in `/admin` is kept because the path is not changed by the gate. If `AuthRoot` rewrites the URL on sign-in, the implementer records it and falls back to the follow-ups list.
- Hotspot: `src/App.tsx` is also edited by other UI tickets; expect a rebase. The `Header.tsx` and `index.css` are shared with UI tickets too.
- Any leftover `Modal` close copy (`ADMIN_COPY.close`) is removed only if grep shows it unused.

## Blocking questions
None.

## Split proposal
None. Estimated under 300 changed lines.
