Status: READY

# Plan — F-1203.2: Admin user list screen

## Scope summary
- `docs/feature-list.md` E12 / F-1203.2 and D61 (OQ-26), via ticket.md:
  > List with sort by last active, credits or storage.
  > Account detail with the same aggregates and grant history; links to approve and add credits.
  > Out of scope: Any content view or impersonation.
  > Technical notes: `src/features/admin/`, `src/data/aiAdmin.ts`. Privacy boundary of E12 applies (no photo, render or item contents in admin responses).
- E12 privacy boundary (as quoted in the F-1203.1 plan, L506-508 of the feature list): *May see* account identifier, first-seen and last-active date, counts, render storage in bytes, credit balance per bucket **and the grant history**, welcome-approval state, AI notices accepted. *May not see* photo or render contents, Drive links, item names/brands/notes/prices/tags/locations, wear logs, outfit suggestions, AI prompts or outputs; no other user's photo id, Drive file id or item id in any admin response.
- Dependency: F-1203.1 (admin list API, `GET /api/admin/accounts`, type `AdminAccount`, `statsFor`, `toAdminAccount`, `ADMIN_ACCOUNT_FIELDS`). Its plan, section "Contract for later tickets", assigns this ticket the detail endpoint and the sort decision.
- Gap decisions (resolved here, see Assumptions A2 to A4):
  - **Detail endpoint**: this ticket builds `GET /api/admin/accounts/:userId` (server, High tier). The AC "Detail shows aggregates and grant history" cannot be met client-only: grant history is not in the list response and no existing admin route returns another user's grants (`/api/admin/credits/pending` lists only pending welcome grants; `/api/admin/audit` is the admin action log, not the grant ledger).
  - **Sort**: last active is the server order (keyset). Credits and storage sort **client-side over the pages loaded so far**; no new server sort.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | List sorts by last active, credits and storage (test). | `src/features/admin/accounts.test.ts › sortAccounts: lastActive keeps server order; credits sorts by credits.total desc then userId; storage sorts by renderBytes desc then userId; null lastActiveOn last; input not mutated; stable on ties` and `AccountsSection.test.tsx › sort control reorders rows for lastActive/credits/storage and "Tải thêm" keeps the chosen sort` |
| 2 | Detail shows aggregates and grant history only (test). | Server: `server/accounts.test.ts › toAdminGrant keys deep-equal ADMIN_GRANT_FIELDS` and `server/accounts.db.test.ts › getAccount privacy: seeded item names/ids, photo ids, drive ids, render ids, credit_ops rows and grant ids never appear in JSON.stringify(detail); no key matches the forbidden-key regex`. Client: `aiAdmin.test.ts › getAccount drops unknown fields and rejects a body with extra photo/item/drive keys as internal` and `AccountDetail.test.tsx › renders counts, bytes, credits per bucket, welcome state and grant rows; renders no image/link element and no text outside the allow-list` |
| 3 | Approve and add-credit actions reuse the existing flows. | `AccountDetail.test.tsx › welcome pending: "Duyệt" opens the same Confirm as PendingSection and calls client.approvePending(userId) once; success calls onChanged; not_found shows COPY.pending.notFound` and `› "Thêm credit" calls onAddCredits(userId)`; `AdminModal.test.tsx › account detail "Thêm credit" prefills the CreditsSection user field (same prefill path as PendingSection)`. No new approve/add-credit route or client method (diff check: `approvePending`/`addCredits` untouched). |
| 4 | Vietnamese copy in one place (R6); 390px and dark mode (R9). | `copy.test.ts` (existing pattern) extended; grep shows no Vietnamese literal in the new `.tsx` files outside `copy.ts`. 390px and dark mode: manual (see Ming verification) plus CSS using only existing admin classes and theme variables (reviewer checks no hard-coded colours in the new CSS). |

Server detail route criteria (from the F-1203.1 contract, same bar as the list): non-admin 403, 404 when no `accounts` row, no Drive call, allow-list test. Verified by `server/app.test.ts` and `server/adminAccountRoutes.test.ts` rows below.

