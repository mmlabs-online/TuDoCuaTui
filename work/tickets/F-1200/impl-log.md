## Attempt 1 — 2026-12-13

### Files touched
| File | Required because |
|---|---|
| server/identity.js | `isAdmin` (exact `tudocuatui:admin`) on the ok result; membership unchanged (AC1, AC2) |
| server/auth.js | `AuthResult` type gains `isAdmin` |
| server/me.js | `canAdmin`, `roleOf`, `OWNER_ONLY_ROUTES`, `isOwnerOnlyRoute`; `meBody` uses `roleOf` (AC3, AC5) |
| server/app.js | passes `isAdmin: result.isAdmin === true` to `handleApi`; no limiter/slot/quota factory touched (AC4) |
| server/api.js | admin gate uses `canAdmin`; owner-only gate for PUT/DELETE ai-keys/:provider; isAdmin plumbed to admin handlers and `meBody` |
| server/ai/adminRoutes.js | `canAdmin` top check; PUT/DELETE `isOwner` second layer (OQ-36) |
| server/ai/adminCreditRoutes.js | `canAdmin` instead of `isOwner` |
| server/ai/characterRoutes.js | `canAdmin` instead of `isOwner` |
| server/README.md | role values, admin-or-owner permissions, role removal at renewal |
| server/test/auth.ts | `x-test-admin` header, `fixedAuth` isAdmin param, `OWNER_D` |
| server/app.test.ts | auth stub gains `isAdmin` (type); new identity-auth end-to-end tests |
| server/identity.test.ts, server/me.test.ts | verifier and policy-helper tests |
| server/ai/adminRoutes.test.ts, adminCreditRoutes.test.ts, characterRoutes.test.ts, tagPhoto.test.ts | admin non-owner cases |
| src/data/aiAdmin.ts (+ .test.ts) | `AdminRole` type; parser accepts `admin` |
| src/features/admin/useAdminRole.ts (+ .test.tsx) | replaces `useIsOwner.ts` / `.test.tsx` (deleted) |
| src/App.tsx (+ App.test.tsx) | entry/modal gated on `canAdmin`; `isOwner` passed to modal |
| src/features/admin/AdminModal.tsx (+ .test.tsx), KeysSection.tsx, copy.ts | eyebrow by role; Set/Replace hidden for non-owner admin with note |

### Tests added / changed
- server/identity.test.ts › isAdmin only for the exact tudocuatui:admin role (+ toEqual updates)
- server/me.test.ts › roleOf, canAdmin, meBody, isOwnerOnlyRoute, static no-exemption check
- server/app.test.ts › identity auth: me roles; member/admin2/other:admin 403; admin gate + PUT/DELETE 403; owner with member only
- server/ai/adminRoutes.test.ts, adminCreditRoutes.test.ts, characterRoutes.test.ts (route + handler second layer), tagPhoto.test.ts (admin gets ai_busy)
- src/data/aiAdmin.test.ts, useAdminRole.test.tsx, App.test.tsx, AdminModal.test.tsx

### Checks (actual output summary)
- typecheck: exit 0
- format:check: all matched files use the correct format
- test: with TEST_DATABASE_URL set, 3010 tests; first run 1 failed (my static-file path in me.test.ts, fixed), re-run of me.test.ts 9 passed. Full suite not re-run after the fix; no BUG-018 flake seen.
- build: exit 0

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- Manual 390px / dark-mode check of the admin modal as a non-owner admin (R9) is left for Ming.

### Scope self-check
- Could the diff be smaller? No.
