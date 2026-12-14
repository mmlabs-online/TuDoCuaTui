## Attempt 1 — 2026-12-14

### Files touched
| File | Required because |
|---|---|
| src/shared/appPaths.ts (new) | `ADMIN_PATH`, `isAdminPath` |
| src/shared/appPaths.test.ts (new) | R8 |
| src/lib/useAppPath.ts (new) | pushState/popstate path hook, same-path no-op |
| src/features/admin/AdminModal.tsx -> AdminPage.tsx (git mv) | page layout, `onBack`, back link `<a href="/">` |
| src/features/admin/useAdminRole.ts (+ test) | `ready` flag; rejection fails closed with ready=true |
| src/features/admin/AdminModal.test.tsx | retargeted to `AdminPage` / `onBack` |
| src/features/admin/copy.ts | `back`, `noPermission`; `close` removed (grep: unused) |
| src/App.tsx | `useAppPath`, gear navigates, three admin states, wardrobe not rendered on /admin (early return after all hooks) |
| src/App.test.tsx | replaced modal tests with "admin page" tests; reset history to "/" in the top-level afterEach |
| src/index.css | `.admin-page*` rules |

### Tests added / changed
- appPaths.test.ts › isAdminPath
- useAdminRole.test.tsx › ready is false until me() settles; me() rejection: ready true, canAdmin false (existing cases updated for `ready`)
- App.test.tsx › admin page › gear navigates..., direct load as admin and owner, popstate back and forward, a user sees no permission and no admin data call, loading role shows loading, back control returns to /

### Checks (actual output summary)
- typecheck: `tsc --noEmit && tsc -p tsconfig.server.json` clean
- format:check: All matched files use the correct format.
- test: Test Files 194 passed | 26 skipped; Tests 2817 passed | 451 skipped (one earlier run had a flaky OutfitsModal try-on test failure, unrelated; passes alone and on rerun)
- build: built OK
- Playwright (one-off, vite dev, mocked /healthz and /api, 390x844, light and dark, owner, direct load of /admin): page renders, no horizontal overflow (0px), URL stays /admin, back link goes to / and shows the wardrobe. Dark uses the existing CSS vars. Screenshots in scratchpad (admin-light.png, admin-dark.png).

### Out-of-plan files
None. Header.tsx unchanged. Assumption check: not tested against real AuthRoot sign-in redirect (path is not touched by the gate in code read; not run end to end).

### Follow-ups (noticed, not done)
- `useWardrobe` still loads while /admin is shown (as the plan assumed).
- Page title `h1` renders at body-like size in the screenshot (global h1 style); cosmetic, left alone.

### Scope self-check
- Could the diff be smaller? no
- Diff size: about +183 / -75 tracked, plus 3 new small files
