Status: READY

# Plan — F-1001: Installable PWA

## Scope summary
`docs/feature-list.md` E10, F-1001:
> - Manifest, icons and a service worker (`vite-plugin-pwa`); app-shell caching.
> - Splash screen and theme colour match the design.
> - **AC:** Lighthouse PWA "installable" passes; installs on iOS Safari and Android Chrome.

`work/decisions.md`:
- D44: "when the server is unreachable it shows an error, never demo data."
- D36: "The `/verify-email` page clears `#token` from the URL at once, then shows a 'Xác minh email' button".

Out of scope: offline data and API/photo caching (F-1003), push, an in-app install button.

### For Ming: what approving this plan means
1. **Icon.** The app's shirt mark (cream on orange, from the header) becomes the app icon. It replaces the current tab
   icon, which is a generic white loop on dark and appears nowhere else in the app (A1).
2. **Updates.** A new release shows a "Có bản mới" notice with "Tải lại" and "Để sau". Nothing reloads by itself (A2).
3. **The first PWA release cannot be undone by an image rollback alone.** Phones and browsers that already have the
   service worker keep opening the cached new shell, because the old image has no valid `/sw.js` to replace it. Recovery
   is a new release that removes the worker (see Recovery). That release reloads open tabs by itself, so unsaved input
   in them is lost.
4. **iOS splash.** iOS shows its own plain launch screen, not an app-coloured splash. Android shows the cream background
   and the icon, also when the app is in dark mode (A3, A4).
5. **After release** Ming checks Cloudflare headers and both phones (see Ming verification).

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Valid manifest, icons, active service worker; no Chrome installability errors | `src/test/pwaAssets.test.ts`; Playwright check P1 (CDP `Page.getInstallabilityErrors` is empty, `Page.getAppManifest` has no errors) |
| 2 | Installs from Android Chrome and iOS Safari, opens standalone | Ming, after release. Reviewer checks only the tags and manifest fields (`indexHtml.test.ts`, `pwaAssets.test.ts`) |
| 3 | Icon, theme colour and splash background match the design | `pwaAssets.test.ts` (manifest, meta and `THEME_COLORS` agree), `theme.test.ts`; view the PNGs next to `.brand-icon`; compare the colours with `--bg` at `src/index.css:1386` and `:1403` |
| 4 | Shell loads from cache on the second visit; no server → existing "server unavailable" screen | P2: the second load has `response.fromServiceWorker()` for the document and assets; stop the server, reload, "Không kết nối được máy chủ" with "Thử lại" shows and no item data |
| 5 | Worker never handles `/api/**`, `/healthz`, `/readyz`, `/version.txt` or token-page navigations | `appPaths.test.ts`; built `dist/sw.js` has one navigation route with the allowlist, no runtime caching route, and a precache list of only `index.html` and `assets/*`; P3 |
| 6 | Installed app and open tab reach the new version; no automatic reload loses input | `appUpdate.test.ts`, `UpdateNotice.test.tsx`; P4 (two tabs, build A to build B) |
| 7 | All checks pass | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`; CI `image` job |

Criterion 1 replaces the Lighthouse wording: the ticket notes that recent Lighthouse versions have no PWA category.

## Ming verification after merge
Do these after the release is deployed.

**Cloudflare**
1. For `tudocuatui.mmlabs.online`, check that Browser Cache TTL is "Respect Existing Headers" and that no Cache Rule or
   Page Rule caches everything or overrides the origin's cache headers.
2. Run `curl -sI https://tudocuatui.mmlabs.online/sw.js`. Expect `content-type: text/javascript` and
   `cache-control: no-cache`; `cf-cache-status` must not be a `HIT` with a growing `age`. Repeat for
   `/manifest.webmanifest` (`application/manifest+json`, `no-cache`).

