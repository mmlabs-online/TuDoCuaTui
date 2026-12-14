Status: READY

# Plan — F-1204.2: Admin delete-user flow

High tier: the diff touches `server/**` (new admin routes). Batch 2026-12-14-1; builds on three unmerged plans (see `## Assumptions` A1 to A3).

## Scope summary
- `docs/feature-list.md` E12, F-1204 (L553-565):
  > **F-1204.2 Admin route and screen:** admin-only (or owner-only, OQ-36), with the safeguards below.
  > **Safeguards (all required):**
  > - The owner's own account, the acting admin's own account and any other admin's account cannot be deleted from this screen (403 and no button).
  > - Before confirming, the screen shows what will be removed (counts and render bytes) and states that it cannot be undone.
  > - Typed confirmation of the account identifier, not a click; the server checks it again.
  > - A grace period before the purge (OQ-31); during it the account is blocked from writing and the deletion can be cancelled.
  > - Idempotent: a repeated request does nothing extra; a re-run after a crash finishes the job.
  > - An audit entry when scheduled, cancelled and completed, with counts only.
  > - The mmlabs Identity account is not touched; the screen says so.
- Privacy boundary (L506-508): admin responses never contain photo/render contents, item details, photo ids, Drive file ids or item ids.
- Non-goals (L511): "deleting the mmlabs Identity account; bulk deletion".
- `work/decisions.md` D61: "OQ-31 7-day cancellable grace period with writes blocked; [...] OQ-34 admin deletion only on a person's request or for an abandoned account [...]; OQ-36 AI key replace/delete and raising the cap stay owner-only" (so deletion is open to every admin).
- Ticket scope: "Admin route and screen to schedule and cancel deletion"; "Preview of what will be removed; typed confirmation checked by the server". Out of scope: bulk deletion, the Identity account.
- **Not in this ticket (flagged):** the ticket Goal says "schedule, cancel **and complete**". Completion happens automatically after the 7-day grace period, done by the runner in **F-1204.1** (not split, Ming 2026-12-14: "câu 5 không tách"; the runner, timer, CLI and purge all ship there). That runner also writes the `account.delete_completed` audit row. This ticket adds no "complete now" action (Q1). It does show the completed entry in the audit list.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | The owner's account, the acting admin's own account and any admin's account cannot be deleted: 403 and no button (test). | Server: `server/adminDeletionRoutes.test.ts › PUT: engine protected owner/self/admin -> 403 account_protected {reason}; engine called with origin "admin" and actorUserId = caller` and `server/app.db.test.ts › admin deletion e2e: schedule ownerSub -> 403 reason owner; caller's own id -> 403 self; account with admin_role true -> 403 admin; no account_deletions row, no audit row`. UI: `DeleteAccountPanel.test.tsx › no schedule button for protected owner / self / admin (reason line shown); no button while loading or on load error (fail closed)` |
| 2 | Before confirming, the screen shows counts and render bytes, says the deletion cannot be undone and says the Identity account is untouched. | `DeleteAccountPanel.test.tsx › dialog shows item, photo, render counts and render bytes from getDeletion; shows COPY.deletion.irreversible and COPY.deletion.identityUntouched and the purge date note` |
| 3 | Typed confirmation of the account identifier; the server checks it (test). | Server: `adminDeletionRoutes.test.ts › PUT: engine confirm_mismatch -> 400 confirm_mismatch; body confirm missing / not a string / > 320 chars / extra key -> 400 invalid_input, engine not called` and `app.db.test.ts › wrong confirm -> 400, no job; correct email in other case with surrounding spaces -> 201`. UI: `deletion.test.ts › confirmMatches` and `DeleteAccountPanel.test.tsx › confirm disabled until the typed text matches; scheduleDeletion called with the typed string; server 400 confirm_mismatch -> inline alert, dialog stays open` |
| 4 | Scheduling, cancelling and completing each write an audit entry with counts only (test). | Schedule and cancel: `app.db.test.ts › schedule -> exactly one account.delete_scheduled row (actor = admin, target = user, new_value only {purgeAfter}); cancel -> exactly one account.delete_cancelled row`. The rows themselves are written by the F-1204.1 engine (its tests cover them); this ticket proves the routes reach them. **Complete:** written by the F-1204.1 runner, verified by its test `accountDeletionRun.db.test.ts › purge: ... one account.delete_completed row (actor = requested_by, counts)` (F-1204.1 plan, T1). The reviewer checks that F-1204.1 lists that test. UI: `audit.test.ts › account.delete_scheduled / _cancelled / _completed render Vietnamese lines; purgeAfter shown as UTC+7 date-time; missing value -> "?"` |
| 5 | A repeated request does nothing extra (test). | `adminDeletionRoutes.test.ts › PUT already_scheduled -> 200 {replay: true, purgeAfter}; DELETE not_scheduled -> 200 {status: "not_scheduled"}` and `app.db.test.ts › schedule twice -> 201 then 200 replay with the same purgeAfter, one job, one audit row; cancel twice -> cancelled then not_scheduled, one cancel audit row`. UI: `DeleteAccountPanel.test.tsx › double click on confirm calls scheduleDeletion once; a replay response is shown as success` |
| 6 | 390px and dark mode (R9). | New CSS uses only theme variables (reviewer greps the new rules for hex/rgb literals); the identifier `<code>` has `word-break: break-all`; buttons stack under the existing `@media` for `.confirm-content`. Manual pass at 390px light and dark, recorded in impl-log.md |

Privacy (E12 boundary): `adminDeletionRoutes.test.ts › response bodies contain only DELETION_PREVIEW_FIELDS / schedule / cancel keys; engine extras (driveFileId, itemId, name) are dropped` and `app.db.test.ts › GET deletion JSON contains none of the seeded item ids, item names, photo ids, drive_file_ids, render ids`.

Checks: `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`. `*.db.test.ts` skip without Postgres. The reviewer runs them with the test database and says so in review.md.

## Ming verification after merge
- Deploy only after F-1204.1, F-1203.1 and F-1203.2 are merged and their migrations applied (Q2).
- On a phone (390px), light and dark mode, open an account detail:
  - the owner's own account, another admin's account and your own account show a reason line and no delete button;
  - a test member account shows the button; the dialog shows counts and bytes, the "cannot be undone" and "Identity untouched" lines, and the identifier;
  - scheduling shows the purge date and time (UTC+7) and "Huỷ xoá"; cancelling returns to normal;
  - the audit list shows both entries.
- Optional: let a test account's grace period run out and check that the F-1204.1 runner completes the deletion and the audit list shows the completed entry.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/adminDeletionRoutes.js` | New: `handleAdminDeletion(req, res, ctx)`, pure `parseDeletionBody`, `toDeletionView`, `DELETION_PREVIEW_FIELDS` (pattern: `server/ai/adminCreditRoutes.js` L33-145) | The admin route; one place to check the privacy allow-list | **Yes** |
| `server/api.js` | `match()`: add `/api/admin/accounts/:userId/deletion` (`allow: "GET, PUT, DELETE"`), next to F-1203.1/F-1203.2's `accounts` routes (near L85-93 today). `handleApi`: dispatch to `handleAdminDeletion` with `{ parts, userId, isAdmin, ownerSub, accountDeletion, id, log }`. No `drive`, `folders` or `pool` | Route wiring (F-1204.1 already adds ctx `accountDeletion`) | **Yes** |
| `server/ai/adminAudit.js` | `AUDITED_ADMIN_ROUTES` (L19-27): `"PUT /api/admin/accounts/:userId/deletion": ACCOUNT_DELETE_SCHEDULED`, `"DELETE /api/admin/accounts/:userId/deletion": ACCOUNT_DELETE_CANCELLED` (constants come from F-1204.1) | The coverage test (`adminAudit.test.ts` L78-93) fails otherwise | **Yes** |
| `server/adminDeletionRoutes.test.ts` | New handler unit tests with a fake engine | AC 1, 3, 5, privacy | **Yes** |
| `server/app.test.ts` | Routing tests: member 403 before the handler, 405 Allow, cross-site PUT 403, admin reaches the engine stub | Prefix 403, wiring | **Yes** |
| `server/app.db.test.ts` | End-to-end test with the real F-1204.1 engine (built by `createApp`, no runner call) | AC 1, 3, 4, 5, privacy | **Yes** |
| `src/data/aiAdmin.ts` | Types `AdminDeletionPreview`, `AdminDeletionStatus`, `AdminScheduleResult`, `AdminCancelResult`. Methods `getDeletion(userId)`, `scheduleDeletion(userId, confirm)`, `cancelDeletion(userId)` with strict allow-list parsers. Add `"account_protected"`, `"confirm_mismatch"`, `"deletion_too_late"` to `ADMIN_ERROR_CODES` (L10-19). Add an `accountPath` UUID guard like `userPath` (L233-237) | Data layer (R1) | No |
| `src/data/aiAdmin.test.ts` | Parser and path tests for the three methods | R8 | No |
| `src/features/admin/deletion.ts` | New pure module: `confirmMatches(input, identifier, userId)`, `deletionView(load)` | Pure logic first | No |
| `src/features/admin/deletion.test.ts` | Unit tests | R8, AC 1, 3 | No |
| `src/features/admin/DeleteAccountPanel.tsx` | New: the panel (states, reason line, banner, cancel) plus the `TypedDeleteDialog` built on `Modal` (same file, not exported unless tests need it) | AC 1, 2, 3, 5 | No |
| `src/features/admin/DeleteAccountPanel.test.tsx` | New component tests (fake client, style of `CharactersSection.test.tsx` L26-31) | AC 1, 2, 3, 5 | No |
| `src/features/admin/AccountDetail.tsx` (from F-1203.2) | Replace the marker `{/* F-1204.2: delete panel goes here */}` with `<DeleteAccountPanel client={client} userId={account.userId} onChanged={onChanged} />`. No prop of `AccountDetail` is added, renamed or retyped | Placement agreed in F-1203.2 step 7 | No |
| `src/features/admin/AdminModal.test.tsx` | `fake()` (L56) gets the three new methods (default `vi.fn()` rejecting `not_found`) so it still satisfies `AiAdminClient` | Typecheck | No |
| `src/features/admin/copy.ts` | New `ADMIN_COPY.deletion` block; 3 new `ADMIN_ERRORS` entries (Record type forces them); `audit.actions` gets `account.delete_scheduled`, `account.delete_cancelled`, `account.delete_completed` | R6 | No |
| `src/features/admin/copy.test.ts` | Extend following its existing pattern | R6 | No |
| `src/features/admin/audit.ts` | Three new `case`s in `auditSummary` (L20-43) | Audit entries readable | No |
| `src/features/admin/audit.test.ts` | Tests for the three cases | R8 | No |
| `src/index.css` | A few `.admin-danger-zone`, `.admin-typed-confirm*` rules after `.admin-key-row` (L3334), theme variables only | R9 | No |

