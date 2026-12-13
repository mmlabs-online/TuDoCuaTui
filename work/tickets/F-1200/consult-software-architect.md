# Consult — software-architect — F-1200 (2026-12-13, batch 2026-12-13-1)

## Findings (F-1200, architecture consult)
- **Verifier** `/home/user/TuDoCuaTui-b-F-1200/server/identity.js:132-142`: today `roles` only has to contain any `tudocuatui:<x>` entry (prefix check). It returns `{ ok: true, userId, email }`. The `AuthResult` typedef is in `server/auth.js:7`.
- **Wiring** `server/app.js:145-158`: the result of `auth.authenticate` becomes `handleApi({ userId, email, ownerSub, ... })`. `ownerSub` comes from config, not the token. Every exemption is built from `ownerSub` alone (`app.js:62-99`: limiter, the in-flight slot counters, `photoQuota`, weather). So the admin role cannot reach an exemption as long as `isAdmin` is never fed into those factories. That covers AC4 by design, but it still needs a test.
- **Gate** `server/api.js:155-160`: one `!isOwner(userId, ownerSub)` check covers all of `/api/admin/*` before route matching. Each handler then checks `isOwner` again: `server/ai/adminRoutes.js:46`, `server/ai/adminCreditRoutes.js:39`, `server/ai/characterRoutes.js:69`. All three would have to change, or admins still get 403.
- **`server/me.js`**: `isOwner()` plus `meBody()` returning `role: "owner" | "user"`.
- **"Raise the cap"**: no route exists. `MONTHLY_CAP_MICRO_USD` is a constant in `server/ai/spend.js`, and `GET /api/admin/spend` only reads it. Nothing to gate now. `PUT /api/admin/credits/settings` sets grant amounts, not the cap, so admins may use it (OQ-36 default).
- **Client**: there is no `AuthMe` type. The type is `AdminMe` in `src/data/aiAdmin.ts:35`, and the parser at `:162` rejects anything but owner/user. `aiAdmin.test.ts:39-40` currently asserts that `role: "admin"` is rejected. `useIsOwner.ts:11` checks `role === "owner"`. `App.tsx:78,155,344` use it to show the admin entry and modal. `AdminModal.tsx:27-34` always renders every section, `KeysSection` included.

## Recommendations
1. **Verifier (AC2)**: add `isAdmin: Array.isArray(roles) && roles.some(r => r === "tudocuatui:admin")` (exact match) to the ok result and to the `AuthResult` typedef. Keep the existing membership check unchanged, so an admin-only token still passes it.
2. **Plumbing**: pass `isAdmin: result.isAdmin === true` through `app.js` into `handleApi`. Put the policy in `server/me.js`: `canAdmin(userId, ownerSub, isAdmin) = isOwner(...) || isAdmin === true`, and `roleOf(...)` returning `"owner"` first, then `"admin"`, then `"user"`. The owner wins even when the owner also has the role (AC3, AC5). Never pass `isAdmin` to the limiter, slot or quota factories (AC4, OQ-37).
3. **Gate in `api.js:156`**: use `canAdmin`. In the handlers, replace `isOwner` with `canAdmin` in the credit and character handlers. In `adminRoutes.js`, use `canAdmin` at the top and add an `isOwner` check only for PUT and DELETE on `:provider`, so GET list and POST test stay open to admins. Name owner-only routes explicitly, e.g. an `OWNER_ONLY` route+method set or a `requireOwner` helper, so a future cap-raise route plugs in. Do not add that route now (R7). The `meBody` signature gains `isAdmin`.
4. **Client**: widen `AdminMe.role` to include `"admin"` and update the parser. Replace `useIsOwner` with a hook that returns the role (e.g. `useAdminRole` giving `{ canAdmin, isOwner }`), or keep `useIsOwner` and add `useCanAdmin`. Either way, use one `me()` call, not two. The admin entry in `App.tsx` uses `canAdmin`. `AdminModal` gets an `isOwner` prop. `KeysSection` hides or disables its replace/delete controls for non-owners (listing and test stay). The server is the real guard; the UI only follows it.
5. **Tests to extend**:
   - `server/identity.test.ts` (~231-250): add `tudocuatui:admin` giving `isAdmin` true; `tudocuatui:admin2`, `other:admin`, `TUDOCUATUI:ADMIN` and `tudocuatui:admin ` giving false. Update the existing `toEqual` ok-results to include the new field.
   - `server/test/auth.ts`: give `headerAuth`/`fixedAuth` an `isAdmin` option, e.g. `x-test-admin: 1`.
   - `server/me.test.ts`: all three roles.
   - `server/api.test.ts` / `server/app.test.ts`: the gate. Admin non-owner passes; member gets 403; owner without the role passes.
   - `server/ai/adminRoutes.test.ts`: admin PUT/DELETE give 403, GET/test give 200.
   - `server/ai/adminCreditRoutes.test.ts` and `characterRoutes.test.ts`: admin passes.
   - AC4: in `app.test.ts`, an admin non-owner hits the shared upload or AI slot limit and gets refused while the owner does not.
   - Client: `src/data/aiAdmin.test.ts` (flip line 39), `src/features/admin/useIsOwner.test.tsx`, `src/App.test.tsx:144-151` (add an admin case), `src/features/admin/AdminModal.test.tsx` (an admin sees no key replace/delete).

## Risks
- Missing one of the three handler-level `isOwner` checks means admins get 403 on some routes. Cover every admin route with an admin test.
- Accidentally granting key replace/delete to admins. Test PUT and DELETE for admin explicitly.
- Role removal only takes effect at token renewal, up to 12 h (D46, OQ-38). Document it in `server/README.md`, at lines 48 and 58, which still say "owner only".
- The ticket says plan-approval is needed. This change is not in the High paths of CLAUDE.md (auth is `src/features/auth/**`), but it is security-relevant.

## Open questions
- Should POST `/api/admin/ai-keys/:provider/test` stay open to admins? It makes a provider call with the shared key. The OQ-36 default names only replace and delete as owner-only.
- In `KeysSection`, should the replace/delete controls be hidden for admins, or shown disabled with a note? This needs Vietnamese copy (R6).
- Does `characterRoutes` (paid generation) count as an "other admin action" open to admins? By default yes. Its slot counter (`app.js:80`) already has no exemption.
