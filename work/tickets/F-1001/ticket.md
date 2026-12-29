# F-1001: Installable PWA

| Field | Value |
|---|---|
| State | DONE |
| Priority | P0 |
| Size | M |
| Areas | architecture, ui, security |
| Gate | plan-approval |
| Depends on | — |
| Needs Ming | — |
| Attempts | 2 |
| Created | 2026-12-29 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/180 |

## Goal
Ming can install the app on the phone's home screen, where it opens full screen with its own icon and starts fast
because the app shell is cached.

## Scope reference
`docs/feature-list.md` E10, F-1001: "Manifest, icons and a service worker (`vite-plugin-pwa`); app-shell caching.
Splash screen and theme colour match the design." **AC:** "Lighthouse PWA 'installable' passes; installs on iOS Safari
and Android Chrome." Decisions: D44 (no offline or demo data), D36 (token pages).

## Scope
- Web app manifest: name "Tủ đồ của tôi", Vietnamese, standalone display, colours from the design.
- Icons for Android (192, 512, maskable) and iOS (`apple-touch-icon`), plus the tags `index.html` needs.
- Service worker from `vite-plugin-pwa` that precaches the built app shell only.
- A safe update path: a new release replaces the old shell without losing what the user is typing.
- Server caching headers that let browsers and Cloudflare pick up a new service worker and manifest.

## Out of scope
- Showing the wardrobe offline or caching API responses and photos (F-1003).
- Push notifications, and an in-app "install" button (not in the feature list).

## Acceptance criteria
- [x] The production build serves a valid manifest, icons and an active service worker, and Chrome reports no
      installability errors.
- [ ] The app installs from Android Chrome and iOS Safari and opens standalone (Ming's check on real phones after release).
- [x] The icon, theme colour and splash background match the design.
- [x] After the first visit the app shell loads from the cache. With no server, the app shows the existing
      "server unavailable" screen with retry, never stored or demo data (D44).
- [x] The service worker never caches or answers `/api/**`, `/healthz`, `/readyz` or `/version.txt`, and never answers
      navigations to `/verify-email` and `/reset-password`.
- [x] After a new release, an installed app and an open tab move to the new version, and unsaved input is not lost by an
      automatic reload.
- [x] All checks pass.

## Technical notes
- Files: `vite.config.ts`, `index.html`, `public/`, `src/main.tsx`, `package.json`, `pnpm-lock.yaml`,
  `server/static.js` (High path, hence the gate) and tests. `scripts/check-image.sh` (also High) if the image smoke
  test should cover the new files.
- `cacheControlFor` in `server/static.js` sends no `Cache-Control` for a root-level `sw.js` or `.webmanifest`. A `.js`
  file without one may be cached by Cloudflare or the browser and delay updates, so both need `no-cache`.
- `serveStatic` answers an unknown path with `index.html`, so a missing `sw.js` returns HTML with status 200.
  The tests must check content type, not only status.
- `/verify-email` and `/reset-password` get `Referrer-Policy: no-referrer` from the server. A cached shell would answer
  without that header, so these navigations must go to the network.
- `server/http.js` CSP already has `worker-src 'self'`, and the manifest falls under `default-src 'self'`. The service
  worker registration must not be an inline script (`script-src` has no `'unsafe-inline'`).
- `src/index.css:1` loads fonts from Google Fonts. Offline they fall back to system fonts unless the plan says otherwise.
- `vite-plugin-pwa` 2.0.0 declares support for Vite 8. It is named in the feature list, so it is not a stack change.
- The only icon today is `public/favicon.png` at 96x96, too small to scale up to 512.
- The app has its own light/dark switch (`src/lib/theme.ts`), and the manifest holds only one colour set.
- Scope wording to confirm: recent Lighthouse versions no longer have a PWA category, so criterion 1 uses Chrome's
  installability check instead of the Lighthouse score.

Open questions (defaults for the plan; Ming confirms at plan approval):
1. Which icon? Default: redraw the current favicon mark at high resolution. Ming can supply other artwork.
2. How does an update apply? Default: a small "Có bản mới" notice with a reload button, never an automatic reload.

## Test plan
- Unit: `server/static.js` headers and content types; the service worker's allow and deny rules; the update notice.
- One-off Playwright check on the production build: installability, second load from cache, server down, an update from
  an old build to a new one, token pages; 390px, light and dark.
- Manual (Ming, after release): install on iPhone and Android, open, sign in, take a photo.

## Notes / answers from Ming

- 2026-12-29: Plan approved (Ming: "Duyệt plan F-1001"), with all five defaults: orange shirt icon, "Có bản mới" notice, plain iOS launch screen, light Android splash, roll-forward recovery.

## Handoff

### 2026-12-29 — claude — BLOCKED
- Agent calls: 3 (software-architect 70k tokens, frontend-developer 133k, planner usage not reported)
- Done: two consults and the plan (READY).
- In progress / next: Ming approves the plan (M-86), then implement, review and PR.
- Gotchas: new PNGs would go to Git LFS without an exemption; the first PWA release cannot be undone by an image rollback alone.

### 2026-12-29 — claude — DONE
- Agent calls: 6 since approval (implementer ×2 126k + 46k tokens, reviewer ×2 107k + not reported, security auditor ×2 90k + 42k); the planner used 129k before approval
- Done: manifest, icons, app-shell service worker, update notice, server cache headers, image check; review PASS on attempt 2.
- In progress / next: Ming merges the PR once CI is green, releases, then does M-87 (Cloudflare headers, both phones).
- Gotchas: worked on the session's designated branch, not `ticket/F-1001`. An image rollback alone does not remove the service worker (README).