No other files. Not touched: `server/accountDeletion.js` (engine, F-1204.1), `server/accounts.js`, `server/adminAccountRoutes.js` (F-1203.1/.2), `useAdminRole.ts` (the server computes `self`, so the client does not need `me().id`), `Confirm.tsx`.

## Data model / migration
None. All state lives in F-1204.1's `account_deletions` table and `accounts.admin_role` column (migration `20261214130000_account_deletions.sql`).

## API contract
All three routes are admin-or-owner (`canAdmin`, D60; OQ-36 default: not owner-only). Non-admins get a 403 `forbidden` from the `/api/admin` prefix check (`api.js` L167-177) before routing. `:userId` must be a lower-case canonical uuid (`parseUserIdParam`, `server/ai/adminValidate.js` L50-53), otherwise 400 `invalid_input {field:"userId", reason:"idInvalid"}` before any engine call. Engine missing → 503 `db_unavailable`. Engine throws → 503 `db_unavailable`. Responses use `Cache-Control: no-store` (`sendJson`).

| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/admin/accounts/:userId/deletion` | no body; any query string ignored | 200 `DeletionView` | 200; 400; 403 `forbidden`; 404 `not_found` (engine `preview` → null); 503 | admin or owner; read, no audit |
| PUT | `/api/admin/accounts/:userId/deletion` | JSON `{ "confirm": string }`, only that key, 1..320 chars (limit 4096 bytes) | 201 `{ status: "scheduled", purgeAfter, replay: false }`; 200 `{ status: "scheduled", state: "scheduled" \| "purging", purgeAfter, replay: true }` | 201; 200 (replay); 400 `invalid_input {field:"confirm", reason:"invalid" \| "unknown"}`; 400 `confirm_mismatch`; 403 `account_protected {reason: "owner" \| "self" \| "admin"}`; 404 `not_found`; 503 `db_unavailable` | admin or owner; audited `account.delete_scheduled` by the engine (first call only) |
| DELETE | `/api/admin/accounts/:userId/deletion` | no body | 200 `{ status: "cancelled" }` or 200 `{ status: "not_scheduled" }` | 200; 400; 409 `deletion_too_late` (engine `too_late`: purge started); 503 | admin or owner; audited `account.delete_cancelled` by the engine (only when a job was cancelled) |

```ts
type DeletionView = {
  counts: { items: number; photos: number; renders: number; renderBytes: number }; // from preview.account (F-1203.1 aggregates)
  protected: null | "owner" | "self" | "admin";   // engine, computed with actorUserId = caller
  confirmIdentifier: string;                       // engine: stored email, else the full userId
  deletion: null | { state: "scheduled" | "purging" | "done" | "cancelled"; scheduledAt: string; purgeAfter: string; finishedAt: string | null };
};
```
- `DELETION_PREVIEW_FIELDS = ["counts", "protected", "confirmIdentifier", "deletion"]` (frozen). `toDeletionView` copies only these keys and the listed sub-keys (`counts` from `itemCount`, `photoCount`, `renderCount`, `renderBytes`). The job's `counts` are not forwarded; they are meant for the audit entry, not the screen.
- Engine calls (F-1204.1 interface, `server/accountDeletion.js`; the engine is built inside `createApp` and passed to `handleApi` as ctx `accountDeletion`, also exposed as `handler.accountDeletion`): `preview(targetUserId, { actorUserId: callerUserId, origin: "admin" })`, `schedule(targetUserId, { actorUserId: callerUserId, origin: "admin", confirm })`, `cancel(targetUserId, { actorUserId: callerUserId })`. `targetUserId` is the `:userId` path value, `callerUserId` the token's user id (ctx `userId`). The engine throws on a non-canonical uuid, so the handler validates first (400). Mapping: `scheduled` → 201; `already_scheduled` → 200 replay; `protected` → 403; `confirm_mismatch` → 400; `not_found` → 404; `cancelled` / `not_scheduled` → 200; `too_late` → 409.
- Logs: `{ event: "admin_deletion", id, action: "preview" | "schedule" | "cancel", code }` only. No user id, email, identifier or counts.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `src/features/admin/deletion.test.ts › confirmMatches: email identifier matches regardless of case and surrounding spaces; NFD "Nguyễn.Đức@x.vn" equals its NFC form; "đ" vs "d" does not match; userId identifier needs the exact string (uppercase or trailing char fails); "", whitespace-only, null-ish -> false` | AC 3; Vietnamese diacritics and `đ`, empty fields (domain focus); mirrors the F-1204.1 server rule |
| `src/features/admin/deletion.test.ts › deletionView: loading/error -> "hidden"; protected owner/self/admin -> "protected" with reason; deletion scheduled -> "scheduled"; purging -> "purging"; null / cancelled / done -> "available"` | AC 1 fail-closed |
| `src/data/aiAdmin.test.ts › getDeletion: GET /api/admin/accounts/<id>/deletion; non-uuid or nil id rejects before fetch; parses counts/protected/identifier/deletion; drops unknown keys; bad shape -> internal` | R8, privacy (client) |
| `src/data/aiAdmin.test.ts › scheduleDeletion: PUT with body {confirm}; 201 -> replay false; 200 replay true; 400 confirm_mismatch / 403 account_protected (reason kept) map to AiAdminError codes` | AC 3, 5 |
| `src/data/aiAdmin.test.ts › cancelDeletion: DELETE; cancelled / not_scheduled; 409 deletion_too_late` | AC 5 |
| `src/features/admin/DeleteAccountPanel.test.tsx › no button for protected owner, self, admin (each shows its reason line); no button while loading and on load error (retry shown)` | AC 1 |
| `src/features/admin/DeleteAccountPanel.test.tsx › dialog shows counts, render bytes (bytesLabel), irreversible line, Identity-untouched line, 7-day note, identifier in <code>` | AC 2 |
| `src/features/admin/DeleteAccountPanel.test.tsx › confirm disabled until match; Enter submits only when matching; called with the typed string; input reset on reopen; focus on the input` | AC 3 |
| `src/features/admin/DeleteAccountPanel.test.tsx › confirm_mismatch -> role=alert inside the dialog, dialog open; account_protected -> dialog closes, reason line shown, button gone` | AC 1, 3 |
| `src/features/admin/DeleteAccountPanel.test.tsx › double click -> scheduleDeletion once; replay response treated as success; after schedule the banner shows dateTimeLabel(purgeAfter) ("2026-12-21T20:00:00.000Z" -> "22/12/2026 03:00") and onChanged fires` | AC 5; UTC vs UTC+7 |
| `src/features/admin/DeleteAccountPanel.test.tsx › "Huỷ xoá" opens Confirm, cancelDeletion called once, banner cleared, onChanged fires; not_scheduled also clears; deletion_too_late shows the purging banner; purging state shows no buttons` | Cancel flow, AC 5 |
| `src/features/admin/audit.test.ts › account.delete_scheduled with {purgeAfter} -> line with the UTC+7 date-time; account.delete_cancelled; account.delete_completed; missing/invalid purgeAfter -> "?"` | AC 4 (display) |
| `src/features/admin/copy.test.ts` (extended) | R6 |
| `server/adminDeletionRoutes.test.ts › parseDeletionBody: ok; missing confirm, number, "", 321 chars, extra key, array, null -> invalid` | Validation |
| `server/adminDeletionRoutes.test.ts › canAdmin false -> 403, engine not called; engine null -> 503; bad userId / nil uuid -> 400 before engine; engine throws -> 503 db_unavailable; log lines carry no uuid or email` | Guards, log hygiene |
| `server/adminDeletionRoutes.test.ts › GET: preview null -> 404; toDeletionView keys deep-equal DELETION_PREVIEW_FIELDS; extras (driveFileId, itemId, name, job.counts) dropped; preview called with {actorUserId: caller, origin: "admin"}` | Privacy, AC 1 |
| `server/adminDeletionRoutes.test.ts › PUT: scheduled -> 201; already_scheduled -> 200 replay; protected owner/self/admin -> 403 account_protected reason; confirm_mismatch -> 400; not_found -> 404` | AC 1, 3, 5 |
| `server/adminDeletionRoutes.test.ts › DELETE: cancelled / not_scheduled -> 200; too_late -> 409` | AC 5 |
| `server/app.test.ts › /api/admin/accounts/:id/deletion: member token GET/PUT/DELETE -> 403 forbidden, engine stub not called; POST -> 405 Allow "GET, PUT, DELETE"; cross-site PUT -> 403 forbidden_origin; admin and owner GET -> 200 via stub` | Wiring |
| `server/ai/adminAudit.test.ts › admin route coverage` (existing, unchanged; must pass with the two new entries) | Audit coverage |
| `server/app.db.test.ts › admin deletion e2e (real engine from createApp; the runner timer is not started): GET member -> counts, identifier, protected null, no seeded ids/names in JSON; PUT wrong confirm -> 400 no job; PUT " ME@Example.com " -> 201 + one account.delete_scheduled row (new_value keys = [purgeAfter]); repeat -> 200 replay same purgeAfter, still one row; member's own POST /api/items -> 403 account_deletion_pending; DELETE -> cancelled + one account.delete_cancelled row; DELETE again -> not_scheduled, no new row; PUT ownerSub / caller / admin_role account -> 403 with reason, no job` | AC 1, 3, 4, 5, privacy |