Checks: `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`. `*.db.test.ts` skip without Postgres: reviewer runs them with the test database and says so in review.md.

## Ming verification after merge
- Open the admin modal on a phone (390px) in light and dark mode: the account list shows, sorting by "Credit" and "Dung lượng" reorders, "Tải thêm" loads the next page, tapping an account shows the detail with grant history, "Duyệt" appears only for a pending welcome grant, and "Thêm credit" jumps to the credit form with the user id filled.
- After the F-1203.1 migration is applied on the home server: the detail of the owner's own account shows a non-empty grant history.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/accounts.js` | Add `getAccount(userId)` to the store (one `withAccountAdmin` transaction: `accounts` row, `statsFor([id])`, `toAdminAccount`, grants query), `toAdminGrant`, `ADMIN_GRANT_FIELDS`, `GRANT_HISTORY_LIMIT = 100` | Detail endpoint data; keeps the privacy boundary in the one module | **Yes** |
| `server/adminAccountRoutes.js` | Add `handleAdminAccountDetail` (same guards as `handleAdminAccounts`: `canAdmin` re-check, 405, 503, UUID check, 404) | Detail route | **Yes** |
| `server/api.js` | `match()`: add `GET /api/admin/accounts/:userId` (next to the F-1203.1 list route); `handleApi` dispatch to `handleAdminAccountDetail` with `{userId, isAdmin, accounts, photoCap, id, log}` (no `drive`, no `folders`) | Route wiring | **Yes** |
| `server/accounts.test.ts` | Tests for `toAdminGrant`, `ADMIN_GRANT_FIELDS`, grant ordering/limit mapping | R8 | **Yes** |
| `server/accounts.db.test.ts` | `getAccount` tests: found, 404 (null), grant history order and cap, privacy, read-only | AC 2 | **Yes** |
| `server/adminAccountRoutes.test.ts` | Detail handler unit tests | AC 2 | **Yes** |
| `server/app.test.ts` | Detail route: 403 member, 200 admin/owner, 400 bad id, 404 unknown, zero Drive calls | Route tests | **Yes** |
| `src/data/aiAdmin.ts` | Types `AdminAccount`, `AdminAccountPage`, `AdminAccountDetail`, `AdminGrant`; client methods `listAccounts(cursor?)`, `getAccount(userId)` with strict parsing that copies only allow-listed fields; `userPath`-style UUID guard | Data layer (R1: components never `fetch`) | No |
| `src/data/aiAdmin.test.ts` | Parsing tests for both methods | R8 | No |
| `src/features/admin/accounts.ts` | New pure module: `SortKey`, `sortAccounts`, `bytesLabel` helper (or in `format.ts`), `welcomeLabelKey` mapping | Pure logic first | No |
| `src/features/admin/accounts.test.ts` | Unit tests for the above | AC 1 | No |
| `src/features/admin/AccountsSection.tsx` | New: list, sort control, "Tải thêm", selection state, renders `AccountDetail` when an account is selected | AC 1 | No |
| `src/features/admin/AccountDetail.tsx` | New: detail view (props frozen, see Approach step 7) | AC 2, 3 | No |
| `src/features/admin/AccountsSection.test.tsx`, `AccountDetail.test.tsx` | New component tests | AC 1 to 3 | No |
| `src/features/admin/AdminModal.tsx` | Mount `AccountsSection` after `PendingSection`, passing the same `onAddCredits` prefill setter | Entry point | No |
| `src/features/admin/AdminModal.test.tsx` | Extend the fake `AiAdminClient` with `listAccounts`/`getAccount` (13 existing `listAudit` mentions show the fake exists); add the prefill test | Typecheck + AC 3 | No |
| `src/features/admin/copy.ts`, `copy.test.ts` | New `ADMIN_COPY.accounts` block (title, sort labels, empty, load more, fields, welcome states, notice "chưa rõ", hints, errors, grant bucket labels) | R6 | No |
| `src/index.css` | A few `.admin-account-*` rules near `.admin-key-row` (L3334), theme variables only, wraps at 390px | R9 | No |

