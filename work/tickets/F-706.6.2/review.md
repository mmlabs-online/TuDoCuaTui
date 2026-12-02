## Attempt 1 — 2026-12-01
Verdict: PASS

### Checks (run by reviewer)
- `pnpm format:check` — exit 0, "All matched files use the correct format."
- `pnpm typecheck` — exit 0
- `pnpm test` — exit 0, "Test Files 160 passed | 15 skipped (175)", "Tests 2176 passed | 297 skipped (2473)" (matches impl-log)
- `pnpm build` — exit 0, "built in 294ms"

### Acceptance criteria
- [x] The owner can change grants, add credits and approve accounts waiting for welcome credits from the screen. Evidence: `AdminModal.test.tsx` › "loads, validates, saves both fields" (:255), "approve after confirm removes the row; cancel makes no call" (:295), "add after confirm shows the granted amount; cancel makes no call" (:383), "row 'Cộng credit' prefills the credit form without sending" (:348), "'Tài khoản của tôi' fills me().id" (:363). `aiAdmin.test.ts` :123-189 checks the paths, methods and exact bodies of the 5 new methods, and that approve sends no body. Sections are wired in at `AdminModal.tsx:27-34`.
- [x] Add credits and approve ask for confirmation, a double tap sends one request, and a retry reuses the same `requestKey`. Evidence: the cancel paths in :295 and :383 make no call. "a double click on Confirm sends one approve" (:325) and "… sends one request" (:398) use deferred promises. "retry after a network error reuses the requestKey" (:412). "a new requestKey after success and after editing amount or target" (:430). "grant_key_mismatch … mints a new key" (:460). `credits.test.ts` › newRequestKey checks the server regex. Implementation: `useSingleFlight` (`sectionState.tsx:43-65`) and `keyRef` (`CreditsSection.tsx:25,57,62,67,93,118`).
- [x] Server errors show Vietnamese messages, and one failing section does not blank the others. Evidence: `copy.test.ts:13-16` checks that the 3 new codes have their own copy. `aiAdmin.test.ts` › "maps invalid_input, unknown_user and grant_key_mismatch" (:191). `AdminModal.test.tsx` covers isolation (:228), forbidden with no Retry (:238), not_found copy plus reload (:339), unknown_user and grant_key_mismatch copy (:460), and settings invalid_input (:278).
- [x] Works at 390px and in dark mode, with copy in `copy.ts`. Evidence: impl-log records the one-off Playwright run, and its artifacts exist in the scratchpad `F-706.6.2/` directory (23 files: script, logs, light and dark screenshots per state). I grepped the non-test admin `.tsx` files: the only non-ASCII literal is the "·" separator (`PendingSection.tsx:80`), with no Vietnamese text. The CSS additions use theme tokens only (`index.css:3195-3221`).
- [x] All checks pass. Evidence: see Checks above.

### Scope
Every changed file is in the plan's file table. The `ticket.md` diff is orchestrator state. No High path was touched (no `server/**`, `db/migrations/**` or deploy config). The plan named `.admin-confirm-id` and `.admin-field-row`, but they were not added, and impl-log explains why. Leaving them out makes the diff smaller, so this is acceptable.

### Issues
None.

### Rules (CLAUDE.md)
No violations found. R1: components call only `client.*`, and the new methods live in `src/data/aiAdmin.ts`. R6: all copy is in `copy.ts`. R7: KeysSection and SpendSection are untouched. R8: `credits.ts`, `dateLabel` and the client methods have unit tests. R9: covered by the Playwright check. R2, R3, R4 and R5 are not affected.

### Blockers from review agents
None. security-ai-generated-code-auditor ran (Areas include `security`): no 🔴, see security-review.md Attempt 1.

### Nits (do not block)
- `PendingSection.tsx:190-199`: `fetchPending` has no stale-response guard. If a manual "Làm mới" and the quiet refetch after `not_found` overlap, a late response could overwrite a newer one. The impact is low because both return the same server list.
- `CreditsSection.tsx:84-122`: the inputs stay editable while `addCredits` is in flight. An edit resets `keyRef`. So an edit during the flight, followed by an uncertain failure and a resubmit with the original values, mints a new key, and the first request may already have landed. This follows the plan's rule that any edit resets the key, and it is an edge case. Disabling the inputs while `busy` would close it.
- `listPending` (`aiAdmin.ts:210-221`) checks only that `userId` is a string, not a UUID. A malformed id would fail later in `userPath` with `invalid_input`, which is safe.

### Follow-ups (out of scope)
- Email in the pending list (needs a server change).
- Keep the `requestKey` across a modal close, for example in sessionStorage.
- Ledger history.
- Move KeysSection and SpendSection onto `sectionState.tsx`.
- Optionally disable the credit inputs while a grant is in flight (see the nit above).