## Approach
1. **Server (High).** Build on the F-1204.1 branch (engine and ctx `accountDeletion` present) and F-1203.1/F-1203.2 (the `accounts` routes in `match()`).
   - `server/adminDeletionRoutes.js`, mirroring `adminCreditRoutes.js`:
     - `canAdmin` re-check;
     - engine null → 503;
     - `parseUserIdParam(parts[4])` (path `/api/admin/accounts/<id>/deletion`, `parts[4]` is the id);
     - branch on method;
     - `readJson(req, { limit: 4096 })` for PUT;
     - map the engine result as in the API contract;
     - `try/catch` → 503 `db_unavailable`.
   - The handler never deletes or purges anything itself. It only calls `schedule`/`cancel`/`preview` (F-1204.1: "never delete inline").
2. `server/api.js`:
   - match `parts.length === 6 && a === "admin" && b === "accounts" && c && parts[5] === "deletion"`. Place it so it cannot shadow F-1203.2's 5-part detail route.
   - Dispatch before the generic item code.
   - `server/ai/adminAudit.js`: add the two route entries.
3. **Data layer.** `aiAdmin.ts`: types, three methods via `call()`, strict parsers copying only allow-listed keys (like `toAiConfig` L159-182), `accountPath(id)` guard. Error codes added to `ADMIN_ERROR_CODES`. `field`/`reason` already travel on `AiAdminError`, so the 403 reason reaches the UI.
4. **Pure module** `deletion.ts`:
   - `confirmMatches`: when `identifier === userId`, exact compare. Otherwise compare `normalize("NFC").trim().toLowerCase()` on both sides. This is the same rule as F-1204.1 `confirmationMatches`, so the button is enabled exactly when the server would accept.
   - `deletionView` gives the panel state, failing closed.
