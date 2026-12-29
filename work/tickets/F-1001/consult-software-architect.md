## Findings

Items marked [K] come from my knowledge of Workbox, vite-plugin-pwa, browsers or Cloudflare. I did not check them here: the packages are not installed and I had no network.

**Service worker (SW) shape and routing**
1. The need is precache plus a navigation rule. There is no push, no API caching and no custom fetch logic (`ticket.md:33-35`).
2. The app has only four real paths: `/`, `/admin` (`src/shared/appPaths.ts:2`) and the two token pages (`src/shared/tokenPages.ts:5`). The server answers every other non-asset path with `index.html` (`server/static.js:92-96`).
3. Workbox tests navigation allow and deny regexes against `pathname + search` [K]. `/^\/verify-email\/?$/` therefore misses `/verify-email?x=1`, and the cached shell would answer it. The server strips the query before setting the header (`server/app.js:171`), so the two would disagree.
4. `/` is answered by the precache route (directory index), not by the navigation fallback [K]. The allow/deny list does not affect it.
5. `version.txt` is written after `pnpm build` (`Dockerfile:21`), so it cannot enter the precache. A navigation to it would still get the shell unless excluded.

**Headers when the shell comes from the cache**
6. CSP is replayed, not lost: the cached response keeps the headers it was stored with [K]. The risk is a stale CSP. Precache revisions hash the file content, so a CSP-only change in `server/http.js:6-19` does not refresh a byte-identical `index.html`.
   - Tagged releases avoid this in practice. The version is baked into the bundle (`src/lib/version.ts:7`, checked at `scripts/check-image.sh:87-91`), so the entry hash and `index.html` should change each release.
7. Referrer-Policy is the real difference. A shell cached from `/` or `/index.html` carries `strict-origin-when-cross-origin` (`server/http.js:26`), not the `no-referrer` set for token pages (`server/static.js:106-107`).
   - Browsers never put the fragment in `Referer`, and `takeTokenHash` clears it before any request (`src/main.tsx:15-16`). This is lost defence in depth, not a direct token leak.
8. Fetches made by the SW itself fall under the CSP on the `sw.js` response [K]. `connect-src` does not list the Google Fonts hosts (`server/http.js:13`), so runtime caching of fonts would be blocked.

**Cache headers**
9. `sw.js`, `workbox-*.js` and the manifest at the root get no `Cache-Control` (`server/static.js:70-75`). Cloudflare caches `.js` by extension, for about 2 hours when the origin sends no header [K]. Browsers bypass their own HTTP cache for the main SW script but not the Cloudflare edge [K].
10. A missing root file returns HTML with status 200 (`server/static.js:92-96`). A missing icon in the precache would be stored as HTML without any error.

**Updates**
11. The only dynamic `import()` I found in `src` app code is `AuthRoot` (`src/main.tsx:35`), loaded after the health probe. The exposed case is a tab on the "server unavailable" screen: the server returns with a new release, the user presses retry, and the old hash gets a 404 (`server/static.js:90-91`). `show()` has no catch for this.
    - A tab controlled by the old SW still gets the chunk from the old precache. An uncontrolled tab, or one whose old cache was just cleaned, does not.
12. In prompt mode, the plugin's stock `registerSW` helper, as I remember it, reloads **every** tab that saw the waiting worker once one tab accepts [K]. That would lose unsaved input in the other tabs and break acceptance criterion (AC) 6. Check the 2.0.0 source.
13. Browsers look for a new SW on navigation. An installed app resumed from the background may not navigate for days, so it needs an explicit `registration.update()`.

**Rollback**
14. Rolling back to an image from before the PWA does not remove the SW. `/sw.js` then returns HTML with status 200, the update fails on MIME type, and the old SW keeps serving its cached shell [K]. A 404 would not unregister it either [K]. The deploy workflow's automatic restore (`deploy-tudocuatui.yml:203-218`) has the same limit for the first PWA release.
15. Rolling back between two PWA releases works: the older `sw.js` differs, so it arrives as an ordinary update.

**Dev**
16. `devTokenProxy` applies only to `serve` and not to preview (`dev/devTokenProxy.ts:110`), and the plugin's dev SW is off by default [K]. The token stays on the Node side either way.
17. **Trap:** `pnpm preview` uses the same host and port as `pnpm dev` (`vite.config.ts:20-22`). An SW registered during preview would control the same origin in dev and serve an old production shell there.

**Image check**
18. `check-image.sh:47-48` fails on any `.map` file, and Workbox can emit source maps for the SW [K].

## Recommendations

1. **Use `generateSW`** (AC 4, 5). `injectManifest` gives full control, but adds SW source to type, bundle, test and maintain. What you give up is custom fetch logic; revisit for F-1003.
2. **Keep the precache minimal** (AC 4): `index.html` and `assets/**/*.{js,css}`.
   - Leave out icons, `robots.txt`, `version.txt` and the manifest. Set `includeManifestIcons: false`.
   - Add no `runtimeCaching`. Offline fonts fall back to system fonts.
