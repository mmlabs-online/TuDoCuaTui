# Implementation log — F-1001

## Attempt 1 — 2026-12-29

### Files touched
| File | Required because |
|---|---|
| `package.json`, `pnpm-lock.yaml` | `vite-plugin-pwa` `^2.0.0` (dev). No other direct dependency; no package left the lockfile's `packages` section, and Vite stays 8.0.5 |
| `vite.config.ts` | `VitePWA` options; `preview` on `port + 1` |
| `src/shared/appPaths.ts`, `appPaths.test.ts` | `SHELL_NAVIGATIONS` (AC 4, 5) |
| `public/manifest.webmanifest`, `public/icons/*.png`, `public/favicon.png`, `public/.gitattributes`, `docs/brand/app-icon.svg` | Manifest, icons, LFS exemption, icon source |
| `index.html`, `src/test/indexHtml.test.ts` | Head tags and `#update` container |
| `src/test/pwaAssets.test.ts` | Manifest and PNG tests |
| `src/lib/theme.ts`, `theme.test.ts`, `src/App.tsx` | Theme colour follows the app's switch |
| `src/lib/appUpdate.ts`, `appUpdate.test.ts` | Register, detect and apply an update |
| `src/features/layout/UpdateNotice.tsx`, `UpdateNotice.test.tsx`, `copy.ts`, `src/index.css`, `src/main.tsx` | The notice |
| `server/static.js`, `static.test.ts` | `no-cache` and real 404s for PWA files |
| `scripts/check-image.sh` | "pwa" smoke section |
| `README.md`, `work/ming-todo.md` | Rollback/removal recipe, preview port; M-87 |

### Tests added / changed
- `server/static.test.ts` › `/sw.js` and `/manifest.webmanifest` type and `no-cache`; missing sw, manifest, icon give 404
- `src/shared/appPaths.test.ts` › `SHELL_NAVIGATIONS` allows and rejects
- `src/test/pwaAssets.test.ts` (new) › install fields; icons and sizes; apple-touch-icon and favicon; theme colours
- `src/test/indexHtml.test.ts` › new head tags, `#update`
- `src/lib/theme.test.ts` (new) › `applyTheme`, `applySavedTheme`
- `src/lib/appUpdate.test.ts` (new) › first install, waiting/installing/found, no reload without `apply()`, apply paths, visibility, failures, no support
- `src/features/layout/UpdateNotice.test.tsx` (new) › copy and both buttons

### The three unproven Workbox behaviours (build output, then browser)
- **Single file:** yes. `dist/` has `sw.js` (15,263 bytes), no `workbox-*.js`, no `.map`, no `importScripts`.
- **`SKIP_WAITING` handler:** yes, `self.addEventListener("message",t=>{t.data&&"SKIP_WAITING"===t.data.type&&self.skipWaiting()})`.
  It is the only `skipWaiting`; there is no `clientsClaim`. P4 proves it works.
- **Path plus query:** yes, the generated route tests `t.pathname+t.search` against `allowlist:[/^\/(admin\/?)?(\?|$)/]`
  and only for `request.mode === "navigate"`. P3 proves it.
- Precache: 5 entries (516.59 KiB): `index.html`, the index JS and CSS, `AuthRoot` chunk, photo worker. No size warning.
  No runtime caching route and no `version.txt`.
- Note for review: besides the navigation route, Workbox's precache route serves exact precached URLs, including `/` through
  its `index.html` directory index. No token or API path maps to a precached file (P3).

### Browser checks (production build, Node server, Playwright; scripts in the session scratchpad `f1001/`)
- **P1:** worker `activated`, scope `/`; `Page.getInstallabilityErrors` = `[]`; `Page.getAppManifest` errors = `[]`; no
  console errors or warnings.
- **P2:** on the second load `/`, the CSS, the index JS and the `AuthRoot` chunk came from the worker; `/healthz` did not.
  With the server stopped, the reload came from the worker and showed "Không kết nối được máy chủ" / "Thử lại" only.
- **P3:** `/verify-email`, `/reset-password/`, `/verify-email?x=1`: not from the worker, `Referrer-Policy: no-referrer`.
  `/healthz`, `/version.txt`: not from the worker. `/admin`, `/?x=1`: from the worker.
- **P4:** two tabs on build A with text typed on the sign-in screen. After build B was served and the visibility event
  fired, both showed the notice, kept their text and did not reload. "Tải lại" in tab 1 moved only tab 1 to B; tab 2 kept
  its text and notice; its own button then moved it to B.
