## F-1001 frontend consult (read-only; nothing changed or run)

### Findings
- **The current icon is not the app's mark.** `public/favicon.png` is a white loop on dark, and `public/.gitattributes:1` calls it the "default favicon". The in-app mark is the shirt glyph, `#fffdf8` on orange `#f26b3a`, tilted -6deg (`src/features/layout/Header.tsx:40-42`, `src/components/Icon.tsx:52`, `src/index.css:1394,1455-1463`). The ticket's default ("redraw the favicon") conflicts with "matches the design".
- **New PNGs would go into Git LFS.** `.gitattributes:10` tracks `*.png`, and `public/.gitattributes:2` exempts only `favicon.png`. I found no `lfs` setting in the workflows or `Dockerfile`, so the image would likely ship pointer files.
- **Colours.** The effective backgrounds are light `#f6f1e7` (`src/index.css:1386`, overrides `:5`) and dark `#14201b` (`:1403`). The theme is set in `src/lib/theme.ts:11` and `src/App.tsx:115-118`, independently of the OS setting.
- **No service worker, manifest or iOS tags exist** (`index.html:3-18`). `viewport-fit=cover` is already set (`:5`).
- **CSP** (`server/http.js:6-19`): `worker-src 'self'` and `default-src 'self'` cover `sw.js` and the manifest. `connect-src` (`:13`) does not include the Google Fonts hosts.
- **Server.** `server/static.js:70-75` sets no cache header for `sw.js` or the manifest. `:92-96` returns `index.html` with 200 for a missing one.
- **Unsaved input.** There is no `beforeunload` handler in `src/`. The item editor only guards its own close action (`src/features/items/Editor.tsx:81`). Forms also exist in the import modal, the admin page and the auth screens.
- **Toast** (`src/components/Toast.tsx`) auto-dismisses after 2.4 s, has no action and no live-region role. It cannot serve as the update notice.
- **Tests** use a separate `vitest.config.ts`, so a `virtual:pwa-register` import would not resolve there without extra aliasing.
- **Photo worker** is created on demand and falls back to the main thread if creation throws or it errors (`src/data/photoWorkerClient.ts:117-126`).

### Recommendations

**Manifest and colours** (AC1, AC3)
- Fields:
  - `id`, `start_url` and `scope`: `"/"`.
  - `name`: "Tủ đồ của tôi"; `short_name`: "Tủ đồ".
  - `lang`: "vi"; `display`: "standalone".
  - `description`: reuse `index.html:9`.
  - `theme_color` and `background_color`: `#f6f1e7`.
  - No `orientation` lock; screenshots are not needed.
- Add `<meta name="theme-color" content="#f6f1e7">`. Update it from one `applyTheme(dark)` helper in `theme.ts`, used by both `applySavedTheme` and `App.tsx:115`. Do not use `media="(prefers-color-scheme)"` metas, which follow the OS instead of the app switch.
- The Android splash will be light even in dark mode. Accept that. An inline pre-paint script is blocked by the CSP.

**Icons** (AC3, no runtime dependency)
- Keep one SVG source built from the shirt path. Rasterise it with a one-off Chromium/Playwright script and commit the PNGs:

| File | Notes |
|---|---|
| `icons/icon-192.png`, `icon-512.png` | `purpose: any` |
| `icons/maskable-512.png` | separate entry; full-bleed orange, glyph inside the central 80% circle (about 55% of the canvas) |
| `icons/apple-touch-icon.png` (180) | opaque, square corners, no alpha |

- Replace `favicon.png` with the same mark, so tab and home screen match.
- Add `*.png -filter -diff -merge -text` to `public/.gitattributes`, and a test that checks PNG magic bytes and dimensions. The magic-byte check also catches LFS pointers.
- Use a new filename when the art changes, because Cloudflare and browsers may cache root PNGs.

**iOS standalone** (AC2)
- Tags:
  - `apple-touch-icon` link.
  - `mobile-web-app-capable` and `apple-mobile-web-app-capable`.
  - `apple-mobile-web-app-title` "Tủ đồ".
  - `apple-mobile-web-app-status-bar-style` `default`.
- Do not use `black-translucent`. The sticky topbar (`index.css:1435,2284`) and non-editor modal headers have no top inset.
- Safe areas are mostly handled (`index.css:2507, 2604-2610, 2721-2763, 2880, 2989`). `.ai-settings-body` (`:2510`) and `.admin-page` (`:3307`) have no bottom inset; check them on the phone.
- Splash: skip the per-device `apple-touch-startup-image` set and record that iOS shows a plain launch screen.
- Sign-in: expect to sign in once inside the installed app, since its storage is likely separate from Safari's. Verify and reset email links will open in Safari, not in the app. Put both in Ming's checklist. No auth code change.
- Photos: leave the inputs as they are (`Editor.tsx:261-281`). Test camera and library on the phone.
- Exports: `download.ts:24-31` clicks a detached anchor and revokes the URL at once. Standalone iOS may show a preview with no way back, or do nothing. Ming should test both CSV and JSON. A `navigator.share` fallback is a follow-up (R7). The JSON path fetches first, so user activation may expire before a share call.

