## Attempt 1 — 2026-12-01
Verdict: PASS

Scope: slice 1 of 2 (plan.md). AC 3 (grants, manual credits, welcome approvals) moved to F-706.6.2 with Ming's approval (ticket Notes, M-52 ticked in `work/ming-todo.md`; F-706.6.2 is on the board and has a ticket folder).

### Checks (run by reviewer)
- `pnpm format:check`: "All matched files use the correct format." (387 files), exit 0.
- `pnpm typecheck`: `tsc --noEmit && tsc -p tsconfig.server.json` clean, exit 0.
- `pnpm test`: 2144 passed, 297 skipped (2441), 0 failed. Matches impl-log.
- `pnpm build`: `vite build` succeeded ("built in 317ms").

### Acceptance criteria
- [x] 1. Admin screen and entry point show only for the owner. Evidence: `src/features/admin/useIsOwner.ts` starts `false` and sets `true` only on `role === "owner"`; rejections are swallowed, so it fails closed. `useIsOwner.test.tsx` covers pending, owner, user, rejected and unmount. `aiAdmin.test.ts` › "me rejects a body without a valid role" covers the malformed body. `Header.test.tsx` › "owner admin button shows only with onAdmin and calls it". `App.test.tsx` › "a non-owner sees no admin button" / "the owner sees the button and it opens the admin modal". `App.tsx` renders the modal only when `adminOpen && isOwner`. `AdminModal.test.tsx` › "forbidden shows the owner-only message, no retry and no data" covers server enforcement.
- [x] 2. Set, replace and test the shared key; only the hint shows after saving. Evidence: `AdminModal.test.tsx` covers set (one trimmed `putKey` call, hint shown, key absent from `document.body.innerHTML`, password input gone), replace (Confirm first, cancel makes no call), failed save (mapped message, key cleared), invalid format (Save disabled), test ok/fail (mapped copy only) and double click (one call). `aiAdmin.test.ts` checks the PUT body is exactly `{apiKey}`, the test body is exactly `{}`, and an unknown provider is refused without fetching. In `KeysSection.tsx` `save()` clears the value and editing state before the call, whether it then succeeds or fails.
- [ ] 3. Grants / credits / approvals: not in this slice (F-706.6.2, approved).
- [x] 4. Monthly spend against $20 is shown. Evidence: `format.test.ts`; `AdminModal.test.tsx` › spend tests: "$3.50 / $20.00", "Tháng 12/2026", `aria-valuenow` 18, the cap comes from the server ($50 case), the $0 empty state, and at the cap the AI-off text with the bar clamped at 100.
- [x] 5. 390px and dark mode; copy in one place. Evidence: the one-off Playwright run is recorded in impl-log, and I viewed its screenshots in the session scratchpad (`modal-populated-dark.png`, `modal-error-light.png`, `header-dark.png`): rows wrap at 390px, there is no horizontal overflow, and dark-mode tokens render. `.admin-*` CSS uses theme tokens only (`--surface`, `--border`, `--soft`, `--green`, `--danger`, `--muted`, all defined for `:root` and `.dark`). A grep for Vietnamese characters in `src/features/admin/*.tsx` (non-test) finds nothing; all copy is in `src/features/admin/copy.ts`. `copy.test.ts` covers every error code.
- [x] 6. All checks pass: see above.

### Issues
None blocking.

### Rules (CLAUDE.md)
No violations found.
- R1: all access goes through `src/data/aiAdmin.ts` (the same `createAuthedFetch` pattern as `aiSettings.ts`); no component calls `fetch`.
- R3: no secret in client code; the pasted key exists only in transient state and the PUT body, and never goes into an error, toast or log.
- R6: copy is in `copy.ts`. R7: every changed file is in the plan's file list, and no High path is touched (`src/features/auth/**`, `server/**` and `db/migrations/**` are untouched). R8: the client, format helpers, hook and copy all have unit tests. R9: see AC 5.

### Blockers from review agents
None (security-ai-generated-code-auditor: no 🔴 findings, see security-review.md Attempt 1). The ticket's Areas include `security`, which matches the `security-ai-generated-code-auditor` trigger in loop.config.md. No trigger path is changed.

### Nits (do not block)
- `SpendSection.tsx`: the "Làm mới" header button shows in the error state next to "Thử lại" (two buttons that do the same thing), and it still shows after a `forbidden` error, where the plan says there should be no retry. Consider hiding "Làm mới" unless the spend has loaded.
- `Header.tsx`: the admin button reuses the `settings` gear icon, which at 390px looks a lot like the sun theme icon next to it (`header-dark.png`). The aria-label is correct; this is only a visual distinction issue.
- `App.test.tsx` › "a non-owner sees no admin button" waits a fixed 20 ms before asserting absence. Waiting until the `/api/auth/me` call has been made (e.g. `waitFor` on the stub's calls) would be more deterministic.
- `useIsOwner` has no hook-level "malformed body" test as listed in the plan. It is covered at the client level (`aiAdmin.test.ts`), and impl-log explains why.

### Follow-ups (out of scope)
- A delete-key button (the server `DELETE /api/admin/ai-keys/:provider` is unused), if Ming wants one.
- Slice 2 (F-706.6.2): grants, welcome approvals, manual credits.
