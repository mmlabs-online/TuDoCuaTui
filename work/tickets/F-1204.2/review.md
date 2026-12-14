## Attempt 1 — 2026-12-14
Verdict: PASS

Reviewed: commit da9ff77 (`F-1204.2: implement`) on `ticket/F-1204.2`, against plan.md, the ticket and CLAUDE.md. Logs: `/tmp/claude-0/s/453437385070/scratchpad/f12042v/`.

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0.
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm test` (TEST_DATABASE_URL set to the bc1 cluster, OPENAI_API_KEY unset): "Test Files 1 failed | 234 passed (235), Tests 1 failed | 3493 passed (3494)". The one failure was the known flake TryOnPanel "generating longer than TRYON_SLOW_MS shows the slow note". Re-run of `src/features/outfits/TryOnPanel.test.tsx` alone: 38/38 passed. A verbose run of `server/app.db.test.ts` + `server/adminDeletionRoutes.test.ts` shows the DB tests ran and were not skipped: 18/18 passed, including `admin deletion e2e (F-1204.2)`.
- `pnpm build`: exit 0, "built in 498ms".
- These results match impl-log Attempt 1. The flake did not show up in the implementer's run.

### Acceptance criteria
- [x] 1. Owner, the acting admin and other admins cannot be deleted: 403 and no button. Evidence: `adminDeletionRoutes.test.ts › PUT › protected owner/self/admin -> 403 account_protected with the reason`; `app.db.test.ts › admin deletion e2e` (ownerSub / caller / admin_role targets -> 403 with reason, no job). `DeleteAccountPanel.test.tsx › no button for protected owner, self and admin` and `› no button while loading, and on a load error` (fail closed). The engine decides protection with `actorUserId = caller` (`server/adminDeletionRoutes.js` PUT branch).
- [x] 2. Before confirming, the dialog shows counts, render bytes, the irreversible line and the Identity line. Evidence: `DeleteAccountPanel.test.tsx › dialog shows counts, render bytes, the irreversible, grace and Identity lines and the identifier in <code>`. I also saw it in the browser (R9 below).
- [x] 3. Typed confirmation, which the server checks again. Evidence: `adminDeletionRoutes.test.ts › confirm_mismatch -> 400` and `› invalid bodies -> 400 invalid_input and the engine is not called`. `app.db.test.ts`: a wrong confirm returns 400 and creates no job; `" ME@Example.com "` returns 201. `deletion.test.ts › confirmMatches` covers case, NFD/NFC, đ≠d, the user-id exact rule and empty input. `DeleteAccountPanel.test.tsx › confirm is disabled until the typed text matches`. In the browser, an upper-cased email enables the button and an upper-cased user id does not, which matches the server's `confirmationMatches`.
- [x] 4. Audit entries for scheduled, cancelled and completed. Evidence: `app.db.test.ts` asserts exactly one `account.delete_scheduled` row (actor = admin, target = user, `new_value` keys `["purgeAfter"]`) and one `account.delete_cancelled` row after two cancels. The completed row is written by the F-1204.1 runner and is covered by `server/accountDeletionRun.db.test.ts:116`, which I confirmed is present. Display: `audit.test.ts › account deletion lines show the purge date-time in UTC+7; a missing or invalid value gives ?`.
- [x] 5. Idempotent. Evidence: `adminDeletionRoutes.test.ts › already_scheduled -> 200 replay true` and `› DELETE cancelled / not_scheduled -> 200`. `app.db.test.ts`: a second schedule returns 200 replay with the same purgeAfter, and there is still one job and one audit row. `DeleteAccountPanel.test.tsx › a double click calls scheduleDeletion once` and `› a replay response is treated as success`.
- [x] 6. R9, 390px and dark mode. The new CSS (`src/index.css` +69 lines) uses only theme variables (`--danger`, `--surface`, `--surface-2`, `--border`, `--text`, `--muted`, all defined for `.dark`). It contains no hex or rgb literals, and `.admin-typed-id` has `word-break: break-all`. The impl-log said the manual pass was not done, so I did it myself; see below.
- [x] Privacy (E12). Evidence: `adminDeletionRoutes.test.ts › response keys equal DELETION_PREVIEW_FIELDS; extras are dropped`. `app.db.test.ts`: the GET JSON contains none of the seeded ids or names. The client parser `toDeletionPreview` (`src/data/aiAdmin.ts`) copies only allow-listed keys.

**R9 browser pass (reviewer).** I mounted the real `AccountDetail` (with `DeleteAccountPanel`) in a scratch Vite harness with a mocked `AiAdminClient` and no network. I rendered it in Playwright Chromium at 390×844, in light and dark mode.
- Panel states, available / protected (admin) / scheduled: the reason line and the banner wrap cleanly. The scheduled banner reads "22/12/2026 03:00 (UTC+7)" for `2026-12-21T20:00Z`. The document `scrollWidth` is 390 in every state, so there is no horizontal overflow.
- Dialog with a long email and with the user-id identifier: it opens as a bottom sheet from 0 to 390px with no internal scroll. The `<code>` identifier wraps inside the box. The input has focus on open and a 16px font, so iOS will not zoom. The two buttons sit side by side at 44px high. The confirm button is disabled on partial input.
- Dark mode is readable everywhere. The disabled danger button is dim but legible.
- Screenshots in `/tmp/claude-0/s/453437385070/scratchpad/f12042v/`:
  - `panel-{available,protected,scheduled}-{light,dark}.png`
  - `dialog-{available,noemail}-{light,dark}.png`
  - `dialog-{available,noemail}-{light,dark}-typed.png`

**Ming verification after merge** (from plan.md, for the PR):
- Deploy only after F-1204.1 / F-1203.1 / F-1203.2 are merged and their migrations are applied.
- Phone check at 390px in light and dark: protected accounts show a reason and no button; a member account shows the dialog with counts, bytes and the warnings; schedule shows the UTC+7 time and "Huỷ xoá"; cancel works; the audit list shows both entries.
- Optional: let the runner complete a test account.

### Plan differences and out-of-plan files
All are justified.
- **The preview shape is `{account, protected, confirmIdentifier, job}`.** It matches the merged engine. `toDeletionView` maps it to the planned `DeletionView`.
- **The cancel label reads `oldValue.purgeAfter`.** The merged engine stores the purge time there for cancel rows. Correct.
- **`confirmMatches` trims a user-id input.** It mirrors the merged `confirmationMatches` (`server/accountDeletion.js:43-48`), so the button state equals the server's verdict. Correct.
- **`accountPath` was reused.** It already existed. This is a smaller diff.
- **The e2e test uses `PUT /api/items/:id` for the write-gate check.** POST would be a 405 before the gate. Correct.
- **The dialog uses its own `.admin-typed-actions`.** `.confirm-content > div` is a centred row. The layout is confirmed fine at 390px.
- **`AccountDetail.test.tsx` and `AccountsSection.test.tsx`** each get +3 lines adding `getDeletion` to their fakes. This is needed because `AccountDetail` now mounts the panel. No assertions changed.

### Issues
None.

### Rules (CLAUDE.md)
No violations found.
- R1: the panel calls only `AiAdminClient`, with no `fetch`.
- R2: no schema change.
- R3: nothing secret.
- R4: no Drive or photo ids reach responses or the UI.
- R5: counts are computed per request, and `purgeAfter` comes from the server.
- R6: all copy is in `ADMIN_COPY.deletion` / `ADMIN_ERRORS`, and the error codes are English.
- R7: changes stay within the plan plus the two justified test fakes.
- R8: there are unit tests for `parseDeletionBody`, `toDeletionView`, `confirmMatches`, `deletionView`, the client parsers and `auditSummary`.
- R9: verified in the browser.
- Security: the server re-checks `canAdmin`, validates the uuid before calling the engine, limits the body to 4096 bytes, rejects unknown keys and logs fixed fields only (tested). The handler never purges inline.

### Blockers from review agents
None.

### Nits (do not block)
- `DeleteAccountPanel.tsx:220`: the cancel-deletion `Confirm` uses `icon="ai"`. A neutral or undo icon would read better.
- `DeleteAccountPanel.tsx:126-131`: after scheduling, the local job sets `scheduledAt: r.purgeAfter` as a placeholder. It is never displayed and the quiet refetch replaces it, but it is misleading if someone reads the state later.
- The OQ-34 hint ("Chỉ xoá khi …") also shows for protected accounts, where no delete is possible.
- Not part of da9ff77: commit eaafd48, the orchestrator's merge commit, changes `work/backlog.md` and `work/batches/2026-12-14-1.md` on the ticket branch. CLAUDE.md/D16 says the board changes only on `main`. The orchestrator should make sure those lines do not conflict with main at PR time.

### Follow-ups (out of scope)
- The dialog copy hard-codes "7 ngày" while the grace period is a server constant. If OQ-31 ever changes, have the preview return the grace length.
- Show the counts in the `account.delete_completed` audit line once the key set is final (plan A8).

### Blockers from review agents (orchestrator, attempt 1)
No 🔴, so the PASS stands under the loop rules. The orchestrator still sends one cheap 🟡 back before merge, because it leaves a write-blocked account with no cancel button in the admin UI:
1. Security 🟡 (security-review.md Attempt 1): `deletionView` in src/features/admin/deletion.ts checks `protected` before `deletion.state`. A target that became an admin after being scheduled gets no "Huỷ xoá" button. Fix: when a job is scheduled (or purging), show that state and the cancel button even if the target is now protected (keep `self` hidden). Add `deletion.test.ts` and panel test cases.

## Attempt 2

Verdict: PASS

Scope: re-review of rework commit 26f087f (client only: `deletion.ts`, `DeleteAccountPanel.tsx` and their two test files). No server code touched, and the diff matches impl-log "Attempt 2".

### Checks (run by the reviewer; logs in the scratchpad `f12042r2v/`)
- `pnpm typecheck`: exit 0
- `pnpm format:check`: exit 0
- `pnpm build`: exit 0, "built in 492ms"
- `pnpm test` (TEST_DATABASE_URL set, OPENAI_API_KEY unset): exit 0, Test Files 235 passed, Tests 3496 passed. No flake. This matches impl-log.

### Verification of the rework
- Cancel shows for a scheduled job on a now-protected target: `deletionView` returns `scheduled` or `purging` (with `protected: reason`) before the protected branch. The panel renders the cancel button whenever `view.protected !== "self"`. It also shows the reason line next to the banner. Covered by the new `deletion.test.ts` cases and by the panel test (admin + scheduled shows banner, reason and a working cancel).
- `self` gets no action buttons: a scheduled job with `protected === "self"` shows the banner and reason but no cancel button. A panel test covers it. The `purging` view has no buttons, as before.
- Protected without a job still returns `protected`, and `available` is unchanged. The fail-closed `hidden` state for loading and error is unchanged.
- The server DELETE for a protected target still works (security-review attempt 1), so the button is not a dead end.
- No regression found. All 235 test files pass.

### Rules (CLAUDE.md)
No violations. R6: the reason copy comes from `ADMIN_COPY.deletion.protected`. R7: only files the rework named were touched. R8: tests were added or updated.

### Blockers
None. The 🟡 from attempt 1 is resolved.

### Nits
- The attempt 1 nits still stand. The OQ-34 hint also shows for a purging view or one with a protected reason.
