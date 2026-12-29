## Attempt 1

# Security review: F-1001, attempt 1

**No 🔴 blockers.** One 🟡 should-fix (the documented recovery release would be stopped by the new image check) and four 💭 notes.

This was a static review with Read/Grep/Glob only. I ran no tests, browser, Docker or `git diff`. Browser results P1–P6 are the implementer's, from impl-log. I read the built `dist/sw.js` in full, but did not confirm it was built from the current tree.

## Findings

### 🟡 1. The documented recovery release fails `check-image.sh`, so a bad worker cannot be removed quickly
`/home/user/TuDoCuaTui/scripts/check-image.sh:162-163`, `/home/user/TuDoCuaTui/README.md:96-97`

- **Cause:** the check requires `/sw.js` to contain `index.html`. README tells Ming to recover with `selfDestroying: true`. The worker the plugin writes for that option (`node_modules/vite-plugin-pwa/dist/index.js:173-197`) never contains `index.html`.
- **Risk:**
  - The recovery PR's CI `image` job fails.
  - `release.yml:112-120` runs the same script after the tag and image are pushed, but before the deployment PR is opened. A failure means no deployment PR and a used-up version number.
  - This hits during an incident, when an image rollback alone cannot remove the worker.
- **Missed because:** P5 rehearsed recovery in the browser, not through the image check.
- **Fix:** accept the removal worker explicitly and keep the `version.txt` rule for both kinds:
  ```js
  // README "Rollback and the service worker": the removal release ships a self-destroying worker.
  const removal = sw.body.includes("self.registration.unregister()");
  if ((!removal && !sw.body.includes("index.html")) || sw.body.includes("version.txt"))
    fail("/sw.js must precache index.html (or remove itself) and not version.txt");
  ```
  The normal worker does not contain `self.registration.unregister()`, so the check stays strict for ordinary releases. Then run the extracted `node -e` body against both a normal and a `selfDestroying` build, and record it in impl-log. This is a High path file, but the change stays inside the plan's recovery intent.

### 💭 2. The recovery worker can disturb an open token page
`/home/user/TuDoCuaTui/README.md:98-99`; plugin `dist/index.js:178-184`

- **Risk:** the self-destroying worker activates at once and calls `client.navigate(client.url)` on every tab it controls. That can include `/verify-email` and `/reset-password`. The `!link` guard in `main.tsx:52` does not help, because the browser itself checks for worker updates on navigation.
- **Possible result (medium confidence, not tested):** either the page reloads without its token, or, if `client.url` is still the creation URL, `#token=…` returns to the address bar. The second would undo the D36 clearing. The token stays on the same origin and is not sent to the server.
- **Fix:** add to README: "An open verify or reset page may lose its link; open the email link again." Rehearse one token tab before any real recovery release.

### 💭 3. The cached shell keeps the response headers it was installed with
`/home/user/TuDoCuaTui/vite.config.ts:25`, `/home/user/TuDoCuaTui/server/http.js:6-22`

- **Risk:** `/` and `/admin` are answered with the stored `index.html`, including its old CSP. A CSP fix reaches an installed app only when a new worker activates.
- **Why only a note:** each release puts `VITE_APP_VERSION` in the bundle, which should change the JS hash, `index.html` and `sw.js`. Release builds therefore produce an update. A user who chooses "Để sau" keeps the old CSP, which Ming accepted as assumption 2.
- **Fix:** none now. Add one README line: "A CSP change needs a new release version and reaches installed apps only after they update."

### 💭 4. New 404 responses have no `Cache-Control`
`/home/user/TuDoCuaTui/server/static.js:128-136`

- **Risk:** without the header, Cloudflare may briefly cache a 404 for `/sw.js` or an icon, for example during a deploy. This would delay an update, not expose data. `/assets/` 404s already behaved this way.
- **Fix (optional):** add `"Cache-Control": "no-store"` to the headers in `notFound`, plus one assertion in `server/static.test.ts`.

### 💭 5. The new build chain is large and includes a prerelease package
`/home/user/TuDoCuaTui/pnpm-lock.yaml:5292-5330`

- **Risk:** `workbox-build` 7.4.1 brings in Babel, Rollup and `@trickfilm400/rollup-plugin-off-main-thread` 3.0.0-pre1. They are not in the runtime image, but they run at build time and Workbox's output ships as `sw.js`.
- **Fix:** none. Keep `--frozen-lockfile` and review lockfile changes for these packages like code.

## Checked, no problem found

**What the worker can cache or answer**
- The precache has five entries: `index.html`, two JS files, one CSS file and the photo worker. There is no runtime caching route and no default handler.
- `/api/**` (including photos served through it), `/healthz`, `/readyz` and `/version.txt` match no route, so the worker does not answer them.
- The navigation route applies only to `navigate` requests matching `/^\/(admin\/?)?(\?|$)/`. Token pages, with or without a trailing slash or query, do not match.
- The precache route's `.html` and directory-index variants do not map a token page to a cached file either.
- Token pages therefore still get `Referrer-Policy: no-referrer` from the server (`static.js:118-119`).

