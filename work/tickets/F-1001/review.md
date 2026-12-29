## Attempt 1 — 2026-12-29
Verdict: REWORK

All checks are green and every acceptance criterion the reviewer can verify is met. The rework is for the recovery path:
the plan makes it the only way to undo the first PWA release, and the image check added in this ticket rejects it.

### Checks (run by reviewer)
- `pnpm format:check` — "All matched files use the correct format." (522 files)
- `pnpm typecheck` — exit 0
- `pnpm test` — `Test Files 243 passed (243)`, `Tests 3633 passed (3633)`, exit 0; own Postgres 16 cluster, port 55434, scram-sha-256 (matches impl-log)
- `pnpm build` — exit 0; `precache 5 entries (516.59 KiB)`, no size warning
- `bash -n scripts/check-image.sh` — ok. The script itself was **not** run (no Docker daemon). Its `node -e` body, confirmed
  identical to the committed text, ran against a local Node server: good build exit 0; LFS pointer icon, missing `sw.js`
  and missing touch icon each exit 1; a `selfDestroying` build exit 1 (Issue 1).
- **Only the CI `image` job can prove:** the Docker build with the new dependency, that `sw.js`, the manifest and the
  icons are in the built image, that `docker exec` quoting works, and that the PNGs survive a CI checkout.

### Acceptance criteria
- [x] Manifest, icons, active worker, no installability errors — evidence: own Playwright run on the real build: worker
  `activated`, scope `/`, `Page.getInstallabilityErrors` `[]`, manifest errors `[]`; `src/test/pwaAssets.test.ts`
- [ ] Installs on Android Chrome and iOS Safari, opens standalone — not the reviewer's to verify: Ming after release (M-87).
  The tags and manifest fields are present and tested.
- [x] Icon, theme colour and splash background match the design — evidence: `icon-512.png` viewed: the header's shirt mark,
  cream on orange; `#f6f1e7` / `#14201b` equal `--bg` at `src/index.css:1386` and `:1403`; `theme.test.ts`, `pwaAssets.test.ts`
- [x] Shell from cache; no server shows the unavailable screen — evidence: own run: second-load document, CSS, JS and
  `AuthRoot` came from the worker, `/healthz` did not; with the server stopped, only "Không kết nối được máy chủ" / "Thử lại"
- [x] Worker never handles API, health, version or token pages — evidence: built `dist/sw.js` read: five precache entries
  (`index.html` and `assets/*`), one navigation route with `allowlist:[/^\/(admin\/?)?(\?|$)/]`, no runtime caching route.
  Own run: `/verify-email`, `/reset-password/`, `/verify-email?x=1` came from the network with `no-referrer`; `/healthz` and
  `/version.txt` came from the network. A real `#token=` link with an update available: token removed from the URL, no notice.
- [x] Installed app and open tab reach the new version, no automatic reload — evidence: own two-tab run with builds v9.0.1
  and v9.0.2: both tabs showed the notice and kept their text; "Tải lại" moved only the clicking tab; the second tab kept its
  text until its own button. Also checked: an update found by a plain reload, and a third release arriving after "Để sau".
- [x] All checks pass — evidence: above. The CI `image` job is still to run.

Screenshots of the notice viewed (390px and desktop, light and dark): clear of the toast, no overflow, hidden under the modal.

### Issues
#### Issue 1 — 🟡 should-fix — recovery
- **Where**: `scripts/check-image.sh:162-163`; `README.md:96-97`
- **Expected**: the recovery release described in README and approved in the plan (`selfDestroying: true`) passes the image
  check, because an image rollback cannot remove the worker.
- **Actual**: the check requires `/sw.js` to contain `index.html`; the self-destroying worker never does. Reproduced with
  the implementer's `buildSD`: exit 1, `::error::pwa: /sw.js must precache index.html and not version.txt`. CI `image` would
  fail on the recovery PR, and `release.yml:120` would stop before opening the deployment PR. Not a 🔴 because CI would show
  it before release, but it would cost time during an incident.
- **Fix instruction**: in the `node -e` body, replace the condition with:
  ```js
  // The removal release (README, "Rollback and the service worker") ships a self-destroying worker.
  const removal = sw.body.includes("self.registration.unregister()");
  if ((!removal && !sw.body.includes("index.html")) || sw.body.includes("version.txt"))
    fail("/sw.js must precache index.html (or remove itself) and not version.txt");
  ```
  Tested here: normal build exit 0, `selfDestroying` build exit 0; the normal `sw.js` does not contain that string. Keep
  the script free of single quotes. Re-run the body on both builds and record it in impl-log.

#### Issue 2 — 🟡 should-fix — recovery documentation
- **Where**: `README.md:98-99`
- **Expected**: the recipe states its effect on an open verify or reset page (D36: the token leaves the address bar).
- **Actual**: the self-destroying worker calls `client.navigate(client.url)` with the tab's original URL. Reproduced: an open
  `/reset-password` tab went back to `/reset-password#token=…`, and the token was still in the address bar when checked about
  4 s later. The fragment is not sent to the server, and this happens only in a recovery release.
- **Fix instruction**: add one bullet to that README section: an open verify or reset page can get its one-time token back
  in the address bar; close that tab and open the email link again. No code change.

### Rules (CLAUDE.md)
No violations found. All changed files are in the plan. High paths changed: `server/static.js`, `server/static.test.ts` and
`scripts/check-image.sh`, all named in the plan. Lockfile: 335 packages added; no existing package entry removed or changed.

### Blockers from review agents
None. `security-review.md` has one 🟡 (Issue 1 here, reproduced); its 💭 2 is Issue 2 here, also reproduced.

### Nits (do not block)
- 💭 `server/static.js` `notFound`: no `Cache-Control` on 404s, so Cloudflare could briefly cache a missing `/sw.js`. Same as `/assets/` today.

### Follow-ups (out of scope)
- After one tab updates, another tab still on the old version can no longer fetch old chunks it has not loaded, such as the
  photo worker, until it reloads (already in impl-log).
- `glob@11.1.0`, a build-time dependency of `vite-plugin-pwa`, is marked deprecated upstream; watch for a plugin update.

### Ming verification after merge
- M-87 in `work/ming-todo.md`: Cloudflare cache headers, install and use on Android Chrome and iPhone Safari, and the update
  notice at the next release.
