Status: READY

# Plan — F-1200: Admin role from mmlabs Identity

## Scope summary
`docs/feature-list.md` E12, F-1200 (lines 504-515):
> - The token verifier (`server/identity.js`) also returns whether the token's `roles` claim contains exactly `tudocuatui:admin`. Today it only checks that some `tudocuatui:` role exists, and `tudocuatui:member` is the only role defined in Identity.
> - `/api/admin/*` is allowed for an admin or the owner; everyone else gets 403 as now. Owner-only routes (OQ-36) stay 403 for an admin who is not the owner.
> - `GET /api/auth/me` returns `role: "owner" | "admin" | "user"`; the client shows the admin entry for owner and admin (`useIsOwner` becomes an admin check, with a separate owner check for owner-only sections).
> - Owner exemptions from rate limits and quotas (D38) stay tied to `TUDO_OWNER_SUB` only; the admin role grants no exemption (OQ-37 default) and no exemption from the spend cap (D53).
> - The privacy boundary of E12 applies to every admin, owner included.

`work/decisions.md`:
> D60: An account is admin when its access token's `roles` claim contains exactly `tudocuatui:admin` [...] The owner (`TUDO_OWNER_SUB`) stays admin too. `/api/admin/*` is allowed for admin or owner; `GET /api/auth/me` returns `owner`, `admin` or `user`. Owner exemptions (D38) and owner-only actions are not extended to the admin role [...] Role removal takes effect at token renewal (≤ 12 h, D46) unless OQ-38 changes it.
> D61: OQ-36 AI key replace/delete and raising the cap stay owner-only; OQ-37 exemptions stay with the owner only; OQ-38 role removal takes effect at token renewal (≤ 12 h).

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | A token with `tudocuatui:admin` passes `/api/admin/*` except owner-only routes | `server/identity.test.ts` › "isAdmin only for the exact tudocuatui:admin role"; `server/app.test.ts` › identity auth › "admin token passes the admin gate; PUT/DELETE ai-keys 403"; `server/ai/adminRoutes.test.ts` › "admin non-owner: list and test 200, PUT and DELETE 403, store untouched"; `server/ai/adminCreditRoutes.test.ts` › "admin non-owner passes every credits/spend route"; `server/ai/characterRoutes.test.ts` › "admin non-owner: GET admin characters 200 and generate passes the gate" + handler second layer with `isAdmin: true` |
| 2 | Only `tudocuatui:member` → 403; `tudocuatui:admin2`, `other:admin` and similar do not count | `server/identity.test.ts` (isAdmin false for `tudocuatui:admin2`, `other:admin`, `TUDOCUATUI:ADMIN`, `tudocuatui:admin `, `"tudocuatui:admin"` as a string not array, `tudocuatui:administrator`); `server/app.test.ts` › identity auth › "member, admin2 and other:admin tokens get 403 on /api/admin/spend" (real verifier, end to end) |
| 3 | The owner without the admin role passes every admin route, owner-only ones included | `server/app.test.ts` › identity auth › "owner with only tudocuatui:member passes the gate, PUT ai-keys included"; existing owner tests in `adminRoutes.test.ts`, `adminCreditRoutes.test.ts`, `characterRoutes.test.ts` stay green (headerAuth default isAdmin false) |
| 4 | An admin who is not the owner gets no rate-limit or quota exemption | `server/ai/tagPhoto.test.ts` › "admin non-owner gets 503 ai_busy while two other users hold both shared slots"; `server/me.test.ts` › "static: rateLimit.js, inflight.js, photoQuota.js, weather.js never mention isAdmin or tudocuatui:admin" |
| 5 | `/api/auth/me` returns the right role for owner, admin and user; admin entry for admin and owner, owner-only sections only for the owner | `server/me.test.ts` (meBody / roleOf, all three roles, owner wins over admin); `server/app.test.ts` › identity auth › "GET /api/auth/me role owner/admin/user"; `src/data/aiAdmin.test.ts` (accepts `admin`, still rejects `superuser`); `src/features/admin/useAdminRole.test.tsx`; `src/App.test.tsx` › "an admin sees the button and the modal with the admin eyebrow"; `src/features/admin/AdminModal.test.tsx` › "a non-owner admin sees keys and Test but no Set/Replace key button, and the owner-only note" |

