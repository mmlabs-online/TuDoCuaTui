## Attempt 1 — 2026-12-13
Verdict: PASS

### Checks (run by reviewer)
- `pnpm typecheck` — exit 0.
- `pnpm format:check` — exit 0.
- `pnpm test` (TEST_DATABASE_URL set) — exit 0; "Test Files 204 passed (204), Tests 3010 passed (3010)". The BUG-018 flake did not trigger on this run (impl-log reported it once; not related to this diff).
- `pnpm build` — exit 0.

### Acceptance criteria
- [x] A token with `tudocuatui:admin` passes `/api/admin/*` except owner-only routes — evidence: `server/identity.js:143` (exact-match `isAdmin`), `server/api.js:158-167` (gate uses `canAdmin`), `server/api.js:183-186` + `server/ai/adminRoutes.js:80-83,105-108` (owner-only PUT/DELETE, two layers); tests `server/app.test.ts` › "admin token passes the admin gate; PUT and DELETE ai-keys 403", `server/ai/adminRoutes.test.ts` › "admin non-owner: list and test 200, PUT and DELETE 403, store untouched", `server/ai/adminCreditRoutes.test.ts` › "passes every credits/spend route", `server/ai/characterRoutes.test.ts` › both new admin cases — all pass.
- [x] Only `tudocuatui:member` gets 403; `tudocuatui:admin2`, `other:admin` etc. do not count — evidence: `server/identity.test.ts` › "isAdmin only for the exact tudocuatui:admin role" (admin2, administrator, other:admin, upper case, padded spaces; `other:admin` alone → `no_role`); `server/app.test.ts` › "member, admin2 and other:admin tokens get 403 forbidden on admin routes" (real verifier, signed tokens) — pass.
- [x] Owner without the admin role passes every admin route, owner-only ones included — evidence: `server/app.test.ts` › "owner with only tudocuatui:member passes the gate, PUT ai-keys included"; existing owner tests in adminRoutes/adminCreditRoutes/characterRoutes still green.
- [x] Admin non-owner gets no rate-limit or quota exemption — evidence: `server/app.js` diff adds `isAdmin` only to the `handleApi` ctx, no limiter/slot/quota factory receives it; `server/ai/tagPhoto.test.ts` › "admin non-owner gets 503 ai_busy while two other users hold both shared slots"; `server/me.test.ts` › static check on rateLimit.js, inflight.js, photoQuota.js, weather.js — pass.
- [x] `/api/auth/me` returns the right role for owner, admin and user; admin entry for admin and owner, owner-only sections only for the owner — evidence: `server/me.js` `roleOf` (owner first); `server/me.test.ts` roleOf/meBody; `server/app.test.ts` › "GET /api/auth/me role: …"; `src/data/aiAdmin.test.ts` › "me accepts role admin"; `src/features/admin/useAdminRole.test.tsx`; `src/App.test.tsx` › "an admin sees the button and the modal with the admin eyebrow"; `src/features/admin/AdminModal.test.tsx` › "a non-owner admin sees keys and Test but no Set/Replace button, and the owner-only note" — pass.

Ming verification after merge (not verified here, carry into the PR):
- M-70: create and grant `tudocuatui:admin` in mmlabs Identity; sign in as a granted non-owner, confirm "Quản trị AI" appears, sections load, Set/Replace key buttons absent; owner account unchanged.
- Revoke the role and confirm access ends at next token renewal (≤ 12 h, D46/OQ-38).
- Admin modal at 390px and dark mode as the admin account (R9).

### Issues
None.

### Rules (CLAUDE.md)
No violations found. R1: client still goes through `AiAdminClient`, no new fetch. R3: nothing new in client env. R6: new copy only in `src/features/admin/copy.ts`. R7: implementation commit 3549e42 touches exactly the plan's file list. R8: new pure logic (`canAdmin`, `roleOf`, `isOwnerOnlyRoute`, verifier `isAdmin`, parser, hook) has unit tests. R9: existing classes only; manual 390px/dark check listed for Ming. E12 privacy boundary: no response shapes change.

### Blockers from review agents
None (to be filled by the orchestrator from security-review.md).

### Nits (do not block)
- `git diff origin/main...HEAD` also shows `work/backlog.md`, `work/batches/2026-12-13-1.md` and new `work/tickets/F-1201.4|F-1201.5|F-1202.2/ticket.md` from orchestrator commits (bae4a0f, b3b0863) on this branch. Not implementer work, but CLAUDE.md/D16 says the board changes only on `main`; the orchestrator should make sure these land on `main` rather than via this PR (or are expected to conflict-free squash).
- `server/api.js` owner-only gate and the `adminRoutes.js` PUT/DELETE layer log different event names (`admin` vs `admin_ai_keys`) for the same refusal; harmless, the router one always fires first.

### Follow-ups (out of scope)
- None.
