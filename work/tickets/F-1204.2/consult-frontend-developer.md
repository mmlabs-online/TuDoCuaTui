# Consult — frontend-developer (F-1204.2)

F-1204.2 consult (frontend). Read-only. I read the ticket, the E12 spec (feature-list.md lines 553-566 and OQ-31..34), AdminModal.tsx, CharactersSection.tsx, sectionState.tsx, useAdminRole.ts, Confirm.tsx, the AiAdminClient interface in src/data/aiAdmin.ts and the head of CharactersSection.test.tsx. I did NOT see the F-1203.2 account list/detail (not in this worktree) or the server/F-1204.1 API, so the data shapes below are assumptions to align on.

## Findings
1. Admin UI today is a single `AdminModal` that stacks self-contained `*Section` components. Each takes `client: AiAdminClient`, loads through `SectionLoad`, `LoadError` and `useSingleFlight` (sectionState.tsx), and takes copy from `ADMIN_COPY` (copy.ts). There is no router inside the admin. The ticket's "admin route and screen" therefore has to be a view inside the modal, hanging off F-1203.2's account detail.
2. `useAdminRole` gives only `{canAdmin, isOwner}` from `me()`. `AdminMe` has `id` and `role`, and `AdminModal` receives only `isOwner`. The spec forbids deleting the owner, the acting admin and any admin. The UI therefore needs the target's role (from the F-1203.2 detail) and the actor's `me().id`. Neither is passed to sections today.
3. `Confirm` (src/components/Confirm.tsx) is a fixed title/body/two-button modal. It has no input and no disabled confirm button. It cannot do typed confirmation as is.
4. `AiAdminClient` has no user or deletion methods yet. `AdminAuditEntry` carries `oldValue`/`newValue` records, so deletion audit entries (counts only) will show in the existing `AuditSection` once the action strings get labels in copy.ts. Check `audit.ts` for an action-label map and whether unknown actions render safely.
5. `AdminErrorCode` has `forbidden` and `conflict`, so the 403 and "already scheduled" paths fit the existing `messageOf` and `adminErrorMessage`. They need new copy for the deletion-specific codes the server adds.
6. `Modal` is nested already (Confirm opens inside AdminModal in CharactersSection), so a second-level dialog is an accepted pattern.

## Recommendations
Placement (AC1, AC2)
- Create `src/features/admin/DeleteAccountPanel.tsx`, rendered by F-1203.2's account detail view as the last block. It is not a new top-level section in `AdminModal`, because deletion is per-account and gated by who the target is.
- Create `src/features/admin/deleteAccount.ts` for pure logic: `canDeleteAccount(target, actorId)` and `typedMatches(input, identifier)`. These get unit tests (R8).
- Add the methods to `AiAdminClient` and the HTTP client:
  - `getDeletionPreview(userId)` returns counts and render bytes.
  - `scheduleDeletion(userId, confirmIdentifier)`.
  - `cancelDeletion(userId)`.
  - Validate response shapes with the `isObj`/`isInt` helpers like the other `to*` parsers.
- Put all copy in `ADMIN_COPY.deletion` (R6, Vietnamese). It must say: it cannot be undone; the purge runs after the 7-day grace period (D61/OQ-31); the account cannot write during the grace period; the mmlabs Identity account is untouched; and only counts are shown, never contents.

Typed confirmation UX (AC3)
- Do not extend `Confirm`. Build a small `TypedConfirm` dialog on `Modal`, in features/admin or components, with:
  - the preview (counts, render bytes) and the irreversible and Identity-untouched statements above the input;
  - a labelled text input with `autoComplete="off"`, `autoCapitalize="none"` and `spellCheck={false}`;
  - the exact identifier shown in a `<code>` block, plus a hint "type this exactly";
  - a confirm button (`danger-fill`) that is disabled until `input.trim() === identifier`, and enabled again only through that comparison;
  - Enter-to-submit only when the match holds.
- Identifier: ask the server owner, but default to the account's email if present, else the user id. Both are what F-1203.2 shows. Paste is allowed, because the server re-checks. Compare exactly, with no case folding or normalisation, and send the typed string; the server decides.
- On a server mismatch (400 `invalid_input`/`conflict`), show an inline `role="alert"` and keep the dialog open.
- Focus goes to the input on open, and Esc or Cancel closes the dialog. Reset the input on every open.
- Wrap submit in `useSingleFlight` so a double tap does nothing extra (AC5, client side).

Preventing buttons (AC1)
- Compute `canDeleteAccount` from the detail's `role` (not `user`), `target.id === me.id`, and the owner flag. When it is false, do not render the schedule button at all. Show a short reason line instead (owner, "this is you", admin). Also render no button when the target is already `pending_deletion` and the actor lacks cancel rights.
- Rendering no button is UX only. The server must still return 403 (the AC test must hit the server). Add a UI test that the button is absent for all three target types. Fail closed: if role or `me` is unknown or still loading, render no button.
- Thread the actor id: extend `useAdminRole` to return `userId` (or pass `me` down from `AdminModal`). Keep the fail-closed default.

