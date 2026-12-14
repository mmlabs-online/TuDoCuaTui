# Security review — F-1204.2

## Attempt 1

## Security review: F-1204.2, attempt 1

**Verdict: PASS.** I found no blockers. There is one should-fix (a UX gap with a small security angle) and three notes.

**Limit on this review:** I had no Bash tool, so I could not run `git diff origin/main...HEAD`. I read the changed files directly in /home/user/TuDoCuaTui-b-F-1204.2, along with plan.md and impl-log.md.

### Findings

**🟡 should-fix: a protected target that still has a scheduled job gets no cancel button**
- Where: `/home/user/TuDoCuaTui-b-F-1204.2/src/features/admin/deletion.ts:28-31`
- The problem: `deletionView` checks `protected` before it checks `deletion.state`.
- How it happens: `admin_role` is only synced when an account makes a request (`server/accounts.js:196-199`, the Q2 limitation of F-1204.1). So an account can be scheduled before it is recognised as an admin. Once the target becomes protected (`admin`), the panel shows only the reason line and hides "Huỷ xoá".
- The risk: the target stays write-blocked by the gate (`server/api.js:209-220`) for up to 7 days. Nothing is lost: the runner's re-check cancels the job at purge time (`server/accountDeletion.js:256-312`), and the server DELETE still works. But the admin UI gives no way to lift the block.
- The fix: in `deletionView`, return `scheduled` or `purging` before the protected branch whenever `reason !== "self"`, or keep the reason line and still render the cancel button when `deletion.state === "scheduled"`. Add a case to `deletion.test.ts`: `protected "admin"` + `scheduled` -> `scheduled`.

**💭 note: unknown methods fall through to cancel in the handler**
- Where: `/home/user/TuDoCuaTui-b-F-1204.2/server/adminDeletionRoutes.js:88` and `:152`
- Any method that is not GET or PUT is treated as cancel.
- This is not reachable today, because `match()` only allows `GET, PUT, DELETE` and answers anything else with 405 first (`server/api.js:93-94`, `200-202`).
- Defence-in-depth fix: before the DELETE branch, add `if (method !== "DELETE") return sendError(res, 405, "method_not_allowed")`.

**💭 note: the client has no error code for a pending caller**
- Where: `/home/user/TuDoCuaTui-b-F-1204.2/src/data/aiAdmin.ts:403`
- `account_deletion_pending` is not in the client's known codes (grep finds no match in `src/`).
- Effect: an admin whose own account is pending sees a generic "internal" error when they try any admin write, including cancel.
- This is UX, not a leak, and it comes from F-1204.1. Follow-up: add the code and a Vietnamese message.

**💭 note: the stale `admin_role` window is engine-level (F-1204.1, Q2)**
- An admin who has not made a request since their role was granted is not protected from scheduling.
- It is mitigated by the runner's protected re-check before purging. This is a follow-up, not in this diff.

### What I checked and found sound (🟢)

**Admin-only on all three verbs**
- The `/api/admin` prefix guard returns 403 before route matching (`server/api.js:183-192`).
- The handler checks `canAdmin` again (`adminDeletionRoutes.js:91-94`).

**Owner, self and admin protection, all on the server**
- `owner` and `self` are checked before the transaction.
- `admin` is checked inside the transaction, under `lockAccount`, from `accounts.admin_role` (`server/accountDeletion.js:376-390`).
- The engine is built with the server's `ownerSub` (`server/app.js:133-142`).
- `self` compares the token's user id with the canonical path id.
- The UI hides buttons only for UX, and fails closed while loading or on error.

**userId validation**
- `parseUserIdParam(parts[4])` requires a lower-case canonical uuid and returns 400 before any engine call (`adminDeletionRoutes.js:99-103`).
- The path split gives `parts[4]` = id, and the 6-part match cannot shadow the 5-part detail route.
- The engine's `need()` check covers it again.

**Typed confirmation is enforced on the server**
- The body must be exactly `{confirm}`, 1..320 characters, at most 4096 bytes (`adminDeletionRoutes.js:28-41`).
- `confirmationMatches` runs inside the locked transaction against the stored email, or the exact user id when there is no email (`accountDeletion.js:43-48`, `391-393`).
- The client rule mirrors the server rule.

**Audit**
- The scheduled and cancelled rows are written in the same transaction as the state change, and only on the first effective call, so a replay adds no row (`accountDeletion.js:415-420`, `438-445`).
- They contain only `purgeAfter`.
- Both routes are listed in `AUDITED_ADMIN_ROUTES` (`server/ai/adminAudit.js:30-31`).
- GET is a read and is correctly not audited.

**IDOR and CSRF**
- Any admin may act on any non-protected account. That is the intended permission (D61, OQ-36), not an IDOR.
- Writes get the same `sec-fetch-site` 403 as the other admin routes (`api.js:204-207`).
- Auth uses a bearer token through `createAuthedFetch`, with `credentials: "same-origin"` and `redirect: "manual"`, which matches the existing admin routes.