- **P5:** from build A to a temporary `selfDestroying` build without the watcher (built from a scratch copy of the repo;
  nothing committed). One manual reload gave one automatic reload, then registrations 0, caches `[]`, not controlled, on
  the new script. A further reload gave no loop.
- **P6:** 390x844 and 1280x800, light and dark. Real build, but the waiting worker, Identity and `/api` were faked (service
  workers blocked), and the toast was injected with the `.toast` class. Notice sits above the toast (bottom 768 vs toast
  top 787 at 390px), buttons 44px, no horizontal scroll, `#update` hidden with the item modal open, "Để sau" removes it,
  shown on the unavailable screen. `theme-color` was `#f6f1e7` light and `#14201b` dark.
- api.mmlabs.online is not reachable from this session, so no real sign-in was exercised.

### Image check (no Docker daemon here)
- `bash -n scripts/check-image.sh`: ok. The image check itself was **not** run.
- The new `node -e` body, extracted from the script and run against the local Node server on port 3000: good build exit 0;
  an LFS pointer text as `icon-192.png`, a missing `sw.js` and a missing `apple-touch-icon.png` each exit 1 with `::error::`.
- Only the CI `image` job can prove the files are in the image, the `docker exec` quoting, and that PNGs survive checkout.

### Git blobs
- `git check-attr filter` on the icons: `unset`. `git cat-file blob` of all four staged PNGs starts `89 50 4e 47 0d 0a 1a 0a`
  (2,587 / 5,212 / 5,602 / 18,384 bytes): real images, not LFS pointers.

### Checks (actual output summary)
- typecheck: `tsc --noEmit && tsc -p tsconfig.server.json`, exit 0
- format:check: "All matched files use the correct format." (522 files)
- test: `Test Files  243 passed (243)`, `Tests  3633 passed (3633)`, with `TEST_DATABASE_URL` on a throwaway Postgres 16
  cluster under `/tmp` (scram-sha-256), stopped and removed afterwards
- build: built; `PWA v2.0.0 mode generateSW precache 5 entries (516.59 KiB) files generated dist/sw.js`

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- After the new worker activates, a tab still on the old version loses the old precached chunks, and the server no longer
  has them either; a chunk it has not loaded yet (photo worker) would fail there until reload. A deploy without a worker
  has the same effect today.
- The follow-ups already listed in `plan.md` stand.

### Scope self-check
- Could the diff be smaller? no
- Diff size (without lockfile and work/tickets): 29 files changed, 617 insertions(+), 10 deletions(-); about half are tests

## Attempt 2 — 2026-12-29 (rework)

### Files touched
| File | Required because |
|---|---|
| `scripts/check-image.sh` | Review Issue 1: the "pwa" section accepts the `selfDestroying` removal worker; an ordinary `sw.js` must still precache `index.html`, and neither may name `version.txt` |
| `README.md` | Review Issue 2: the removal release can put a one-time token back in the address bar of an open verify or reset page |

### Tests added / changed
- None. The change is a shell check and documentation; proven by the runs below. No app code changed.

### Image check body against the local Node server
Scratch copies of the tracked files outside the repo (`node_modules` linked, no `dist/` before building). The removal copy
has `selfDestroying: true` and no `watchForUpdate` block in `main.tsx`, as README says. The `node -e` body was extracted
from the committed script (28 lines, no single quotes) and run against each copy's `server/index.js` on port 3000.

```
== normal
exit=0
== sd                      (selfDestroying build, sw.js 608 bytes)
exit=0
== nosw                    (normal build, dist/sw.js removed)
::error::pwa: /sw.js is 404 text/plain; charset=utf-8 null
exit=1
== neither                 (normal sw.js with index.html renamed to x.html)
::error::pwa: /sw.js must precache index.html (or remove itself) and not version.txt
exit=1
```

- `self.registration.unregister()` occurs 0 times in the normal `sw.js` and once in the removal one.
- Docker is not available here: the script as a whole was not run; the CI `image` job proves that.

### Checks (actual output summary)
- format:check: "All matched files use the correct format." (522 files)
- typecheck: exit 0
- build: `precache 5 entries (516.59 KiB)`, `files generated dist/sw.js`; `dist/` is a normal build
- `bash -n scripts/check-image.sh`: exit 0
- test: `Test Files  214 passed | 29 skipped (243)`, `Tests  3111 passed | 522 skipped (3633)`. No `TEST_DATABASE_URL`, so
  the DB suite was skipped; not needed, as no app or server code changed.

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- A build that fails while `selfDestroying: true` is set reports `ENOENT ... dist/sw.js` from the plugin's close hook and
  hides the real error.

### Scope self-check
- Could the diff be smaller? no. `vite.config.ts` is unchanged. The review's optional notes were left alone.