5. **`DeleteAccountPanel`** (props `{ client, userId, onChanged }`):
   - On mount it loads `client.getDeletion(userId)`, using `SectionLoad`, `LoadError` and `useSingleFlight` from `sectionState.tsx`.
   - The states:
     - hidden (loading/error);
     - protected: a reason line, no button;
     - available: a "Xoá dữ liệu tài khoản" button (`danger-fill`) that opens `TypedDeleteDialog`;
     - scheduled: a banner "sẽ xoá lúc {dateTimeLabel(purgeAfter)}, trong thời gian chờ tài khoản chỉ xem được", plus a "Huỷ xoá" button behind a plain `Confirm`;
     - purging: a banner, no buttons.
   - Also shown:
     - a static OQ-34 hint: only on the person's request or for an abandoned account;
     - "Completed" has no action (Q1).
   - After schedule or cancel, set local state from the response, then reload the preview and call `onChanged`.
   - **`TypedDeleteDialog`** on `Modal` (nested modals are supported: `Modal.tsx` L4-5, L47 only the top one handles Esc/Tab):
     - heading and the counts (items, photos, renders, `bytesLabel(renderBytes)` from F-1203.2 `accounts.ts`);
     - the lines "không thể hoàn tác", "dữ liệu bị xoá sau 7 ngày, có thể huỷ trước đó", "tài khoản mmlabs Identity không bị ảnh hưởng";
     - the identifier in `<code>`;
     - a labelled input with `data-autofocus`, `autoComplete="off"`, `autoCapitalize="none"`, `spellCheck={false}`, 16px font;
     - Cancel plus a confirm button disabled until `confirmMatches`. The form submits on Enter only when it matches.
     - Submit goes through `useSingleFlight`. Errors: `confirm_mismatch` → inline `role="alert"`, stay open; `account_protected` → close and reload; others → `messageOf`. The input is reset on every open.
