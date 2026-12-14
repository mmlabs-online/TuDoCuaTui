## Attempt 1 — 2026-12-14
Verdict: PASS

### Checks (run by reviewer)
Logs in /tmp/claude-0/s/453437385070/scratchpad/f12032r1/.
- `pnpm typecheck`: exit 0.
- `pnpm format:check`: exit 0.
- `pnpm test` (with TEST_DATABASE_URL set): exit 0, 226 files, 3338 tests passed, 0 failed. The BUG-018 flake did not occur in this run.
- DB tests ran: `vitest run server/accounts.db.test.ts --reporter=verbose` gave 18 passed, none skipped, including all 4 `getAccount` cases (unknown id -> null; 3 grants newest first + other users excluded + parity with the list entry + read-only; >100 -> 100 newest; privacy).
- `pnpm build`: exit 0.
- impl-log claims match: typecheck, format and build were clean. impl-log reported one BUG-018 flake, and this run had none.

### Acceptance criteria
- [x] List sorts by last active, credits and storage (test). Evidence: `src/features/admin/accounts.test.ts › sortAccounts` (lastActive keeps server order and copies; credits total desc then userId, input not mutated; storage renderBytes desc then userId; empty / all-equal) and `AccountsSection.test.tsx › sort control reorders rows and Tải thêm keeps the chosen sort`, `› sort hint says sorting applies to loaded accounts`. All pass.
- [x] Detail shows aggregates and grant history only (test). Evidence, server side: grants SQL selects only `bucket, amount, period, approved_at, created_at` (server/accounts.js getAccount), `toAdminGrant` allow-list plus frozen `ADMIN_GRANT_FIELDS` (`server/accounts.test.ts › keys deep-equal ADMIN_GRANT_FIELDS; extra columns (id, user_id) dropped`). The account part reuses the F-1203.1 `toAdminAccount`. DB privacy test: item id, photo id, grant id, item name/brand and Drive id are absent from the JSON, and no key matches the forbidden regex. Client side: `aiAdmin.test.ts › getAccount parses grants, drops unknown keys, maps 404 to not_found`; `toAdminAccount`/`toAdminGrant` copy allow-listed fields only. UI: `AccountDetail.test.tsx › renders counts, bytes, credits, welcome and grant rows; no image or link element`.
- [x] Approve and add-credit actions reuse the existing flows. Evidence: AccountDetail calls the existing `client.approvePending` with the `COPY.pending.confirm` Confirm (`AccountDetail.test.tsx › welcome pending: Duyệt opens the Confirm and approves once…`, `› approve not_found…`). "Thêm credit" goes through `onAddCredits` into the existing CreditsSection prefill (`› Thêm credit calls onAddCredits(userId)`, `AdminModal.test.tsx › accounts section mounted; Thêm credit from detail prefills CreditsSection`). The diff adds no approve or add-credit route or client method, and `approvePending`/`addCredits` are untouched.
- [x] Vietnamese copy in one place (R6), plus 390px and dark mode (R9). Evidence: all new copy is in `ADMIN_COPY.accounts` (copy.ts) and covered by `copy.test.ts › accounts copy block is complete`. A grep for Vietnamese characters in AccountDetail.tsx, AccountsSection.tsx and accounts.ts finds only the symbols `←` and `·`. New CSS (`.admin-account-*`) uses only existing theme variables (`--border`, `--text`, `--muted`). It has no hard-coded colours, wraps with flex-wrap and `overflow-wrap: anywhere`, uses `minmax(0,1fr)` grid columns and 44px tap targets. No browser check was possible here; the 390px and dark mode pass is listed for Ming.
- Server route criteria (F-1203.1 bar): `adminAccountRoutes.test.ts` covers 403 with the store not called, 405, 503 (no store / store throws), 400 (bad, nil or upper-case uuid, query param), 404 and 200 with no ids in logs. `app.test.ts` covers member 403, admin and owner 200, 400, 404, and zero Drive calls through a throwing Drive proxy.

### Ming verification after merge (carry to PR)
- Open the admin screen on a phone (390px) in light and dark mode. Check that the account list shows; that sorting by "Credit" and "Dung lượng" reorders; that "Tải thêm" loads the next page; and that tapping an account opens the detail with grant history. "Duyệt" should appear only for a pending welcome grant, and "Thêm credit" should jump to the credit form with the user id filled in.
- After the F-1203.1 migration is applied: the owner's own account detail shows a non-empty grant history.

### Issues
None.

### Scope
Every changed file is in the plan except `AdminPage.tsx` in place of `AdminModal.tsx`. That deviation is justified in impl-log: T-034 renamed the file, and the change is the same mount. `parts[4]` as `targetId` is justified because the router keeps no params. The handler re-validates it with `toUserId` plus an exact-equality check, so raw-path encodings and upper case get 400. The work/ board and batch edits are workflow bookkeeping. High paths: `server/**` is touched as the plan named (the ticket is treated as High). No migration and no `src/features/auth/**` changes.

### Privacy / boundary
- Only `server/accounts.js` opens the account-admin context (`withAccountAdmin` is used at accounts.js:208 and 238, defined in db.js). The handler gets no `drive` or `folders`.
- The detail response has no item, photo, render or Drive content, and no grant ids (the grant `id` is used only in ORDER BY). Responses carry `Cache-Control: no-store` via `sendJson`.

### Rules (CLAUDE.md)
No violations found. R1: components only use `AiAdminClient` and never call `fetch`. R5: sort is a view over loaded rows and nothing is stored. R6: see above. R8: new pure logic (`sortAccounts`, `bytesLabel`, labels, parsers, `toAdminGrant`) has unit tests. R9: CSS judged by reading only. AccountDetail props match the frozen plan signature `{client, account, onBack, onAddCredits, onChanged}`, and the `{/* F-1204.2: delete panel goes here */}` marker sits after the actions/status block.

### Blockers from review agents
None.

### Nits (do not block)
- The test title in `server/accounts.db.test.ts` (getAccount privacy) says "render/drive ids", but it seeds no render row and no `credit_ops` row (the plan mentioned both). It is low risk, because the grants SQL is column-explicit and the account part is covered by the list privacy test. Seeding a render plus a credit_ops row would make the title true.
- `server/app.test.ts`: existing account store stubs gained `as never` casts, which hide future store-shape mismatches in those tests. A typed `Partial<…>` helper would be tighter.
- After an approve, the detail refetches `getAccount` and `AccountsSection.onChanged` fetches it a second time. Harmless.
- `AccountDetail.fetchDetail` / `AccountsSection` promises have no unmount guard, which is consistent with the existing sections.
- Plan wording on `aiAdmin.ts` was inconsistent ("reject extra keys as internal" vs "drop unknown keys"). The implementation drops them, which is the safer reading.

### Follow-ups (out of scope)
- PendingSection is not refreshed after an approve from the account detail. The approve confirm logic is duplicated with PendingSection (about 20 lines). Both are already in impl-log.
- A global (server-side) credits or storage ranking, if Ming wants it (plan A3).
