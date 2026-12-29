Verdict: PASS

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

## Attempt 2 — 2026-12-29
Verdict: PASS

Both attempt 1 issues are fixed, the image check stays strict for ordinary builds, and nothing else changed.

### What changed since attempt 1
- `git diff --name-only cdd866c..HEAD` (attempt 1 code to now): `README.md`, `scripts/check-image.sh` and ticket files only.
  No file in `src/`, `server/`, `public/` or `db/`, and no build config, dependency or lockfile, changed.
- Both files are in the plan; `check-image.sh` is a High path the plan names.

### Checks (run by reviewer)
- `pnpm format:check` — "All matched files use the correct format."
- `pnpm typecheck` — exit 0
- `pnpm build` — exit 0; `precache 5 entries (516.59 KiB)`. `dist/` is a normal build.
- `pnpm test` — `Test Files 214 passed | 29 skipped (243)`, `Tests 3111 passed | 522 skipped (3633)`, exit 0 (matches impl-log).
  The skipped tests are the DB suite: **not re-run**. It passed at attempt 1 (3633 of 3633), and the diff above touches
  nothing it covers.
- `bash -n scripts/check-image.sh` — exit 0. The whole script was **not** run (no Docker).

The `node -e` body was extracted from the committed script (28 lines, no single quotes) and run against the local Node
server, with builds made in scratch copies of HEAD outside the repo:

| `sw.js` served | Exit |
|---|---|
| Normal build (`self.registration.unregister()` occurs 0 times) | 0 |
| `selfDestroying` build, no `watchForUpdate` (occurs once, no `index.html`) | 0 |
| Missing | 1 |
| Empty | 1 |
| Normal, `index.html` renamed | 1 |
| Normal plus `version.txt` | 1 |
| Removal plus `version.txt` | 1 |

### Attempt 1 issues
- [x] Issue 1, image check rejects the removal release — fixed at `scripts/check-image.sh:162-165` as instructed; table above.
- [x] Issue 2, README token side effect — fixed at `README.md:100-101`; it matches the generated worker, which calls
  `client.navigate(client.url)`.

### Acceptance criteria
"Carried over" means proven at attempt 1 and not repeated, because the app and server code did not change.
- [x] Manifest, icons, active worker, no installability errors — carried over (Playwright); the table's normal build also
  re-checks the manifest, icons and headers
- [ ] Installs on Android Chrome and iOS Safari, opens standalone — not the reviewer's to verify: Ming after release (M-87)
- [x] Icon, theme colour and splash background match the design — carried over; `theme.test.ts` and `pwaAssets.test.ts` pass again
- [x] Shell from cache; no server shows the unavailable screen — carried over (Playwright)
- [x] Worker never handles API, health, version or token pages — carried over (built `sw.js` read, Playwright)
- [x] Installed app and open tab reach the new version, no automatic reload — carried over (two-tab run)
- [x] All checks pass — evidence: above. The CI `image` job is still to run and must be green before merge; it is the only
  proof of the script inside the real image.

### Issues
None.

### Rules (CLAUDE.md)
No violations found.

### Blockers from review agents
None. The attempt 2 section of `security-review.md` marks both findings resolved, with two optional 💭 notes.

### Nits (do not block)
- 💭 `scripts/check-image.sh:163`: the check now also passes if `selfDestroying: true` is left on by mistake. That follows from
  allowing the recovery release. A `::warning::` line when `removal` is true would make it visible in CI.
- 💭 `README.md:100`: "That reload" is loose for a token tab, where only the fragment may change.

### Follow-ups (out of scope)
- A failed build with `selfDestroying: true` reports `ENOENT ... dist/sw.js` and hides the real error (from impl-log, not
  reproduced here).
- The attempt 1 follow-ups still stand.

### Ming verification after merge
- M-87 in `work/ming-todo.md`, unchanged from attempt 1.
