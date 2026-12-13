# Security review — F-1200

## Attempt 1

## Security review: F-1200, attempt 1. Verdict: PASS, no blockers

I read the code only. I did not run git diff or the checks because I had no Bash access. I did not read any `.env*` file.

### Findings

🟢 **Role check is an exact match and fails closed.** `/home/user/TuDoCuaTui-b-F-1200/server/identity.js:13,143`: `isAdmin` is computed only when `roles.some((r) => r === "tudocuatui:admin")` matches. That runs after signature, `iss`/`aud`/`typ`, `email_verified` and membership checks. A `roles` value that is not an array is rejected earlier with `no_role` (lines 134-140). `===` rules out case, whitespace and prefix variants such as `admin2` and `administrator`. The pass-through is straight: `createIdentityAuth` (identity.js:160) → `app.js:158` (`result.isAdmin === true`). There is no header, query or body path that can set it. `x-test-admin` exists only in `server/test/auth.ts`, which only tests use (index.js uses `createAuth`). The dev token proxy does not touch roles.

🟢 **`/api/admin` gate.** `/home/user/TuDoCuaTui-b-F-1200/server/api.js:158-167` uses `canAdmin` (`isOwner || isAdmin === true`, me.js:14-16) before route matching, so unknown admin paths still return 403 for non-admins. All three handlers repeat the same check: adminRoutes.js:52, adminCreditRoutes.js:40, characterRoutes.js:69.

🟢 **Owner-only key routes have two layers.** In the router, api.js:183, `isOwnerOnlyRoute(m.route, method)` keys on the exact template `/api/admin/ai-keys/:provider` from match() (api.js:56-57). In the handler, `isOwner` runs before the body is read: adminRoutes.js:80 (PUT) and :105 (DELETE). POST `/test` stays open to admins, as assumption A2 in the plan intends.

🟢 **`isAdmin` does not reach any exemption.** Every limiter, slot, quota and weather factory in `/home/user/TuDoCuaTui-b-F-1200/server/app.js:62-99` takes only `ownerSub`, which comes from config. `rateLimit.js:77` compares against `ownerSub` only. `isAdmin` appears only in the `handleApi` ctx (app.js:158).

🟢 **The server enforces; the client only hides UI.** The client hides Set/Replace for admins who are not the owner, but the server refuses those requests regardless (above). `meBody` only reports the role and grants nothing.

🟡 **An admin can give credits to their own account.** `POST /api/admin/credits/users/:userId/grants` (`/home/user/TuDoCuaTui-b-F-1200/server/ai/adminCreditRoutes.js:107-111`) does not check whether the target is the caller. An admin who is not the owner can therefore give themselves unlimited credits, and the D53 spend cap is the only limit left. Plan assumption A3 accepts admin access to credits, but this self-grant case is not discussed there. Fix for a follow-up: add `if (target === userId && !isOwner(userId, ownerSub)) → 403 forbidden`, or log grants with the actor's role (F-1202 audit). This does not block F-1200.

💭 **Revoking the role takes up to 12 h.** Access ends at the next token renewal (D60/OQ-38). This is accepted and documented. The tokens are bearer tokens, so a leaked admin token stays valid for that whole window.

### Follow-ups
- Decide whether admins may give credits to themselves (see the 🟡 above), and record the decision in `work/decisions.md`.
- Add an audit trail of admin actions with the actor's role (planned in F-1202).