**Token and sign-in state**
- The token is removed from the URL before the watcher code runs, and the watcher does not start on a token link.
- In a normal update nothing reloads without a click, and only the clicking tab reloads. For sign-in it is an ordinary page reload; the update code stores nothing.

**Message channel**
- `SKIP_WAITING` only activates a waiting worker.
- Workbox also adds a `CACHE_URLS` handler. It goes through the same routes, so it cannot add API, photo or token-page responses to the cache.
- Neither handler returns private data. Cross-origin pages cannot get a handle to this worker, and `frame-ancestors 'none'` blocks framing.

**CSP and headers**
- `worker-src 'self'` and `default-src 'self'` cover the worker and manifest. No inline script was added and the CSP was not loosened.
- `/sw.js` and the manifest are `no-cache` with correct types, and registration uses `updateViaCache: "none"`.
- When missing, `/sw.js`, the manifest and `/icons/*` return 404. An encoded variant such as `/%73w.js` can still return `index.html` when the file is missing, but as HTML with `nosniff` it cannot register as a worker.
- The path traversal checks still hold for the new paths.

**Dependency**
- `vite-plugin-pwa` is a dev dependency. The runtime stage installs with `--prod --ignore-scripts`.
- All 545 lockfile resolutions are integrity-only sha512, with no git, tarball or custom registry URL.
- `vite-plugin-pwa` has no install script. I found no pnpm build-script allowlist in `package.json`, `.npmrc` or `pnpm-workspace.yaml`, so pnpm 10 blocks dependency install scripts by default. I did not inspect every transitive package.
- `sw.js` says Workbox 7.4.0 while the lockfile says 7.4.1. The installed 7.4.1 `workbox-core` carries that 7.4.0 marker itself, so this is not a mismatch.

**Secrets:** none seen in `sw.js`, the Vite config, `index.html` or the smoke script.

**`check-image.sh`:** apart from finding 1, the new section is safe. It runs inside the `--network none` container and takes no outside input.

## Not verified
- The real image, `docker exec` quoting and PNG checkout: only the CI `image` job can prove these.
- Cloudflare's live cache behaviour: Ming's post-release header check covers it.
- A real sign-in with the worker active: impl-log says Identity was unreachable from that session.

## Follow-ups (out of scope)
- After another tab applies an update, an old tab may fail to load a chunk it had not loaded yet, such as the photo worker. Already in impl-log; this affects availability, not security.

## Attempt 2

# Security re-check: F-1001, attempt 2

**No 🔴 blockers and no new 🟡.** Findings 1 and 2 are both resolved. There are two optional 💭 notes.

This was a static check with Read/Grep only. I did not run the script, a browser or Docker, and I had no `git diff`, so I did not confirm that only the two named files changed. The run results cited below come from impl-log and review.md.

## Finding 1 (🟡, recovery release failed the image check): resolved
`/home/user/TuDoCuaTui/scripts/check-image.sh:162-165`
- The condition is the one I asked for. The plugin's removal worker (`node_modules/vite-plugin-pwa/dist/index.js:173-197`) contains `self.registration.unregister()` and not `version.txt`, so it passes.
- impl-log records the extracted `node -e` body exiting 0 on both a normal and a `selfDestroying` build.
- The new lines contain no single quotes, so the shell quoting is intact. The whole script in a real image is still unproven until the CI `image` job runs.

## Does the relaxed condition let a bad ordinary worker through?
**No, not for workers this build generates.**
- An ordinary worker could skip the `index.html` rule only by containing the exact text `self.registration.unregister()`. I searched the current `dist/sw.js`: it has no such text, and it does contain `index.html`.
- An ordinary worker without `index.html` still fails, and so does a missing `sw.js`. impl-log shows exit 1 for both.
- The `version.txt` ban, status, content type and `no-cache` checks still apply to both kinds of worker.
- **Limit:** this is a text match, not a behaviour test. A hand-written worker containing that text would pass, but the project has none.

## Finding 2 (💭, recovery worker and open token pages): resolved
`/home/user/TuDoCuaTui/README.md:98-101`
- The README now warns that the token can return to the address bar and says what to do. review.md reproduced this on `/reset-password`.

## Is the README text accurate?
**Yes in substance.** The plugin code confirms that the worker unregisters itself, navigates the tabs it controls to `client.url`, and deletes the caches. The advice to close the tab and reopen the email link is sound.

## Notes (optional, do not block)
- 💭 **"That reload" is slightly loose for a token tab** (`README.md:100`). When only the `#token=…` part differs, the browser normally changes the address without reloading the page. This fits review.md, where the token was still showing about 4 seconds later. Closing the tab also does not remove the URL from browser history. The token is not sent to the server through the fragment. Optional rewording: "The worker sends each tab to its original URL, so an open verify or reset page can get its one-time token back in the address bar (and browser history)."
- 💭 **A removal release passes silently** (`check-image.sh:163`). If `selfDestroying: true` were left on by mistake, CI would stay green and the PWA would be removed. That follows from allowing recovery releases and exposes no data. Optional fix, after line 163: `if (removal) console.log("::warning::pwa: /sw.js is the self-destroying removal worker");`

## Follow-ups
None new.