No other files. `PendingSection.tsx`, `CreditsSection.tsx`, `server/ai/**` approve/add-credit routes stay untouched.

## Data model / migration
None. No schema change: the detail reads `accounts` and `credit_grants` through the F-1203.1 `account-admin` read policies (`credit_grants` also keeps `credit_admin_read`). The grants query needs `credit_grants_user_idx` from the F-1203.1 migration.

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/admin/accounts/:userId` | `:userId` lower-case uuid, not the nil uuid; no query params (any param, `unknown`) | 200 `AdminAccountDetail` below, `Cache-Control: no-store` | 200; 400 `invalid_input` `{field:"userId", reason:"invalid"}`; 403 `forbidden`; 404 `not_found` (no `accounts` row); 405 (Allow: GET); 503 `db_unavailable` | Admin or owner (`canAdmin`, D60). Read: no audit row |

```ts
type AdminAccountDetail = {
  account: AdminAccount;            // exactly the F-1203.1 shape (toAdminAccount), same photoCap rule
  grants: AdminGrant[];             // newest first by created_at desc, id desc; at most 100
};
type AdminGrant = {
  bucket: "welcome" | "monthly" | "manual";
  amount: number;
  period: string | null;            // 'YYYY-MM' for monthly
  approvedAt: string | null;        // ISO; null = welcome grant not approved yet
  createdAt: string;                // ISO
};
```
- The grants SQL selects only `bucket, amount, period, approved_at, created_at` from `credit_grants where user_id = $1`. No grant id, no `credit_ops` rows (those are per-op usage rows, outside "grant history").
- `ADMIN_GRANT_FIELDS` is a frozen constant (`["bucket","amount","period","approvedAt","createdAt"]`), exported from `server/accounts.js` with the allow-list test, as for the list.
- The client list endpoint is the F-1203.1 `GET /api/admin/accounts?limit&cursor` unchanged.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `src/features/admin/accounts.test.ts › sortAccounts` (cases listed under AC 1, plus empty list, all-equal credits, Vietnamese/unicode emails irrelevant to order, `lastActiveOn` null last, 2026-12-14 vs 2026-12-13 string order) | AC 1 |
| `src/features/admin/accounts.test.ts › bytesLabel: 0 -> "0 B", 1536 -> "1,5 KB", large MB/GB, negative/NaN safe` | Formatting edge cases |
| `src/features/admin/accounts.test.ts › welcome state label mapping: approved / pending / none; aiNoticeAccepted null -> unknown, true/false` | Null fields |
| `src/data/aiAdmin.test.ts › listAccounts: builds /admin/accounts?cursor=...; rejects bad shape (missing credits, non-int counts) as internal; copies only allow-listed keys (a stray driveFileId/itemId/photoId in the body is dropped); nextCursor null/string` | AC 2 (client side) |
| `src/data/aiAdmin.test.ts › getAccount: rejects non-uuid before any fetch; maps 404 to not_found; parses grants; drops unknown keys` | AC 2 |
| `src/features/admin/AccountsSection.test.tsx › loading, error with retry, empty ("0 accounts"), first page, load more appends and keeps sort, last page hides the button, load-more error keeps loaded rows` | List states, paging |
| `src/features/admin/AccountsSection.test.tsx › sort hint says sorting applies to loaded accounts` | Sort caveat visible |
| `src/features/admin/AccountsSection.test.tsx › email null shows the short user id; long email truncates (class) ; tapping a row opens detail, back returns to the list with sort and loaded pages intact` | UX, null fields |
| `src/features/admin/AccountDetail.test.tsx › (see AC 2 and 3 rows)`; also `empty grant history -> empty text; getAccount 404 -> not-found message and back; getAccount error -> retry; "Duyệt" hidden when welcome is approved or none; after approve the detail reloads and onChanged fires` | AC 2, 3 |
| `src/features/admin/AdminModal.test.tsx › accounts section mounted; Thêm credit from detail prefills CreditsSection` | AC 3 |
| `src/features/admin/copy.test.ts` (extended) | R6 |
| `server/accounts.test.ts › toAdminGrant: keys deep-equal ADMIN_GRANT_FIELDS; extra columns (id, user_id) dropped; Date -> ISO` | AC 2 |
| `server/accounts.db.test.ts › getAccount: unknown id -> null; 3 grants (welcome pending, monthly, manual) returned newest first; >100 grants -> 100; other users' grants excluded; account stats equal listForAdmin's for the same user` | Correctness |
| `server/accounts.db.test.ts › getAccount privacy and read-only (no credit_grants created, as the list parity test)` | AC 2 |
| `server/adminAccountRoutes.test.ts › detail: canAdmin false -> 403 store not called; POST -> 405; no store -> 503; store throws -> 503; bad uuid / nil uuid -> 400; null -> 404; query param -> 400` | Route |
| `server/app.test.ts › GET /api/admin/accounts/:id: member 403; admin and owner 200; Drive stub that throws -> zero calls; unknown id 404` | Route, no Drive |

## Approach
1. **Server first (High).** In `server/accounts.js` add `getAccount` reusing `statsFor` and `toAdminAccount` from F-1203.1 inside one `withAccountAdmin` read-only transaction; grants query with `order by created_at desc, id desc limit 100`. Add the handler and route. Do not add a new maintenance value, wrapper or migration. Any later field needs this plan's constants updated.
2. **Data layer.** `aiAdmin.ts`: add the two methods and types; parse by copying allow-listed fields only (like `toSettings`), anything else malformed becomes `internal` via `bad()`. Update every fake `AiAdminClient` in tests (typecheck finds them).
3. **Pure module** `accounts.ts`: `sortAccounts(list, key)` returns a new array. Keys: `lastActive` (keep the server order, i.e. return a copy unchanged), `credits` (`credits.total` desc, then `userId`), `storage` (`renderBytes` desc, then `userId`). "Storage" is render bytes only: photo bytes are not stored (OQ-30, D61), so the copy must say "Dung lượng render".
4. **`AccountsSection`**: loads page 1 on mount (`client.listAccounts()`), uses `sectionState` helpers (`LoadError`, `useSingleFlight`, `SectionLoad`) like `PendingSection`; keeps `accounts[]`, `nextCursor`, `sort`. Sort control: three buttons (chips, reuse `admin-chip`/`admin-btn`). Row: identifier (email or `shortId(userId)`, full id in `title`), last active date, credits total, render bytes. Tapping opens detail. Mobile: rows stack, nothing wider than 390px, text wraps.
5. **`AccountDetail`**: fetches `client.getAccount(account.userId)` on mount; shows the list fields plus per-bucket credits, counts (items, photos vs cap, renders), welcome state, AI notices (null shows "Chưa rõ"), and the grant history table/list. Actions block: "Duyệt" (only when `welcome === "pending"`) and "Thêm credit".
   - Approve reuses the existing flow: `client.approvePending(userId)` and the same `Confirm` copy as `PendingSection` (`COPY.pending.confirm`), then reloads detail and calls `onChanged`. `PendingSection` is not refactored (R7); duplication is about 20 lines, noted as a possible follow-up.
   - Add credits reuses `CreditsSection` through `onAddCredits(userId)` (the existing `prefill` path in `AdminModal.tsx` L25 and L42, L44). No credit form is duplicated.
6. **`AdminModal`** mounts the section after `PendingSection`, passing the same `setPrefill` lambda.
7. **Stable props for F-1204.2 (same batch).** `AccountDetail` props are fixed as:
   `{ client: AiAdminClient; account: AdminAccount; onBack: () => void; onAddCredits: (userId: string) => void; onChanged: () => void }`.
   F-1204.2 adds its delete panel **inside `AccountDetail.tsx`** (a component rendered after the actions block, marked with a comment `{/* F-1204.2: delete panel goes here */}`), and may only add **optional** props (for example `onDeleted?: () => void`). It must not rename or retype the props above. `AccountsSection` passes `onChanged` so a deleted account can be dropped by calling it (F-1204.2 decides the exact refresh). Because both tickets edit `AccountDetail.tsx` and `copy.ts`, whichever merges second rebases.
8. Run all checks; do the manual 390px and dark mode pass, and record it in impl-log.

Rules: R1 (only `AiAdminClient` calls the API; no `fetch` in components), R2 (no schema change), R3 (nothing secret), R4 (no photo, Drive id or link rendered or returned), R5 (all values computed per request; sort is a view over loaded data, nothing stored), R6 (copy in `ADMIN_COPY.accounts`; labels to ids only via constants), R7 (only files above), R8 (tests listed), R9 (mobile-first and dark mode, manual check).

## Specialist input used
None (no `consult-*.md` for this ticket). Decisions inherit from the F-1203.1 plan "Contract for later tickets".

## Assumptions
- A1. **F-1203.1 is not merged yet.** This plan assumes its contract exactly as in `/home/user/TuDoCuaTui-b-F-1203.1/work/tickets/F-1203.1/plan.md`: `GET /api/admin/accounts` (`limit` 1..50, `cursor`, response `{accounts, nextCursor}`), `AdminAccount` type, `accounts` store with `statsFor`/`toAdminAccount`/`ADMIN_ACCOUNT_FIELDS`, `withAccountAdmin`, route/handler files `server/accounts.js` and `server/adminAccountRoutes.js`. This ticket must be implemented on top of the F-1203.1 branch or after its merge; if F-1203.1 changes the shape during review, update here first. Line numbers for those files are intentionally not given.
- A2. **Detail endpoint built here (server, High).** Default chosen over client-only plus follow-up, because AC 2 requires the grant history and nothing existing exposes it. Cost: one extra High-tier server slice (about 80 lines plus tests). Ticket Gate is `none`, but the diff touches `server/**`, so under CLAUDE.md the PR is High and is not auto-merged. The orchestrator should treat the ticket as High for approval.
- A3. **Sorting default.** Last active is the server keyset order. Credits and storage sort client-side over loaded pages only; the UI says so in a hint, and "Tải thêm" appends and re-sorts. Rejected: server-side sort over all accounts (needs a computed-value query across all users on every request or a stored value, forbidden by R5) and "last active only" (drops two of the three sorts in the ticket). Follow-up if Ming wants a global ranking: a capped endpoint (e.g. top 100 by credits) in a separate ticket.
- A4. **"Storage" = render bytes** (photo bytes are not stored, OQ-30). Label says so.
- A5. `aiNoticeAccepted` is `null` for every account until the F-1203.1 Q1 follow-up lands; the UI shows "Chưa rõ" and handles `true`/`false` already, so no change is needed later.
- A6. Grant history is capped at the 100 newest rows (no paging); the UI shows a note when 100 are returned. Monthly grants are one per month, so this covers more than 8 years.
- A7. Hotspots with other tickets of batch 2026-12-14-1 (not yet IN_PROGRESS/REVIEW/DONE on the board): F-1203.1 (`server/accounts.js`, `server/adminAccountRoutes.js`, `server/api.js`, `server/accounts.test.ts`, `server/accounts.db.test.ts`, `server/adminAccountRoutes.test.ts`, `server/app.test.ts`): this ticket builds on them. F-1204.2 (`src/features/admin/AccountDetail.tsx`, `copy.ts`, `AdminModal.tsx`, `aiAdmin.ts`): expect a rebase; see step 7. F-1204.1 (`server/api.js`, `server/accounts.js`): rebase.
- A8. The account detail is a view inside the admin modal (no router, no new page), consistent with the other admin sections.
- A9. `welcome === "pending"` is the only state that shows "Duyệt"; the approve endpoint already answers `already_approved` for races and the UI shows the same message as `PendingSection`.

## Blocking questions
None. (Non-blocking, with defaults already implemented: Q-a detail endpoint built here, A2; Q-b credits/storage sort is client-side over loaded pages, A3. Ming can flip either without changing the AC table.)

## Split proposal
None. Estimate: about 80 lines server plus about 350 lines client (about 250 of them tests excluded from the guide figure, so roughly 450 changed lines with tests). If the review finds it too big, the natural cut is slice 1 = server detail route and `aiAdmin.ts` methods, slice 2 = UI; do not split unless the implementer reports over about 600 changed lines.
