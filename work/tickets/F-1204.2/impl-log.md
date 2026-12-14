# Implementation log — F-1204.2

## Attempt 1 — 2026-12-14

### Files touched
| File | Required because |
|---|---|
| `server/adminDeletionRoutes.js` (new) | Admin GET/PUT/DELETE handler, `parseDeletionBody`, `toDeletionView`, `DELETION_PREVIEW_FIELDS` |
| `server/api.js` | Route `/api/admin/accounts/:userId/deletion` in `match()` and dispatch to the handler |
| `server/ai/adminAudit.js` | Two `AUDITED_ADMIN_ROUTES` entries (coverage test) |
| `server/adminDeletionRoutes.test.ts` (new) | Handler unit tests with a fake engine |
| `server/app.test.ts` | Wiring tests; `start()` got an `isAdmin` option and a wider `accountDeletion` type |
| `server/app.db.test.ts` | End-to-end test with the real engine |
| `src/data/aiAdmin.ts` | Types, `getDeletion` / `scheduleDeletion` / `cancelDeletion`, strict parser, 3 error codes |
| `src/data/aiAdmin.test.ts` | Parser and path tests |
| `src/features/admin/deletion.ts` (new) | `confirmMatches`, `deletionView` |
| `src/features/admin/deletion.test.ts` (new) | Unit tests |
| `src/features/admin/DeleteAccountPanel.tsx` (new) | Panel and `TypedDeleteDialog` |
| `src/features/admin/DeleteAccountPanel.test.tsx` (new) | Component tests |
| `src/features/admin/AccountDetail.tsx` | Panel mounted at the marker; no prop change |
| `src/features/admin/AdminModal.test.tsx` | `fake()` gets the 3 new methods |
| `src/features/admin/copy.ts` | `ADMIN_COPY.deletion`, 3 `ADMIN_ERRORS`, 3 audit action labels |
| `src/features/admin/copy.test.ts` | Deletion copy test; audit actions list; new error codes |
| `src/features/admin/audit.ts` | 3 new cases in `auditSummary` |
| `src/features/admin/audit.test.ts` | Tests for the 3 cases |
| `src/index.css` | `.admin-danger-zone`, `.admin-danger-banner`, `.admin-typed-*` (theme variables only, no colour literals) |
| `work/tickets/F-1204.2/impl-log.md` | This file |

### Differences from the plan (merged code wins)
- Engine `schedule` / `cancel` / `preview` signatures match the plan; `preview` returns `{ account, protected, confirmIdentifier, job }` (the plan's `preview.account` aggregates are `itemCount`, `photoCount`, `renderCount`, `renderBytes`, used as is).
- The cancel audit row stores the purge time in `old_value.purgeAfter` (not `new_value`). The `account.delete_cancelled` label reads `oldValue.purgeAfter`; the scheduled label reads `newValue.purgeAfter`. Completed shows no counts (A8).
- Server `confirmationMatches` trims a user-id input before the exact compare; `confirmMatches` mirrors that (the plan said "exact"; the server wins).
- `accountPath` already existed in `aiAdmin.ts` (F-1203.2); reused, not added.
- The e2e test uses `PUT /api/items/:id` (not `POST /api/items`, which is a 405 before the write gate) for the blocked write.
- Dialog layout: the form sits inside `.confirm-content` and the buttons use their own `.admin-typed-actions` (wrap at 390px), because `.confirm-content > div` is a centred flex row.

### Tests added / changed
- `server/adminDeletionRoutes.test.ts`: parseDeletionBody; guards (403, 503, 400 before engine, log hygiene); GET (404, allow-list keys, extras dropped); PUT (201, replay 200, protected x3, mismatch, 404, invalid bodies); DELETE (cancelled, not_scheduled, 409).
- `server/app.test.ts › admin deletion routes wiring`: member 403 on all three, POST 405 Allow, cross-site PUT 403, admin and owner GET 200.
- `server/app.db.test.ts › admin deletion e2e`: preview without seeded ids, wrong confirm no job, schedule with " ME@Example.com ", replay same purgeAfter, one audit row, member write 403, cancel twice with one audit row, owner/self/admin 403 with reason and no job, member 403.
- `server/ai/adminAudit.test.ts` (unchanged) passes with the two new entries.
- `src/data/aiAdmin.test.ts › deletion`, `deletion.test.ts`, `DeleteAccountPanel.test.tsx`, `audit.test.ts`, `copy.test.ts`.

### Checks (actual output summary)
- typecheck: exit 0
- format:check: "All matched files use the correct format."
- test (TEST_DATABASE_URL set, OPENAI_API_KEY unset, DB tests ran): Test Files 235 passed (235), Tests 3494 passed (3494). No flake occurred.
- build: exit 0, "built in 635ms"
- Manual 390px light/dark pass: NOT done (no browser in this session). The new CSS has no hex/rgb literals; the identifier `<code>` has `word-break: break-all`; the input is 16px; buttons wrap with `flex: 1 1 140px`. Ming's post-merge phone check covers it.

### Out-of-plan files
- `src/features/admin/AccountDetail.test.tsx`, `src/features/admin/AccountsSection.test.tsx`: their `AiAdminClient` fakes got a `getDeletion` that rejects `not_found`, because `AccountDetail` now mounts the panel and these tests would otherwise throw "getDeletion is not a function". No assertion changed.

### Follow-ups (noticed, not done)
- Manual 390px and dark-mode pass.
- The completed audit line shows no counts (A8); add them once the key set is final.
- `pnpm install` was needed in the worktree (no node_modules); nothing to commit for it.

### Scope self-check
- Could the diff be smaller? No; every file is listed above.
- Diff size: see `git show --stat HEAD`.

## Attempt 2 (REWORK)

Fixes the security-review 🟡 finding: a scheduled job on an account that became protected (admin/owner) could not be cancelled.

### Files touched
- `src/features/admin/deletion.ts`: a scheduled/purging job now wins over `protected`; those views carry `protected: reason | null`. Required because the old order hid the job and the cancel button.
- `src/features/admin/DeleteAccountPanel.tsx`: reason line shown alongside the job state; cancel button shown for a scheduled job unless the reason is `self` (self keeps no action buttons).
- `src/features/admin/deletion.test.ts`: protected-without-job cases; scheduled/purging with each reason.
- `src/features/admin/DeleteAccountPanel.test.tsx`: protected admin + scheduled renders banner, reason and a working cancel; self has no cancel.

No server code touched.

### Checks
- typecheck: exit 0; format:check: all matched files correct
- test (TEST_DATABASE_URL set, OPENAI_API_KEY unset): Test Files 235 passed, Tests 3496 passed. No flake.
- build: exit 0, "built in 520ms"

### Out-of-plan files / Follow-ups
- None.