3. **Use an allowlist for navigations, plus a denylist as a second guard** (AC 5).
   - Allow: `/^\/(admin\/?)?(\?|$)/`
   - Deny: `/^\/(verify-email|reset-password)\/?(\?|$)/`, `/^\/api(\/|\?|$)/`, `/^\/(healthz|readyz|version\.txt)(\?|$)/`
   - Put the regexes in one module and test them against `TOKEN_PAGES` and `isAdminPath`, with query strings and trailing slashes. New client routes default to the network, which is the safe direction.
4. **Emit a single SW file**: `inlineWorkboxRuntime: true`, `sourcemap: false`, `cleanupOutdatedCaches: true`, `skipWaiting: false`, `clientsClaim: false`. This removes the separate runtime file and its caching and version-skew problems. If the runtime stays separate, give it `no-cache` too.
5. **Server headers** (High path, `server/static.js`):
   - Send `no-cache` for `/sw.js` and the manifest.
   - Return a real 404 for a missing `/sw.js`, `/workbox-*.js`, manifest or icon instead of the HTML fallback.
   - Keep the test at `server/static.test.ts:73-77` valid for `robots.txt`.
6. **Write a small registration module instead of the plugin's helper** (AC 6). Set `injectRegister: false` and register only when `import.meta.env.PROD`, with `updateViaCache: "none"`.
   - Start it from `main.tsx` independently of `startup()`, so updates are found even when the server is down or the app crashes.
   - Call `registration.update()` when the app becomes visible, throttled, and on a slow interval.
   - Show "Có bản mới" when a worker is waiting. On click, post `SKIP_WAITING`, and reload on `controllerchange` **only in the tab that was clicked**.
   - The notice must be visible on the unavailable, sign-in and app views. `root.render` replaces the whole tree (`src/main.tsx:20-45`), so mount it separately or in each view.
7. **Handle a failed `AuthRoot` import** (AC 6): catch it and show a reload action. Do not reload automatically.
8. **Prepare recovery before the first release.**
   - Never rename `/sw.js`.
   - Document the kill switch: roll **forward** with a build using the plugin's `selfDestroying: true`, which should unregister the SW and clear its caches [K]. Rehearse it once in the Playwright check.
   - State in the plan that the first PWA release cannot be undone by an image rollback alone.
9. **Move `preview` to another port**, for example the dev port + 1. A different port is a different origin, which removes the trap in finding 17. `scripts/confirm-verify.cjs:6` already passes its own port.
10. **Image smoke test** (`scripts/check-image.sh`, also High):
    - `/sw.js`: status 200, JavaScript content type, `no-cache`, and contains `index.html`.
    - `/sw.js` does not list `version.txt`, icons or `.map` files.
    - Manifest: status 200, `application/manifest+json`, `no-cache`, parses as JSON, and every icon it lists returns `image/png`.
    - A missing icon or `/workbox-x.js` returns 404.
    - Every precached URL returns 200 with a non-HTML type, except `index.html`.
    - `probe` prints only status and body (`check-image.sh:116-118`), so it needs a header variant.
    - Leave routing and update behaviour to unit tests and Playwright.

## Risks

- **High: users stuck on a bad shell** after a rollback to a pre-PWA image. Mitigated by recommendation 8.
- **High: unsaved input lost in a second tab** if the stock helper is used. Mitigated by recommendation 6.
- **Medium: old shells stay in use longer.** With prompt-only updates, an old client can call a newer API for days. API changes must stay compatible with at least the previous release, like the migration rule in `deploy/deployment-repo/README.md:59`.
- **Medium: Cloudflare dashboard rules** (Browser Cache TTL, "Cache Everything") can override origin headers. The image test cannot see this.
- **Low: second tab after an update.** It keeps running old JS without its old cache. This is harmless while `AuthRoot` is the only lazy chunk, but each new lazy route widens the gap.
- **Low: a security fix in the client or CSP** reaches users only after they accept the update or close every tab.

## Open questions

1. Does Ming accept that the first PWA release can only be recovered by rolling forward?
2. Is a user-triggered update enough for urgent security releases, or is a forced path needed later? Default: user-triggered only.
3. Can Ming check the Cloudflare cache rules and Browser Cache TTL for `tudocuatui.mmlabs.online`, then run `curl -I` on `/sw.js` after release and look at `cf-cache-status` and `cache-control`?

**Not verified**
- vite-plugin-pwa 2.0.0: its Vite 8 support, option names and defaults, the `registerSW` reload behaviour, and `selfDestroying`. The lockfile has Vite 8.0.5 and no PWA or Workbox package.
- Live Cloudflare settings and response headers.
- Behaviour on real iOS and Android devices.
- I ran no build, tests or browser.