6. `AccountDetail.tsx`: mount the panel at the F-1203.2 marker. `AdminModal.test.tsx` fake. Copy, audit cases, CSS.
7. Run all checks and do the manual 390px/dark pass (impl-log).

Rules:
- R1: only `AiAdminClient` calls the API; the panel has no `fetch`.
- R2: no schema change.
- R3: nothing secret.
- R4: no Drive call, no photo or Drive id in any response or UI.
- R5: counts come from the engine per request; `purgeAfter` comes from the server and is never computed on the client.
- R6: all copy is in `ADMIN_COPY.deletion` / `ADMIN_ERRORS`; error codes are English.
- R7: only the files above.
- R8: unit, component and DB tests as listed.
- R9: 390px, dark mode, theme variables only.
- Security: the server re-checks `canAdmin`, protection and the identifier. The UI hides buttons only for UX.

## Specialist input used
From `consult-frontend-developer.md`:
- **Adopted:**
  - The panel lives inside F-1203.2's account detail, not as a new AdminModal section (findings 1, recommendation "Placement").
  - A pure module plus unit tests.
  - Three client methods with `isObj`/`isInt` parsers.
  - All copy in `ADMIN_COPY.deletion`, including the 7-day, read-only, irreversible and Identity-untouched lines.
  - A new typed dialog on `Modal`; `Confirm` is not extended (finding 3).
  - Input attributes, `<code>` with `word-break: break-all`, focus on open, reset on open, `useSingleFlight` against double taps.
  - Inline alert on mismatch, keeping the dialog open.
  - No button for protected targets, fail closed while loading.
  - Plain `Confirm` for cancel.
  - Replay treated as success.
  - No "complete" UI action.
  - Audit labels in `copy.ts`/`audit.ts` (finding 4).
  - Reuse of the existing admin classes and theme tokens; buttons stack at 390px.