**Error responses and logs**
- Only fixed codes are returned. `account_protected` carries only `reason`.
- Engine throws map to 503 `db_unavailable` with no detail (`adminDeletionRoutes.js:157-160`).
- The handler's log lines carry `event`, `id`, `action` and `code` only, with no uuid or email.
- `toDeletionView` is a strict allow-list: the job's `counts` and any engine extras are dropped (`:47-67`).
- The client parser is also an allow-list (`aiAdmin.ts:319-364`).
- The `confirmIdentifier` email goes only to admins, the same as the existing accounts list.

**Write gate**
- An admin whose own account is pending **cannot** cancel anything, their own job or anyone else's. DELETE is a write and the gate checks the caller (`api.js:209`). Another admin or the owner must cancel. This matches OQ-31 ("writes blocked").
- The owner is exempt from the gate and can never be scheduled.
- A target that is an admin is refused at schedule time (403 `admin`, checked under the lock).
- The gate checks the caller, not the target, so an admin acting on a scheduled account is not blocked (A7 holds).
- When the gate lookup fails, the request fails closed with 503.

**Secrets in the client**
- None. The new client files contain no `VITE_*` variables, keys or tokens. `DeleteAccountPanel.tsx` makes no direct `fetch` call; all data goes through `AiAdminClient` (R1, R3).

### Follow-ups (out of scope)
- Add `account_deletion_pending` to the client's error codes and Vietnamese copy (F-1204.1 territory).
- The stale `admin_role` window (F-1204.1, Q2): consider refreshing `admin_role` from the identity provider when scheduling, or document the limitation in `work/decisions.md`.
- CLAUDE.md R2-R4 still name Supabase paths (A10, documentation drift).

## Attempt 2

## Security review: F-1204.2, attempt 2 (rework 26f087f)

**Verdict: PASS.** The attempt-1 🟡 is fixed. I found no 🔴 and no new 🟡. The change shows no action the server does not already allow, and the panel still shows nothing while it loads or after an error.

**Limit on this review:** I had no Bash tool, so I could not run `git diff` or `git show 26f087f`. I read the changed files directly in /home/user/TuDoCuaTui-b-F-1204.2, and I did not run the checks.

### Findings

**🟢 The attempt-1 🟡 is resolved**
- `/home/user/TuDoCuaTui-b-F-1204.2/src/features/admin/deletion.ts:30-32`: `deletionView` now checks for a `scheduled` or `purging` job before it looks at `protected`. The reason is carried along as `protected: DeletionProtected | null` (`:21-22`).
- `/home/user/TuDoCuaTui-b-F-1204.2/src/features/admin/DeleteAccountPanel.tsx:185-197`: a scheduled job shows its banner, and "Huỷ xoá" appears unless `view.protected === "self"` (`:190`).
- The reason line still shows next to the banner (`:158-169`).
- Tests cover it:
  - `deletion.test.ts:66-77`: every reason with a scheduled or purging job.
  - `DeleteAccountPanel.test.tsx:194-214`: cancel works for a protected admin, and a `self` target gets no cancel button.

**🟢 The UI offers nothing the server does not allow**
- **Cancel on a protected target.** The server's `cancel` checks only that the job is scheduled. It does not check protection (`/home/user/TuDoCuaTui-b-F-1204.2/server/accountDeletion.js:428-457`). The route calls it for any admin after the `/api/admin` guard and `canAdmin` (`server/adminDeletionRoutes.js:152-153`). So showing cancel for an `admin` target, or a theoretical `owner` one, matches what the server already allows.
- **`self` gets no cancel button.** This is stricter than the server, not looser. The server's write gate already blocks a caller whose own account is pending (`server/api.js:209-220`), so the hidden button matches the real outcome.
- **`purging` still has no buttons** (`DeleteAccountPanel.tsx:199-203`). That is consistent with the server answering `too_late`.
- **The schedule button still appears only for `available`.** That means `protected === null` and no running job (`deletion.ts:32-33`, `DeleteAccountPanel.tsx:170-184`). Moving the job branch first did not create any path to "Xoá tài khoản" for a protected target. Server-side protection at schedule time is unchanged: an early check, plus the `admin` check under the lock (`accountDeletion.js:376-390`).
- **Fail closed.** Any `load.state !== "ready"` still returns `hidden` (`deletion.ts:26`). The error state renders only `LoadError` (`DeleteAccountPanel.tsx:163`).
- **After a cancel.** `setDeletion(null)` (`:147`) moves a protected target to `protected`, with no button. A normal target moves to `available`, and the follow-up refetch re-syncs the panel. The server still decides every action.

**🟢 Nothing new introduced**
- The change is client-only: no new data fields, no `fetch` calls, no `VITE_*` variables or secrets (R1, R3).
- `"protected" in view` (`DeleteAccountPanel.tsx:159`) only narrows the type. It reads a field the server already sends to admins in the preview allow-list.

### Follow-ups (unchanged from attempt 1, out of scope)
- Add `account_deletion_pending` to the client's error codes and Vietnamese copy (F-1204.1).
- Defence-in-depth: return 405 explicitly for methods other than GET, PUT and DELETE in `server/adminDeletionRoutes.js:88` and `:152`.
- The stale `admin_role` window (F-1204.1, Q2): refresh the role when scheduling, or document the limitation in `work/decisions.md`.
- UX only: the `self` reason line now appears above a "scheduled" banner. Check that the Vietnamese copy reads sensibly in that combination.
