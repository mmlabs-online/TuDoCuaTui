# Implementation log: F-1203.2

## Attempt 1

### Deviations from the plan (follow the merged code)
- F-1203.1 is merged: used the real `server/accounts.js` and `server/adminAccountRoutes.js`. `getAccount` is a store method in `accounts.js` (the only caller of `withAccountAdmin`); no other file opens the account-admin context or sets the maintenance value. The `module boundary` test still passes.
- T-034: `AdminModal.tsx` is now `AdminPage.tsx`; the plan's AdminModal changes were applied to `AdminPage.tsx`. `AdminModal.test.tsx` keeps its old name and renders `AdminPage`.
- Route params: the router keeps no params, so the handler takes `targetId: parts[4]` from `api.js`; the handler re-validates it (lower-case non-nil uuid, else 400).

### Files touched
- `server/accounts.js`: `getAccount`, `toAdminGrant`, `ADMIN_GRANT_FIELDS`, `GRANT_HISTORY_LIMIT` (detail endpoint data).
- `server/adminAccountRoutes.js`: `handleAdminAccountDetail`. `server/api.js`: route and dispatch.
- `src/data/aiAdmin.ts`: types, `listAccounts`, `getAccount` (strict, allow-listed parsing).
- `src/features/admin/`: `accounts.ts`, `AccountsSection.tsx`, `AccountDetail.tsx` (new); `AdminPage.tsx` (mount), `copy.ts` (`ADMIN_COPY.accounts`); `src/index.css` (`.admin-account-*`, theme variables only).

### Tests added
- `server/accounts.test.ts` (toAdminGrant), `accounts.db.test.ts` (getAccount: null, order, cap 100, parity with list, read-only, privacy), `adminAccountRoutes.test.ts`, `app.test.ts` (403, 200 admin/owner, 400, 404, zero Drive calls).
- `src/data/aiAdmin.test.ts`, `accounts.test.ts`, `AccountsSection.test.tsx`, `AccountDetail.test.tsx`, `AdminModal.test.tsx` (prefill), `copy.test.ts`.
- Existing `app.test.ts` account store stubs got `as never` casts (the store type gained a method).

### Checks
- `pnpm typecheck`: clean. `pnpm format:check`: clean. `pnpm build`: ok.
- `pnpm test` with TEST_DATABASE_URL (DB tests ran, none skipped): 3337 passed, 1 failed (known flake BUG-018 `renderRoute.db.test.ts` redraw replay); that file plus `accounts.db.test.ts` re-run alone: 47 passed.
- Manual 390px/dark mode: not done here (no browser); CSS uses existing theme variables, wrapping rows. Left for Ming's post-merge check.

### Out-of-plan files
None.

### Follow-ups
- `PendingSection` is not refreshed after an approve from the detail view (the list there reloads on its own refresh button). Approve confirm text is duplicated from `PendingSection` (about 20 lines).
- Grant rows use the index as React key (no grant id is exposed by design).

### Scope self-check
Only plan files touched; no new approve/add-credit route or client method; no schema change.