## Ming verification after merge
- Ming step M-70 (create and grant `tudocuatui:admin` in mmlabs Identity), then: sign in with a granted non-owner account, confirm the "Quản trị AI" entry appears, sections load, and the key Set/Replace buttons are absent; confirm on the owner account that nothing changed.
- Revoke the role and confirm access ends at the next token renewal (≤ 12 h, D46/OQ-38).
- Admin screen at 390px and dark mode with the admin account (R9).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/identity.js` (lines 132-142, typedef line 77) | Add `isAdmin` (exact `tudocuatui:admin` match) to the ok result; membership check unchanged | AC1, AC2 | Yes (`server/**`) |
| `server/auth.js` (line 7) | `AuthResult` ok branch gains `isAdmin: boolean` | Type for the new field | Yes |
| `server/me.js` | Add `canAdmin`, `roleOf`, `OWNER_ONLY_ROUTES`, `isOwnerOnlyRoute`; `meBody` takes `isAdmin` and uses `roleOf` | Single place for the admin policy; AC3, AC5 | Yes |
| `server/app.js` (lines 154-158) | Pass `isAdmin: result.isAdmin === true` to `handleApi`; nothing else (no factory gets it) | Plumbing; AC4 by design | Yes |
| `server/api.js` (lines 15, 104-160, 185-221, 235) | ctx gains `isAdmin`; gate uses `canAdmin`; owner-only gate after method/origin checks; pass `isAdmin` to the three admin handlers; `meBody({ ..., isAdmin })` | AC1-AC3, AC5 | Yes |
| `server/ai/adminRoutes.js` (lines 1-49, PUT/DELETE branches) | Top check `canAdmin`; PUT and DELETE `:provider` additionally `isOwner` (second layer); header comment updated | AC1, OQ-36 | Yes |
| `server/ai/adminCreditRoutes.js` (lines 13-39) | `isOwner` → `canAdmin(userId, ownerSub, isAdmin)`; ctx typedef gains `isAdmin` | AC1 | Yes |
| `server/ai/characterRoutes.js` (lines 12, 56-69) | Same for `handleAdminCharacters` | AC1 | Yes |
| `server/README.md` (line 48, lines 58-67, admin characters rows) | `/api/auth/me` role values; "Owner only" → "Admin or owner" except PUT/DELETE ai-keys; note role removal ≤ 12 h | Docs match behaviour (consult risk) | Yes (`server/**`) |
| `server/test/auth.ts` | `headerAuth`: `x-test-admin: 1` → `isAdmin: true` (else false); `fixedAuth(userId, email, isAdmin = false)`; add `OWNER_D` constant for tests needing a fourth id | Test plumbing | Yes |
| `server/identity.test.ts` (lines 98-117, 231-251) | ok `toEqual`s gain `isAdmin: false`; new isAdmin cases | AC1, AC2 | Yes |
| `server/me.test.ts` | roleOf / canAdmin / meBody three roles; isOwnerOnlyRoute; static no-exemption check | AC4, AC5 | Yes |
| `server/app.test.ts` (identity auth block, from line 260) | End-to-end gate and `/api/auth/me` tests with signed tokens | AC1-AC3, AC5 | Yes |
| `server/ai/adminRoutes.test.ts` | Admin non-owner case | AC1, OQ-36 | Yes |
| `server/ai/adminCreditRoutes.test.ts` | Admin non-owner case | AC1 | Yes |
| `server/ai/characterRoutes.test.ts` (line 173-193 and new) | Handler direct-call ctx gains `isAdmin`; admin cases | AC1 | Yes |
| `server/ai/tagPhoto.test.ts` (near line 583) | Admin non-owner refused at the shared slot limit | AC4 | Yes |
| `src/data/aiAdmin.ts` (lines 32-36, 156-166) | `AdminMe.role` adds `"admin"`; export `type AdminRole`; parser accepts `admin` | AC5 | No |
| `src/data/aiAdmin.test.ts` (lines 24-41) | Flip the `admin` rejection to acceptance; keep a reject case with another string | AC5 | No |
| `src/features/admin/useAdminRole.ts` (new, replaces `useIsOwner.ts`) | `useAdminRole(client): { canAdmin: boolean; isOwner: boolean }`, one `me()` call, fails closed | AC5 | No |
| `src/features/admin/useIsOwner.ts` | Delete (replaced) | AC5 | No |
| `src/features/admin/useAdminRole.test.tsx` (new, from `useIsOwner.test.tsx`) | Port the four existing cases; add admin case | AC5 | No |
| `src/features/admin/useIsOwner.test.tsx` | Delete (ported) | — | No |
| `src/App.tsx` (lines 20, 78, 155, 344-345) | Use `useAdminRole`; entry and modal gated on `canAdmin`; pass `isOwner` to `AdminModal` | AC5 | No (hotspot) |
| `src/App.test.tsx` (lines 130-156) | Add admin case | AC5 | No |
| `src/features/admin/AdminModal.tsx` | Prop `isOwner: boolean`; eyebrow by role; pass `canEditKeys={isOwner}` to `KeysSection` | AC5 | No |
| `src/features/admin/AdminModal.test.tsx` (lines 50-68) | `open(client, { isOwner = true })`; new admin test | AC5 | No |
| `src/features/admin/KeysSection.tsx` (lines 27, 132-150, 151-193) | Prop `canEditKeys: boolean`; when false hide Set/Replace button and edit form, show `COPY.keys.ownerOnly`; Test stays | AC5, OQ-36 | No |
| `src/features/admin/copy.ts` (lines 7, 23-36) | Add `eyebrowAdmin: "QUẢN TRỊ VIÊN"`, `keys.ownerOnly: "Chỉ chủ sở hữu mới đặt hoặc thay key."` | R6 | No |

## Data model / migration
None. No schema change; the role lives only in the token.

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/auth/me` | — | `{ id, email, role: "owner" \| "admin" \| "user" }` | 200, 405 | any signed-in user |
| GET | `/api/admin/ai-keys` | unchanged | unchanged | 200, 403, 503 | admin or owner |
| PUT | `/api/admin/ai-keys/:provider` | unchanged | unchanged | 200, 400, 403, 503 | **owner only** |
| DELETE | `/api/admin/ai-keys/:provider` | unchanged | unchanged | 200, 400, 403, 503 | **owner only** |
| POST | `/api/admin/ai-keys/:provider/test` | unchanged | unchanged | 200, 4xx, 403, 503 | admin or owner (A2) |
| GET, PUT | `/api/admin/credits/settings` | unchanged | unchanged | unchanged + 403 | admin or owner (A3) |
| GET | `/api/admin/credits/pending` | unchanged | unchanged | unchanged | admin or owner |
| POST | `/api/admin/credits/pending/:userId/approve` | unchanged | unchanged | unchanged | admin or owner |
| POST | `/api/admin/credits/users/:userId/grants` | unchanged | unchanged | unchanged | admin or owner |
| GET | `/api/admin/spend` | unchanged | unchanged | unchanged | admin or owner |
| GET | `/api/admin/characters` | unchanged | unchanged | unchanged | admin or owner |
| POST | `/api/admin/characters/:id/generate` | unchanged | unchanged | unchanged | admin or owner (A4) |

Owner-only refusals return the same body as today, 403 `{ error: { code: "forbidden" } }` (no new error code, A6); log `{ event: "admin", id, code: "owner_only" }`.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/identity.test.ts` › "happy path…" / "ok result carries email…" (update `toEqual` with `isAdmin: false`) | regression |
| `server/identity.test.ts` › "isAdmin only for the exact tudocuatui:admin role": `["tudocuatui:admin"]` → ok + isAdmin true (admin-only token still passes membership); `["tudocuatui:member","tudocuatui:admin"]` → true; `["tudocuatui:admin2"]`, `["tudocuatui:administrator"]`, `["tudocuatui:member","other:admin"]`, `["tudocuatui:member","TUDOCUATUI:ADMIN"]`, `["tudocuatui:member","tudocuatui:admin "]`, `["tudocuatui:member"," tudocuatui:admin"]` → ok + isAdmin false; `["other:admin"]` alone → `no_role` | AC1, AC2 |
| `server/me.test.ts` › "roleOf: owner wins over the admin flag; admin; user; ownerSub null + isAdmin true -> admin" | AC3, AC5 |
| `server/me.test.ts` › "canAdmin: owner true, isAdmin true true, else false; non-boolean truthy isAdmin is false" | AC1, AC3 |
| `server/me.test.ts` › "meBody returns exactly {id,email,role} for all three roles" | AC5 |
| `server/me.test.ts` › "isOwnerOnlyRoute: PUT/DELETE ai-keys/:provider true; GET ai-keys, POST test, credits, spend, characters false" | OQ-36 |
| `server/me.test.ts` › "static: rateLimit.js, inflight.js, photoQuota.js, weather.js never match /isAdmin\|tudocuatui:admin/" (read sources like `server/ai/spend.test.ts:114`) | AC4 |
| `server/app.test.ts` › identity auth › "GET /api/auth/me role: member -> user, admin -> admin, owner (ownerSub = SUB) with member -> owner, owner with admin -> owner" | AC5 |
| `server/app.test.ts` › identity auth › "member, admin2 and other:admin tokens get 403 forbidden on GET /api/admin/spend and PUT /api/admin/ai-keys/claude" | AC2 |
| `server/app.test.ts` › identity auth › "admin token passes the admin gate (GET /api/admin/spend not 403); PUT and DELETE /api/admin/ai-keys/claude 403" | AC1 |
| `server/app.test.ts` › identity auth › "owner with only tudocuatui:member passes the gate, PUT /api/admin/ai-keys/claude included (not 403)" | AC3 |
| `server/ai/adminRoutes.test.ts` › "admin non-owner (b + x-test-admin): GET list 200, POST test 200, PUT 403 and DELETE 403 with store unchanged, no secret in bodies" | AC1, OQ-36 |
| `server/ai/adminRoutes.test.ts` › existing "non-owner (OWNER_B) gets 403 on every admin route" unchanged | AC2 |
| `server/ai/adminCreditRoutes.test.ts` › "admin non-owner passes every credits route and spend (same status as the owner)" | AC1 |
| `server/ai/characterRoutes.test.ts` › "admin non-owner: GET /api/admin/characters 200; generate is not 403" and "handler second layer: non-owner with isAdmin true is not 403; with isAdmin false still 403" | AC1 |
| `server/ai/tagPhoto.test.ts` › "admin non-owner gets 503 ai_busy while two other users hold both shared slots" (ownerSub = OWNER_D, b and c hold slots, a with `x-test-admin: 1`) | AC4 |
| `src/data/aiAdmin.test.ts` › "me accepts role admin" and "me rejects a body without a valid role" (now `role: "superuser"`) | AC5 |
| `src/features/admin/useAdminRole.test.tsx` › false/false until me resolves; owner -> {canAdmin true, isOwner true}; admin -> {true, false}; user -> {false, false}; rejection stays false; no update after unmount | AC5 |
| `src/App.test.tsx` › "an admin sees the button and it opens the admin modal with eyebrow QUẢN TRỊ VIÊN" (existing user/owner cases kept) | AC5 |
| `src/features/admin/AdminModal.test.tsx` › "a non-owner admin sees the key rows and Kiểm tra, no Đặt key / Thay key button, and the owner-only note; owner still sees them" | AC5 |

## Approach
1. **Verifier** (`server/identity.js:132-142`): after the unchanged `hasRole` check, compute `const isAdmin = Array.isArray(roles) && roles.some((r) => r === ADMIN_ROLE)` with `const ADMIN_ROLE = "tudocuatui:admin"` next to `ROLE_PREFIX`; return `{ ok: true, userId, email, isAdmin }`. Update the `@returns` at line 77 and `AuthResult` in `server/auth.js:7`.
2. **Policy helpers in `server/me.js`** (named for later tickets):
   - `isOwner(userId, ownerSub)` — unchanged; the owner-only check (F-1201.1 uses it for "raise the cap").
   - `canAdmin(userId, ownerSub, isAdmin)` — `isOwner(...) || isAdmin === true`.
   - `roleOf(userId, ownerSub, isAdmin)` → `"owner" | "admin" | "user"`, owner first (F-1202 can record the actor role with it; the actor id is the existing `userId` in every admin handler ctx).
   - `OWNER_ONLY_ROUTES` — frozen list of `"<METHOD> <route template>"`: `PUT /api/admin/ai-keys/:provider`, `DELETE /api/admin/ai-keys/:provider`; and `isOwnerOnlyRoute(route, method)`. A future static owner-only route is one entry here; a value-dependent rule (cap raise) calls `isOwner` in its handler.
   - `meBody({ userId, email, ownerSub, isAdmin })` uses `roleOf`.
3. **Plumbing** (`server/app.js:154-158`): pass `isAdmin: result.isAdmin === true`. Do not touch lines 61-102: no limiter, slot, quota or weather factory gets `isAdmin` (AC4, OQ-37, D53).
4. **Router** (`server/api.js`): add `isAdmin` to the ctx typedef and destructuring. Line 156 gate: `!canAdmin(userId, ownerSub, isAdmin)` → 403 as today (still before route matching, so unknown admin paths stay 403 for non-admins). After the method check and the `sec-fetch-site` check (line 175), add: `if (isOwnerOnlyRoute(m.route, method) && !isOwner(userId, ownerSub))` → log `owner_only`, 403 `forbidden`. Pass `isAdmin` into `handleAdminCredits`, `handleAdminAiKeys`, `handleAdminCharacters`; `meBody` at line 235 gets `isAdmin`.
5. **Handler second layers**: `adminCreditRoutes.js:39` and `characterRoutes.js:69` → `canAdmin`. `adminRoutes.js:46` → `canAdmin`; inside the PUT and DELETE branches, before reading the body, `if (!isOwner(userId, ownerSub))` → log `{ event: "admin_ai_keys", id, action, provider, code: "owner_only" }`, 403 `forbidden`. Update the file header comment (lines 2-9).
6. **Client data** (`src/data/aiAdmin.ts`): `export type AdminRole = "owner" | "admin" | "user"`; `AdminMe.role: AdminRole`; parser accepts the three values only.
7. **Client hook** `src/features/admin/useAdminRole.ts`: `useAdminRole(client): { canAdmin: boolean; isOwner: boolean }`, same pattern as `useIsOwner` (one `me()` per client, `alive` guard, fails closed to `{false,false}`). Delete `useIsOwner.ts` and port its test. F-1201.3 uses `useAdminRole(...).canAdmin` / the `isOwner` prop of `AdminModal`.
8. **App** (`src/App.tsx:78,155,344`): `const { canAdmin, isOwner } = useAdminRole(aiAdmin)`; entry and modal on `canAdmin`; `<AdminModal client={aiAdmin} isOwner={isOwner} …/>`.
9. **AdminModal/KeysSection**: eyebrow `isOwner ? COPY.eyebrow : COPY.eyebrowAdmin`; `KeysSection canEditKeys={isOwner}`; when false, do not render the Set/Replace button or edit form, render `<p className="ai-settings-hint">{COPY.keys.ownerOnly}</p>` once under the section head; Test button stays. Uses existing classes only (R9: no layout change; check 390px + dark).
10. **Docs** `server/README.md` lines 48 and 58-67 (+ admin characters rows): permissions "Admin (`tudocuatui:admin`) or owner", PUT/DELETE ai-keys "Owner only (OQ-36)", role removal ≤ 12 h.
11. Run Checks: `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

Rules: R1 (client still goes through `AiAdminClient`, no new fetch); R3 (nothing new in client env); R6 (new copy only in `src/features/admin/copy.ts`); R7 (no cap route, no other admin features); R8 (tests for verifier, policy helpers, parser, hook); R9 (manual 390px/dark). E12 privacy boundary: no response shape changes, so no new data reaches admins.

## Specialist input used
- consult-software-architect.md Rec 1 (exact-match `isAdmin`, membership unchanged): adopted.
- Rec 2 (`canAdmin`/`roleOf` in `server/me.js`, owner first, never feed exemptions): adopted.
- Rec 3 (gate with `canAdmin`, handler layers, named owner-only set, no cap route now): adopted as `OWNER_ONLY_ROUTES` + `isOwnerOnlyRoute` in the router plus an `isOwner` second layer in `adminRoutes.js`.
- Rec 4 (one `me()` call, role hook, `isOwner` prop, hide key controls): adopted as `useAdminRole`, replacing `useIsOwner` rather than adding a second hook.
- Rec 5 (test list): adopted; AC4 test placed in `tagPhoto.test.ts` (existing owner-lane harness) plus a static check, instead of `app.test.ts`.
- Risks: README update adopted; "plan-approval despite non-High in CLAUDE.md" is moot, `server/**` is a High path in `loop.config.md`.
- Open questions: resolved as A2-A5 below.

## Assumptions
- A1: PUT `/api/admin/ai-keys/:provider` is owner-only for both first-time set and replace (one route; OQ-36 "replacing or deleting").
- A2: POST `/api/admin/ai-keys/:provider/test` stays open to admins (OQ-36 names only replace/delete; it is a free key check).
- A3: PUT `/api/admin/credits/settings` (grant amounts) is open to admins; it is not the spend cap.
- A4: Character generation (`POST /api/admin/characters/:id/generate`) is open to admins; its slot already has no exemption and it reserves against the cap.
- A5: In `KeysSection`, non-owners get the Set/Replace controls hidden (not disabled) plus one note "Chỉ chủ sở hữu mới đặt hoặc thay key."; there is no delete control in the UI today.
- A6: Owner-only refusals reuse 403 `forbidden` (no new error code), so the client error map is unchanged.
- A7: "Raising the cap" has no route today (`MONTHLY_CAP_MICRO_USD` is a constant); nothing to gate now. F-1201.1 gates it in its handler with `isOwner(userId, ownerSub)`.
- A8: The admin role grants nothing outside `/api/admin/*`: no exemption, no access to other users' data (E12 privacy boundary unchanged).
- A9: Admins see the modal eyebrow "QUẢN TRỊ VIÊN"; the owner keeps "CHỦ SỞ HỮU"; the `forbidden` copy stays as is.
- A10: `useIsOwner` is removed and replaced by `useAdminRole`; no other caller exists (grep: only `App.tsx` and its test).
- A11: Hotspots: `server/api.js`, `server/me.js`, `server/app.js` (F-1202, F-1201.1 also edit them) and `src/App.tsx`, `src/features/admin/AdminModal.tsx`, `copy.ts` (F-1201.2, F-1201.3) — all PLANNING in batch 2026-12-13-1 and depend on F-1200; expect rebases after this merges.

## Blocking questions
None.

## Split proposal
None. Estimated ~120 lines of product code plus ~300 lines of tests, one cycle.