**Android Chrome and iPhone Safari**
1. Install to the home screen. Check the shirt icon and the name, and that the app opens without browser bars.
2. Sign in inside the installed app. iOS may need a separate sign-in from Safari.
3. Take a photo and pick one from the library.
4. Export CSV and JSON on the iPhone. The installed app may handle downloads differently from Safari.
5. Check the top and bottom edges on a notched phone, including AI settings and the admin page, in light and dark.
6. Open a verify or reset email link. It is expected to open in the browser, not in the installed app.
7. At the **next** release, bring the installed app back from the background: "Có bản mới" appears, and "Tải lại" moves
   the "Phiên bản" line to the new version.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `package.json`, `pnpm-lock.yaml` | Add dev dependency `vite-plugin-pwa` `^2.0.0` | Named in the feature list | No |
| `vite.config.ts` | Add `VitePWA(...)`; move `preview` to `port + 1` | Generates `sw.js`; keeps a preview worker off the dev origin | No (security review trigger) |
| `src/shared/appPaths.ts` | Export `SHELL_NAVIGATIONS` | One tested rule for what the shell may answer | No |
| `src/shared/appPaths.test.ts` (new, or extend an existing one) | Tests | AC 5 | No |
| `public/manifest.webmanifest` (new) | Static manifest | AC 1–3 | No |
| `public/icons/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` (new) | Icons | AC 1–3 | No |
| `public/favicon.png` | Replace with the same mark, 96x96 | Tab and home screen match | No |
| `public/.gitattributes` | Add `icons/*.png -filter -diff -merge -text` | Root `.gitattributes:10` would put them in Git LFS, and no workflow fetches LFS | No |
| `docs/brand/app-icon.svg` (new) | Source of the four PNGs | Repeatable artwork; `docs` is not in the image | No |
| `index.html` | Manifest link, touch icon, theme and iOS tags, `<div id="update" role="status">` | AC 1–3, 6 | No |
| `src/test/indexHtml.test.ts` | Update the exact tag list (lines 23–29); assert the update container | The test pins the head | No |
| `src/test/pwaAssets.test.ts` (new) | Manifest and PNG tests | AC 1, 3 | No |
| `src/lib/theme.ts`, `src/lib/theme.test.ts` (new) | `THEME_COLORS`, `applyTheme(dark)` | Browser bar follows the app's switch | No |
| `src/App.tsx` | Line 116: call `applyTheme(dark)` | Same | No |
| `src/lib/appUpdate.ts`, `src/lib/appUpdate.test.ts` (new) | Register the worker, detect an update, apply it | AC 6 | No |
| `src/features/layout/UpdateNotice.tsx`, `UpdateNotice.test.tsx` (new) | The notice | AC 6 | No |
| `src/features/layout/copy.ts` | `LAYOUT_COPY.update` | R6 | No |
| `src/main.tsx` | Start the update watcher and render the notice in its own root | AC 6 | No |
| `src/index.css` | Notice styles, appended at the end | R9 | No |
| `server/static.js`, `server/static.test.ts` | `no-cache` and real 404s for PWA files | Updates must get past caches | **Yes** |
| `scripts/check-image.sh` | "pwa" section in the smoke test | Catches LFS pointers and missing files in the real image | **Yes** |
| `README.md` | Rollback note and removal recipe; preview port | The rollback text at lines 87–90 becomes incomplete | No |
| `work/ming-todo.md` | F-1001 section with the checks above | Ming's steps live there | No |

No change to `server/http.js`: its CSP already has `worker-src 'self'`, and `default-src 'self'` covers the manifest.

## Data model / migration
None.

## API contract
None. Static responses only:

| Path | File exists | File missing |
|---|---|---|
| `/sw.js` | 200, `text/javascript`, `no-cache` | 404 (today: `index.html` with 200) |
| `/manifest.webmanifest` | 200, `application/manifest+json`, `no-cache` | 404 |
| `/icons/*` | 200, `image/png`, no `Cache-Control` (as `robots.txt`) | 404 |

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/static.test.ts` › `/sw.js` and `/manifest.webmanifest`: content type and `no-cache` | AC 1, 6 |
| `server/static.test.ts` › missing `/sw.js`, manifest and `/icons/x.png` give 404, never INDEX | AC 1 |
| `appPaths.test.ts` › allows `/`, `/?x=1`, `/admin`, `/admin/`, `/admin?x=1` | AC 4 |
| `appPaths.test.ts` › rejects every `TOKEN_PAGES` path, plain, with `/`, with `?x=1` | AC 5 |
| `appPaths.test.ts` › rejects `/api`, `/api/items?x=1`, `/healthz`, `/readyz`, `/version.txt`, `/adminx`, `/x/y` | AC 5 |
| `pwaAssets.test.ts` › manifest fields, and every listed icon exists | AC 1, 3 |
| `pwaAssets.test.ts` › each PNG has PNG magic bytes and its declared size (read from IHDR) | AC 1; fails on an LFS pointer |
| `pwaAssets.test.ts` › manifest colours and the `theme-color` meta equal `THEME_COLORS.light` | AC 3 |
| `theme.test.ts` › `applyTheme` sets the class and meta both ways; no error without the meta; `applySavedTheme` uses the saved value | AC 3 |
| `appUpdate.test.ts` › first install (no active worker) reports nothing | AC 6 |
| `appUpdate.test.ts` › reports a worker already waiting, one already installing, and one found later | AC 6 |
| `appUpdate.test.ts` › no reload without `apply()`, even when the worker activates because of another tab | AC 6 |
| `appUpdate.test.ts` › `apply()` posts `SKIP_WAITING` and reloads once, only after `activated` | AC 6 |
| `appUpdate.test.ts` › `apply()` reloads directly when the worker is already activated or redundant | AC 6, second tab |
| `appUpdate.test.ts` › becoming visible calls `update()`; a rejected `update()` or `register()` is swallowed; no `serviceWorker` support does nothing | AC 6 |
| `UpdateNotice.test.tsx` › shows the copy and two buttons that call their handlers | AC 6 |

## Approach
1. **Dependency.** `pnpm add -D vite-plugin-pwa@^2.0.0`. Commit the lockfile, and add no other direct dependency. Do not
   import `virtual:pwa-register` or `workbox-window`.

2. **Worker rule** in `src/shared/appPaths.ts`:
   ```ts
   /** Navigations the cached shell may answer (tested against pathname + search). Everything else goes to the network. */
   export const SHELL_NAVIGATIONS = [/^\/(admin\/?)?(\?|$)/];
   ```
   An allowlist alone satisfies AC 5, and any future path defaults to the network.

3. **Plugin options** in `vite.config.ts`. These names exist in the unpacked 2.0.0 source, except
   `inlineWorkboxRuntime`, which is passed through to `workbox-build`:
   ```ts
   VitePWA({
     injectRegister: false, // src/lib/appUpdate.ts registers it
     manifest: false,       // public/manifest.webmanifest
     workbox: {
       globPatterns: ["index.html", "assets/**/*.{js,css}"],
       navigateFallbackAllowlist: SHELL_NAVIGATIONS,
       inlineWorkboxRuntime: true,
     },
   })
   ```
   - Import `SHELL_NAVIGATIONS` by relative path; the `@` alias does not exist while the config loads.
   - Plugin defaults already give `sw.js`, `generateSW`, fallback `index.html`, `cleanupOutdatedCaches: true`, no
     `skipWaiting` in prompt mode, and no source map (it follows `build.sourcemap`).
   - Why a static manifest: with a `manifest` object the plugin always adds the manifest to the precache
     (`dist/index.js:130-137`), whatever `includeManifestIcons` says.
   - Set `preview: { host, port: port + 1, proxy: {} }`.

4. **Inspect the real build output before going on.** Record each result in impl-log:
   - `dist/` has `sw.js`, no separate `workbox-*.js` and no `.map`. If a separate runtime file appears, stop and fix the
     option; do not ship it without `no-cache`.
   - The precache list is only `index.html` and `assets/*`. Every JS and CSS file is in it, including the photo worker
     and the `AuthRoot` chunk, and the build prints no size warning (Workbox skips files over its size limit).
   - `sw.js` contains the `SKIP_WAITING` message handler, does not call `clientsClaim`, and contains the allowlist regex.

5. **Icon.** Draw `docs/brand/app-icon.svg` as one full-bleed square, `#f26b3a`, with the shirt path from
   `src/components/Icon.tsx:52`.
   - Stroke `#fffdf8`, width 1.8 in the 24-unit box, no fill, same caps and joins as `Icon.tsx`, rotated -6deg.
   - Centre the shirt (its box is about x 3–21, y 4–20) at about 55% of the canvas width. That keeps it inside the
     maskable safe circle (80% of the canvas), so the same art serves every platform.
   - Render the four PNGs (192, 512, 180, 96) with a one-off Playwright script in the scratchpad. They must be opaque.
   - Edit `public/.gitattributes` **before** `git add`. Then `git check-attr filter public/icons/icon-512.png` must print
     `unset`.

6. **Manifest.**
   - `id`, `start_url`, `scope`: `/`. `name`: "Tủ đồ của tôi". `short_name`: "Tủ đồ". `lang`: `vi`.
     `display`: `standalone`. `description`: as in `index.html:9`.
   - `theme_color` and `background_color`: `#f6f1e7`.
   - Icons: 192 `any`, 512 `any`, 512 `maskable`. The last two are separate entries for the same file.

7. **`index.html`.** Add `link rel="manifest"`, `link rel="apple-touch-icon"`, `meta name="theme-color"`,
   `apple-mobile-web-app-capable` = `yes` and `apple-mobile-web-app-title` = "Tủ đồ". Put
   `<div id="update" role="status"></div>` after `#root`. No comments and no inline script (the test and the CSP forbid
   them). Do not set `black-translucent`: the sticky top bar has no top inset.

8. **Theme.** `applyTheme(dark)` toggles the class and sets the meta to `#f6f1e7` or `#14201b`. `applySavedTheme` and
   `App.tsx:116` both use it. The `localStorage` write stays in `App.tsx`.

9. **`src/lib/appUpdate.ts`**: `watchForUpdate({ onReady, container, doc, reload })`, with browser defaults so the tests
   can pass fakes.
   - Register `/sw.js` with `updateViaCache: "none"`.
   - An update is ready when `reg.active && reg.waiting`. Check after registering, and on `statechange` to `installed`
     for `reg.installing`, both immediately and on `updatefound`. Do not require a `controller`: a hard-reloaded tab has
     none.
   - Report each worker once, with an `apply` function bound to it. `apply()`: if that worker is `activated` or
     `redundant`, reload; otherwise listen for either state, then post `{ type: "SKIP_WAITING" }`, then reload once. Use
     the worker's state rather than `controllerchange`, which does not fire in an uncontrolled tab.
   - On `visibilitychange` to visible, call `reg.update()` and ignore failures. An app resumed from the background may
     not navigate for days.

10. **`main.tsx`.** After `void startup(...)`:
    - Run the watcher only when `import.meta.env.PROD && !link`. On a token link the page already came from the network,
      and a reload would lose the one-time token that was removed from the address bar.
    - Create a second React root on `#update`. `onReady` renders `<UpdateNotice>` there; "Để sau" renders `null`, so a
      later version can show the notice again. This works on the unavailable, sign-in and app screens without touching
      the main root.

11. **Notice.**
    - Copy: title "Có bản mới", body "Tải lại để cập nhật. Nội dung chưa lưu sẽ mất.", buttons "Tải lại" and "Để sau".
    - Use `Btn`; the primary one also gets `btn-plain` to drop the "↗".
    - Style: fixed, bottom `calc(76px + env(safe-area-inset-bottom))` so it clears the toast, z-index 90 (under modals),
      12px side margins at 650px and below, buttons at least 44px high, theme variables only.
    - `html:has(.modal-backdrop) #update { display: none; }` keeps it away from an open editor. Admin and sign-in forms
      are not modals; there the body text is the warning.

12. **Server** (High path). In `cacheControlFor`, add `sw.js` and `manifest.webmanifest` to the `no-cache` names. In the
    not-found branch, `/sw.js`, `/manifest.webmanifest` and `/icons/` return `notFound(res)` like `/assets/`. Everything
    else keeps today's behaviour, including the `robots.txt` test at `server/static.test.ts:73-77`.

13. **`scripts/check-image.sh`** (High path). After the `/version.txt` smoke check, add one `docker exec "$NAME" node -e`
    script that fails with a clear `::error::` unless:
    - `/sw.js` is 200, JavaScript, `no-cache`, and contains `index.html` but not `version.txt`;
    - the manifest is 200, `application/manifest+json`, `no-cache`, and parses;
    - every manifest icon and `/icons/apple-touch-icon.png` is `image/png` and starts with the PNG magic bytes;
    - `/icons/missing.png` is 404.

14. **README.** Extend **Rollback** with the text under Recovery, and update the `pnpm preview` line with its new port.

### Recovery (goes into README)
- Between two PWA releases, an image rollback works: the older `sw.js` differs and arrives as a normal update.
- Going back to a release from **before** the PWA does not remove the worker. The automatic restore after a failed first
  deploy has the same limit for anyone who opened the app in that window.
- To remove the PWA, release a **new** version with `selfDestroying: true` in `VitePWA(...)` and without the
  `watchForUpdate` call in `main.tsx`. Without the second change, every page load would register the worker again.
- That worker unregisters itself, reloads the open tabs it controls and deletes the caches. The reload is automatic, so
  unsaved input in those tabs is lost.
- Keep that release live until the phones have opened the app once. Never rename or delete `/sw.js` before then.

### One-off Playwright checks (results in impl-log)
Run the Node server (`node server/index.js`) with the identity variables from `scripts/check-image.sh:24` and `PORT`;
the shell checks need no database. `vite preview` has no `/healthz`, so do not use it here. Use a persistent browser
context: incognito reports its own installability error.
- **P1** Installability and manifest through CDP; the worker is active.
- **P2** Second load comes from the worker; then stop the server and reload.
- **P3** With the worker active: `/verify-email`, `/reset-password/` and `/verify-email?x=1` come from the network with
  `Referrer-Policy: no-referrer`; `/healthz` and `/version.txt` come from the network.
- **P4** Build A, open two tabs, type into a field in both, then serve build B from the same origin (set
  `VITE_APP_VERSION` to different values so the hashes change). Trigger the visibility check. Neither tab reloads;
  "Tải lại" in tab 1 reloads only tab 1; tab 2 keeps its text and its own button reloads it to build B.
- **P5** Recovery rehearsal: from build A to a temporary `selfDestroying` build made as described above. The registration
  and caches are gone, and there is no reload loop. Do not commit that build's changes.
- **P6** Notice screenshots at 390px and desktop, light and dark: with a toast, on the unavailable screen, and with a
  modal open (hidden). "Để sau" uncovers the footer.

### Notes for the implementer
- Playwright and Chromium are preinstalled globally (`NODE_PATH=$(npm root -g)`). Never add them as a dependency.
- Scripts, screenshots and alternative builds go in the session scratchpad. Only the icon SVG is committed.
- The full test suite needs `TEST_DATABASE_URL` pointing at a throwaway Postgres 16 cluster (`/usr/lib/postgresql/16/bin`,
  `scram-sha-256` auth).
- Docker may be missing. Then run `bash -n scripts/check-image.sh` and run the new `node -e` script directly against the
  local Node server, including one broken case (for example a text file in place of an icon). Only the CI `image` job can
  prove that the files are in the built image, that `docker exec` quoting works, and that PNGs survive checkout. Say so
  in impl-log, and do not report the image check as passed.
- The plugin source at `/tmp/claude-0/s/259411345917/scratchpad/pwa/x/package` is reference only.

### Rules
- R1/D44: no API or data caching, and no fallback data.
- R3: nothing secret is added; the manifest and worker are public.
- R6: copy lives in `LAYOUT_COPY`. R7: see follow-ups. R8: unit tests above. R9: P6.

## Specialist input used
| Item | Decision |
|---|---|
| Both: `generateSW`, single worker file, own registration, reload only in the clicking tab | Adopted. The stock 2.0.0 helper does reload every tab that saw the waiting worker (`dist/client/build/register.js:55-64`) |
| Precache icons and manifest (frontend) or not (architect) | Not precached. The offline screen uses neither, and a cached manifest would sidestep `no-cache` |
| `includeManifestIcons: false` is enough to leave the manifest out (architect) | Rejected: the plugin adds the manifest regardless, hence the static file |
| Allowlist plus denylist (architect), denylist (frontend) | Allowlist only; a second list would repeat the same rule |
| Reload on `controllerchange` (both) | Changed to the worker's own state, which also covers uncontrolled tabs |
| Hourly `update()` and throttling | Dropped: the visibility check covers a resumed app and a return to an old tab |
| Shirt mark, not the favicon | Adopted. Verified in `Header.tsx:40-42`, `index.css:1455-1463` and the favicon itself |
| Separate maskable artwork | Rejected: one full-bleed drawing fits the safe circle |
| Icons need a Git LFS exemption | Adopted. Verified in `.gitattributes:10`; no workflow mentions LFS |
| Second React root, hidden under modals, `role="status"` | Adopted |
| Preview on another port, recovery recipe, image smoke test | Adopted, with a shorter smoke test |
| Catch a failed `AuthRoot` import (architect) | Follow-up: it predates this ticket, and the notice gives such a tab a reload button |

## Assumptions
Ming confirms 1–5 at plan approval.
1. **Icon:** the shirt mark, also replacing the favicon. This changes the ticket's default, which was to redraw the favicon.
2. **Update:** a notice with a reload button, never an automatic reload. This also applies to urgent security fixes.
   Someone who ignores the notice stays on the old version until every tab and the installed app are closed, so API
   changes must keep working with the previous release.
3. **iOS splash:** the plain system launch screen is accepted; no per-device splash images.
4. **Android splash:** always the light cream background, because a manifest holds one colour set.
5. **Recovery:** Ming accepts that the first PWA release is undone only by releasing forward.
6. Google Fonts are not cached. Without a network the unavailable screen uses system fonts.
7. Unknown paths such as `/x/y` go to the network, so with no server they show the browser's error. The installed app
   starts at `/`, which is cached.
8. Workbox behaviour not present in the unpacked plugin (single-file output, the `SKIP_WAITING` handler, matching on
   path plus query) comes from general knowledge. Steps 4, P3 and P4 prove it.
9. Hotspots: no other ticket is `IN_PROGRESS`, `REVIEW` or `DONE`. `src/App.tsx` and `src/index.css` are the usual ones;
   the changes there are one line and one appended block.

**Follow-ups (not in this diff):** catch a failed `AuthRoot` import; share-sheet export on iOS if Ming's check fails;
bottom insets on AI settings and admin if the phone shows a problem; Android Back closing modals; self-hosted fonts;
blank screen while a hanging `/healthz` times out.

## Blocking questions
None.

## Split proposal
None. Estimate: 350–400 changed lines without the lockfile and PNGs, about half of them tests, so it is at the top of M.
Splitting off the update notice would leave a first release that cannot tell users about the next one, so the worker and
the notice should ship together.