State after schedule/cancel
- After schedule, replace the local detail state with the server's response (`status: "scheduled"`, `purgeAt`) and refetch the detail so the F-1203.2 list row shows the badge. Show the banner "scheduled for DD/MM/YYYY (use `dateLabel`), account is read-only" and a "Cancel deletion" button. This is a single-click action with a plain `Confirm`, not typed.
- After cancel, return to the normal state and refetch.
- A repeated schedule request returns the same `purgeAt` with `replay: true` (like `AdminGrantResult.replay`). The UI treats it as success and does not show an error.
- "Completed" has no UI action. After the purge the account disappears or shows "deleted". The detail should handle 404 by returning to the list with a notice. Keep the preview-after-completion out of scope.
- Disable the other detail actions (add credits) while a deletion is scheduled only if the server rejects them. Do not guess this on the client.

Tests (R8, R9)
- Unit tests for `deleteAccount.ts`: all role and self combinations, exact match, whitespace and case mismatches.
- Component tests in the style of CharactersSection.test.tsx (fake client with `vi.fn`):
  - no button for owner, self and admin targets;
  - preview counts and bytes render, and the "cannot be undone" and "Identity untouched" copy is present;
  - confirm is disabled until the identifier matches, and `scheduleDeletion` is called with the typed value;
  - a double click calls it once;
  - the server error path shows an alert and keeps the dialog open;
  - after schedule the banner and cancel button show, and cancel calls `cancelDeletion` and clears the banner.
- Server tests (F-1204.1/server side, needed for AC1, AC3, AC4, AC5): 403 for the three protected targets, mismatched confirmation, audit entries with counts only for schedule/cancel/complete, and idempotent repeat.
- Add a test in `copy.test.ts` if it checks copy shape, and in `audit.test.ts` for the new action labels.

390px and dark mode (R9)
- Reuse the existing admin classes (`admin-section`, `admin-key-row`, `admin-btn`, `ai-settings-status`, `ai-settings-error`) and the theme tokens they use, so dark mode follows without new colors. Any new class (for example `admin-danger-zone`) must use the CSS variables, not hard-coded hex.
- The typed dialog is a single column. The input is full width at a minimum 16px font (prevents iOS zoom), and the buttons stack at 390px with 44px touch targets. The identifier `<code>` block uses `word-break: break-all` (UUIDs and long emails overflow otherwise). The preview is a two-column definition list that wraps.
- Verify manually at 390px, light and dark, and check the modal is scrollable when the keyboard is open.

## Risks
- Hiding the button is not a control. If only the UI enforces the rule, AC1 fails; the server must (this is High tier, plan-approval gate).
- Without a role or `me().id` in the detail response, the self/admin check cannot be done client-side. A wrong guess would show a button that always 403s.
- The preview counts and render bytes must come from an admin endpoint that respects the E12 privacy boundary (counts only, no contents, no filenames). If F-1204.1 does not expose such a count, this ticket grows.
- The order of the two Modals (typed dialog over AdminModal) needs the focus trap and Esc to close only the top one. Check `Modal`'s behaviour. CharactersSection already nests, so it probably works.
- The audit entry for "completed" is written by the purge job (F-1204.1), not by this UI. The AC on audit crosses tickets. Make sure the test lives where the code does.
- Typing a long UUID on a phone is painful. Paste is the practical path, which is why the exact-match check, not the typing effort, is the real safeguard.
- F-1203.2 and this ticket are in one batch. The detail component's props (target, role, refetch callback) must be agreed first, or the two PRs will conflict in the same file.

## Open questions (with suggested default)
1. Which identifier is typed: email, Identity sub or internal user id? Default: email when present, else user id, whichever F-1203.2 shows as the primary label. The server checks against the same value.
2. Who can schedule and cancel: any admin, or owner only (spec OQ-36 says "admin-only (or owner-only)")? Default: any admin (D61 keeps everything except keys and cap owner-only); cancel is open to any admin too.
3. Does the detail response include `role`, `isSelf`, and `deletion: {status, purgeAt}`? Default: yes, the server computes `canDelete` and a `reason` so the client does not duplicate the rules. The client still defends with the `canDeleteAccount` fallback.
4. Does the preview endpoint exist from F-1204.1, and does it include render bytes? Default: add `GET /api/admin/users/:id/deletion-preview` here only if F-1204.1 lacks it, and flag it as a follow-up if it needs engine changes (R7).
5. Is the wait a fixed 7 days (OQ-31)? Default: yes, shown as a date from the server's `purgeAt`, never computed on the client.
6. Do we need an "abandoned or person's request" reason field (OQ-34)? Default: no, since the audit stores counts only. Add only a static hint line.
7. Is "Completed" an admin action (the ticket Goal says "schedule, cancel and complete")? Default: completion is automatic after the grace period; the screen offers no "complete now" button. If Ming wants one, it needs a second typed confirmation and a server-side rule. Please confirm.

Files referenced: /home/user/TuDoCuaTui-b-F-1204.2/work/tickets/F-1204.2/ticket.md, /home/user/TuDoCuaTui-b-F-1204.2/src/features/admin/AdminModal.tsx, /home/user/TuDoCuaTui-b-F-1204.2/src/features/admin/CharactersSection.tsx, /home/user/TuDoCuaTui-b-F-1204.2/src/features/admin/sectionState.tsx, /home/user/TuDoCuaTui-b-F-1204.2/src/features/admin/useAdminRole.ts, /home/user/TuDoCuaTui-b-F-1204.2/src/components/Confirm.tsx, /home/user/TuDoCuaTui-b-F-1204.2/src/data/aiAdmin.ts, /home/user/TuDoCuaTui-b-F-1204.2/docs/feature-list.md.
