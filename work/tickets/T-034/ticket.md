# T-034: Give the admin console its own /admin page

| Field | Value |
|---|---|
| State | IN_PROGRESS |
| Priority | P2 |
| Size | S |
| Areas | ui, ux |
| Gate | none |
| Depends on | F-1201.2 |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-14 |
| Claimed by | claude@2026-12-14T01:16:00Z |
| PR | — |

## Goal
Admins open the admin console as a full page at `/admin` instead of a modal, so it can be bookmarked, opened in its
own tab and navigated with the browser's back/forward buttons.

## Scope reference
`docs/feature-list.md` E12 — Admin console (D60, D61): who sees the admin entry (owner or `tudocuatui:admin`), the
sections that already exist. E12 does not say modal or page; Ming asked for a separate route on 2026-12-14 (chat:
"tạo route qua page admin riêng"). No new decision needed unless the planner finds a conflict.

## Scope
- New client path `/admin` showing the existing admin sections (today in `AdminModal`) as a full page.
- The header gear button ("Quản trị AI") navigates to `/admin` instead of opening the modal.
- A "back to wardrobe" control on the page that returns to `/`.
- Browser back/forward and a direct load or reload of `/admin` work.
- A signed-in account whose role is `user` sees a "no permission" message with a link back, never the sections.
- Routing with the History API only (`pushState` / `popstate`); no router library (no new dependency).

## Out of scope
- Any change in `server/**` (the static server already serves `index.html` for unknown paths, `server/static.js`).
- New admin features or changes to section content, API calls or owner-only rules (OQ-36).
- Sub-routes per section (`/admin/keys`…).

## Acceptance criteria
- [ ] Clicking the gear button in the header changes the URL to `/admin` and shows the admin sections as a page; the
      wardrobe screen is not shown underneath.
- [ ] Loading `/admin` directly (or reloading it) as owner or admin shows the admin page after sign-in.
- [ ] Browser back from `/admin` returns to the wardrobe at `/`; forward returns to `/admin`.
- [ ] A signed-in `user` on `/admin` sees the "no permission" message and a link to `/`; no admin API call that
      reads or writes admin data is made.
- [ ] The page's "back to wardrobe" control goes to `/`.
- [ ] Owner-only sections still show only for the owner (same rule as the modal today).
- [ ] Works at a 390px viewport and in dark mode (R9); new copy is Vietnamese and lives in `src/features/admin/copy.ts` (R6).

## Technical notes
- Files: `src/App.tsx` (hotspot: also edited by other UI tickets), `src/features/admin/AdminModal.tsx` (turn into or
  wrap as a page), `src/features/layout/Header.tsx`, `src/features/admin/copy.ts`, maybe a small path helper next to
  `src/shared/tokenPages.ts`.
- `/verify-email` and `/reset-password` are handled before the auth gate (`AuthRoot`, `boot.ts`); `/admin` must be
  handled after sign-in, inside the app, and must not disturb those token pages.
- `useAdminRole` fails closed and resolves after one `me()` call: while it is pending, show a loading state, not the
  "no permission" message.
- Risks: role is loading vs. `user` flashing the wrong state; leaving the modal path half alive.

## Test plan
- Unit: path helper (`/admin`, `/admin/`, other paths); App/AdminPage tests for gear → `/admin`, popstate back/forward,
  direct load as admin, `user` sees no-permission and no admin data calls, owner-only section visibility.
- Manual: one-off Playwright check at 390px in light and dark mode, recorded in impl-log.

## Notes / answers from Ming

## Handoff