- **Adapted:**
  - Protection status comes from the server (`protected` computed with the caller as actor, the consult's Q3 default). The client does not compute `canDeleteAccount` from role and `me().id`. So `useAdminRole`/`AdminModal` are not changed and there is no duplicated rule that could drift. The client still fails closed.
  - The purge time is shown with `dateTimeLabel`, not `dateLabel`: a UTC 20:00 purge falls on the next UTC+7 day, so the date alone could mislead.
- **Rejected:**
  - "Compare exactly, with no case folding" (recommendation "Typed confirmation"). The server (F-1204.1) folds case, trims and applies NFC for emails. A stricter client would disable the button for input the server accepts. The client mirrors the server rule instead.
  - A separate preview endpoint "only if F-1204.1 lacks it": F-1204.1's `preview` covers it.
  - Refetching through `AccountDetail` internals: the panel calls the existing `onChanged` prop.
- Server tests for 403/mismatch/audit/idempotency (consult "Tests"): split between the F-1204.1 engine tests and this ticket's route and e2e tests, as listed. The completion audit test is in F-1204.1.

## Assumptions
- A1. **F-1203.1** (unmerged; `/home/user/TuDoCuaTui-b-F-1203.1/work/tickets/F-1203.1/plan.md`). This plan uses its accounts registry, `AdminAccount` aggregates (counts, render bytes) and the "Contract for later tickets" typed-confirmation rule: identifier = stored email (case/space-insensitive), else the full `userId`; the target is resolved by `userId`, never by email.
- A2. **F-1203.2** (unmerged; `/home/user/TuDoCuaTui-b-F-1203.2/work/tickets/F-1203.2/plan.md`):
  - `AccountDetail` props are frozen as `{ client, account, onBack, onAddCredits, onChanged }`.
  - The delete panel goes inside `AccountDetail.tsx` after the actions block, at the marker comment.
  - Only optional props may be added; this plan adds none.
  - `bytesLabel` from its `src/features/admin/accounts.ts` is reused.
  - Its detail 404 handling covers an account that disappears after completion.
- A3. **F-1204.1** (unmerged; `/home/user/TuDoCuaTui-b-F-1204.1/work/tickets/F-1204.1/plan.md`):
  - The engine interface is `preview` / `schedule` / `cancel` / `status` / `isWriteBlocked` / `runDue` / `dueCounts`, built inside `createApp` (after `aiContext`), passed to `handleApi` as ctx `accountDeletion` and exposed as `handler.accountDeletion`. F-1204.1 is not split (Ming: "câu 5 không tách").
  - `protected` is one of owner / self / admin, with `admin` from `accounts.admin_role` (its Q2 limitation applies: an admin who has not opened the app since deploy is not recognised yet).
  - Its `ADMIN_AUDIT_ACTIONS.ACCOUNT_DELETE_SCHEDULED` / `_CANCELLED` audit rows are written inside the engine's schedule/cancel transaction.
  - The runner (server timer plus CLI), the purge and the completion audit (`account.delete_completed`) ship in F-1204.1 itself.
  - If any of these names change in review, update this plan before implementing.
- A4. Implementation order: on top of F-1203.1 → F-1203.2 → F-1204.1; rebase after each merges.
- A5. Hotspots with batch 2026-12-14-1 tickets:
  - `server/api.js` (F-1203.1, F-1203.2, F-1204.1);
  - `server/ai/adminAudit.js` (F-1204.1);
  - `server/app.test.ts`, `server/app.db.test.ts` (F-1203.1, F-1204.1);
  - `src/data/aiAdmin.ts`, `src/features/admin/AdminModal.test.tsx`, `copy.ts`, `copy.test.ts`, `src/index.css`, `AccountDetail.tsx` (F-1203.2).
  - Expect rebases.
- A6. F-1204.1 and F-1203.2 both propose a single-account read in `server/accounts.js` (`getForAdmin` vs `getAccount`). This ticket uses only the engine's `preview`, so either outcome works.
- A7. An admin acting on an account that is itself scheduled is unaffected by the F-1204.1 write gate (the gate checks the caller, not the target).
- A8. The `account.delete_completed` copy label reads no counts keys (the F-1204.1 `counts` keys are for the audit record, not the screen). Showing counts in that audit line is a follow-up once the keys exist.
- A9. Confirm uses `PUT` (repeatable, creates or keeps one scheduled job) and cancel uses `DELETE` on the same resource. Both are naturally idempotent, which matches AC 5.
- A10. CLAUDE.md R2-R4 still name Supabase paths. The High paths in `loop.config.md` (`server/**`) apply. Doc drift is not in this diff (as F-1203.1 A10).

## Blocking questions
Status stays READY: each question has a default this plan already implements.
- Q1. **"Complete" in the Goal.** Default: no "complete now" button. Completion runs automatically when the 7-day grace ends (F-1204.1 runner, which writes the completion audit row). The screen shows the scheduled/purging state and the purge date and time. If Ming wants an immediate purge, that needs a second typed confirmation, a server rule and engine support (new ticket), and it contradicts OQ-31's grace period.
- Q2. **Deploy order.** The runner ships in F-1204.1, so a scheduled account cannot get stuck. Default: this ticket depends on F-1204.1 only (plus F-1203.1/F-1203.2 for the accounts list and detail); deploy after F-1204.1 is merged and its migration applied. No code guard.
- Q3. **Who may schedule and cancel.** Default: any admin or the owner, for both (OQ-36 default in D61 keeps only keys and raising the cap owner-only). OQ-31's "cancellable by the owner" is read as "can be cancelled". The person's own cancel belongs to F-104. Alternative: owner-only (add both routes to `OWNER_ONLY_ROUTES` in `server/me.js`).
- Q4. **Identifier to type.** Default: the F-1203.1/F-1204.1 contract, i.e. the stored email (case, surrounding spaces and Unicode form ignored), else the full user id (exact). Paste is allowed; the server re-checks.
- Q5. **Reason field (OQ-34).** Default: no reason input (the audit stores counts only). The panel shows a static hint that deletion is only for the person's own request or an abandoned account.

## Split proposal
None. Estimate: about 120 lines server and about 300 lines client production code, plus tests. If the implementer reports more than about 600 changed lines without tests, cut into slice 1 = server routes, audit entries and `aiAdmin.ts` methods, and slice 2 = panel, dialog, copy and CSS.
