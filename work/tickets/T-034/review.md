## Attempt 1 — 2026-12-14
Verdict: PASS

### Checks (run by reviewer)
- `pnpm typecheck` — exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json` clean).
- `pnpm format:check` — exit 0, "All matched files use the correct format."
- `pnpm test` — exit 0, "Tests 2817 passed | 451 skipped (3268)"; no failures on the reviewer's full run, OutfitsModal included. Matches impl-log.
- `pnpm build` — exit 0, "built in 383ms".

Flaky OutfitsModal try-on test in the implementer's first run: not related to this diff. `src/features/outfits/` and
`OutfitsModal.test.tsx` import nothing that changed here (no admin, `useAppPath`, `appPaths` or `App` imports), and
Vitest gives each file its own jsdom, so the `history.replaceState` resets in `App.test.tsx` cannot reach it. It
passed on the reviewer's full run. If it shows up again, treat it as a separate timing issue in the try-on tests.

### Acceptance criteria
- [x] Gear changes URL to `/admin`, page shown, no wardrobe underneath. Evidence: `App.test.tsx › admin page › gear navigates to /admin and hides the wardrobe` (pathname `/admin`, `.wardrobe-panel` absent, spend section present); `src/App.tsx:147-172` returns early, so Header, grid and wardrobe modals are not rendered.
- [x] Direct load or reload of `/admin` as admin or owner. Evidence: `App.test.tsx › direct load of /admin as admin and as owner`. Sign-in path: `AuthRoot.tsx:31,37` replaces the URL only on the verify/reset token flows, so the sign-in gate keeps `/admin`. This is from reading the code; there is no end-to-end run (impl-log says so). Ming checks it on the deployment.
- [x] Back goes to `/`, forward goes to `/admin`. Evidence: `App.test.tsx › popstate back and forward`; `src/lib/useAppPath.ts` listens for `popstate`.
- [x] A `user` sees no-permission and a link to `/`, with no admin data call. Evidence: `App.test.tsx › a user sees no permission and no admin data call` (no `/api/admin*` or `/api/ai/admin*` URL; `a[href="/"]` present; no sections). `AdminPage` is not mounted for a `user`, so the section loaders never run.
- [x] The "back to wardrobe" control goes to `/`. Evidence: `App.test.tsx › back control returns to /`. `AdminPage.tsx` lets modifier and middle clicks through, so open-in-new-tab works.
- [x] Owner-only sections still show only for the owner. Evidence: the `AdminModal.test.tsx` suite (retargeted to `AdminPage`) is green; `AdminPage` still passes `isOwner` / `canEditKeys={isOwner}` and the section list is unchanged.
- [x] 390px and dark mode (R9); copy in `copy.ts` (R6). Evidence: the reviewer looked at the implementer's Playwright screenshots (`admin-light.png`, `admin-dark.png`, 390px wide). Both render with no overflow and the dark theme applies. New strings (`back`, `noPermission.*`) are in `src/features/admin/copy.ts`.
- [x] Guard: a pending role shows loading, not no-permission; token pages not affected. Evidence: `useAdminRole.test.tsx › ready is false until me() settles` and `› me() rejection: ready true, canAdmin false`; `App.test.tsx › loading role shows loading, not no-permission`; `appPaths.test.ts` rejects `/verify-email` and `/reset-password`; the existing token page and boot tests pass.

Ming verification after merge (carry to PR): open `https://<host>/admin` on the real deployment as owner and as a plain user, and try back/forward on a phone.

### Issues
None.

### Rules (CLAUDE.md)
No violations found. R1: no new data `fetch` in components; the role still comes from `aiAdmin.me()`. R6: copy is in `copy.ts`. R7: every changed `src/` file is in the plan's file list, and `Header.tsx` is unchanged as planned. R8: new pure logic (`isAdminPath`, `ready`) has unit tests. No High path was touched.

### Blockers from review agents
None.

### Nits (do not block)
- `src/features/admin/AdminPage.tsx`: the `←` arrow before `COPY.back` is a literal in the component. It could live in `copy.ts` or be an `Icon`.
- The page `h1` renders at about body size (visible in the screenshots; the impl-log already notes it). A `.admin-page-head h1` font size would fix it.
- The no-permission block in `src/App.tsx:155-169` is inline in `App`. A small `AdminNoPermission` component next to `AdminPage` would keep `App.tsx`, a hotspot, leaner.
- The branch diff includes `work/backlog.md`, from orchestrator commits `f575483` and `50725a0` (the board changes only on `main`, D16). This is not implementer work. Check it is reconciled when the PR is made.

### Follow-ups (out of scope)
- `useWardrobe` still loads the wardrobe while `/admin` is shown (assumption in the plan).
- An end-to-end check that an unauthenticated load of `/admin` comes back to `/admin` after the real sign-in.