**Service worker** (AC4, AC5)
- Use `generateSW` with `registerType: "prompt"`, `injectRegister: false`, `inlineWorkboxRuntime: true`, and dev options off.
- Precache only js, css, html, the manifest and the icons. Add no `runtimeCaching`.
- Set `navigateFallbackDenylist` for `/api`, `/api/…`, `/healthz`, `/readyz`, `/version.txt`, `/verify-email` and `/reset-password`. Allow a trailing slash and a query string, and test parity with `TOKEN_PAGES`. Keep the list in a plain module that both Vite config and tests import.
- Register from a small `src/lib/` module bundled by `main.tsx` (no inline script), only when `PROD` and `"serviceWorker" in navigator`.
- Call `registration.update()` on `visibilitychange` (visible) and about hourly. A resumed installed app may not navigate for days.
- Server: send `no-cache` for `sw.js` and `manifest.webmanifest`. Return 404, not the SPA, when either is missing.

**"Có bản mới" notice** (AC6)
- **Own the reload.**
  - My recollection is that the plugin's `prompt` helper reloads every tab that saw the prompt once the new worker takes control. I could not check this for 2.0.0.
  - With your own registration, post `{type:"SKIP_WAITING"}` on click.
  - Reload on `controllerchange` only in the tab that clicked. Other tabs keep the notice, and their button does a plain reload.
- **Mounting.** Give it a small second React root, so it also shows over the auth and server-unavailable screens without remounting them on `root.render` (`main.tsx:20-45`).
- **Open editors.** Hide it with `html:has(.modal-backdrop) .update-notice { display:none }`, following `index.css:2738`. That does not cover the admin page or auth forms. There the reload stays user-initiated, and the text should say that unsaved input will be lost.
- **Placement.**
  - Fixed, bottom, above the toast slot: about `calc(76px + env(safe-area-inset-bottom))`.
  - Full width with 12px margins at 650px and below; z-index under 100.
  - Make sure it does not permanently cover the version footer.
- **Accessibility.**
  - A persistent `role="status"` container with the content inserted into it.
  - No focus stealing and no auto-dismiss.
  - Real buttons "Tải lại" and "Để sau", at least 44px.
  - Add `btn-plain` to the primary button to drop the "↗" (`index.css:3863`).
- **Copy:** `LAYOUT_COPY.update` in `src/features/layout/copy.ts`, not `items/copy.ts` (R6).

**Fonts** (AC4)
- Leave `index.css:1` as is and do not cache fonts in the worker. A worker fetch of the font hosts would be subject to `connect-src` and would need a CSP change.
- Offline, only the server-unavailable screen shows, and system fonts are acceptable there. Self-hosting the woff2 files is a follow-up; it would also need the LFS exemption.

**Tests** (AC7, R8)
- **jsdom:**
  - Registration module with a fake `navigator.serviceWorker`: first install shows nothing; a waiting worker shows the notice; only the clicking tab reloads; no reload without a click.
  - Notice component: role, buttons, dismiss.
  - Theme helper updates the meta.
  - Denylist accept and reject cases.
  - `static.js` headers, content types and 404s.
- **Playwright, one-off:**
  - Run against the Node server, not `vite preview`, which has no `/healthz`.
  - Use a persistent context, because incognito reports an installability error. Use CDP `Page.getInstallabilityErrors` and `Page.getAppManifest`.
  - Check the second load comes from the worker, and server down shows the unavailable screen.
  - Build A, then build B: nothing reloads by itself with the editor open and two tabs.
  - Token pages keep `Referrer-Policy: no-referrer`.
  - 390px, light and dark. Also the notice together with a toast.

### Risks
- **Rollback.** Reverting to an image without a service worker leaves installed clients on the cached old shell, since a failed `sw.js` update does not unregister it. Document a `selfDestroying: true` release as the rollback path.
- **Cached headers.** The precached `index.html` keeps the CSP it was fetched with. A server-only CSP change may not reach clients until the `index.html` content changes.
- **Old tabs.** After one tab activates the new worker, an un-reloaded tab may fail to fetch an old hashed chunk. The photo worker has a fallback; re-check this for any future lazy import.
- **Start speed.** `main.tsx` renders nothing until the `/healthz` probe answers. With a hanging server that is two 2 s timeouts of blank screen (`src/data/serverProbe.ts:29-35`), cached shell or not.
- **Android Back** will likely leave the app rather than close a modal. Follow-up.

### Open questions
1. Icon: use the in-app shirt mark (my recommendation) rather than redrawing the current favicon?
2. Is a plain iOS launch screen acceptable for "splash background matches the design"?
3. Is an always-light Android splash acceptable for dark-mode users?
4. Ticket default 2 (notice, never automatic reload): my advice assumes yes.

**Not verified**
- `vite-plugin-pwa` is not installed, so its 2.0.0 options, reload behaviour and Vite 8 support are from memory or the ticket.
- All iOS behaviour (storage separation, status bar colour, blob downloads, camera) needs a real device.
- The production domain, and so whether the Identity cookie is same-site, was not found in the `docs/` search. `identityClient.ts:62,88` uses `credentials: "include"`.
- I did not check what the Node server needs in order to start for the Playwright run.
