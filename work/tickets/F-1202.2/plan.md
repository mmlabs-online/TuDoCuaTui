Status: READY

# Plan — F-1202.2: Admin audit screen

## Scope summary
`docs/feature-list.md` E12 F-1202: "Owner can read it in the admin screen (latest first, paged)." AC5 of the split (batch 2026-12-13-1, Q1). D60: `/api/admin/*` is allowed for admin or owner, so the section shows for both. D61 / E12 privacy boundary: nothing but what the API returns (ids, action, flat values; no secrets, no user content).

Ticket scope: "`listAudit` in `src/data/aiAdmin.ts` over `GET /api/admin/audit`. An audit section in the admin modal with 'Xem thêm' paging and a readable summary per action."

Server contract (merged, read from code, not changed here):
- `GET /api/admin/audit?before=<id>&limit=<1..50>` (default 20); `before` matches `^[1-9][0-9]{0,17}$` (`server/ai/adminValidate.js:58-75`).
- 200 `{ entries: [{ id: string, createdAt: ISO, actorUserId, action, targetUserId: string|null, oldValue: object|null, newValue: object|null }], nextBefore: string|null }` (`server/ai/adminAudit.js:97-124`), latest first.
- Actions and recorded values (`adminAudit.js:8-15`, writers): `ai_key.replaced` new `{provider}`; `ai_key.deleted` new `{provider}`; `credit_settings.updated` old/new `{welcomeAmount, monthlyAmount}`; `welcome.approved` target + new `{amount}`; `credits.manual_added` target + new `{amount}`; `character.generated` old `{version}|null`, new `{character, version}`.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Entries show latest first, paged with "Xem thêm" (test) | `AdminModal.test.tsx` › "audit: renders entries in API order (latest first), 'Xem thêm' calls listAudit(nextBefore), appends, and disappears when nextBefore is null"; `aiAdmin.test.ts` › "listAudit sends before only when given and parses a page" |
| 2 | Each action renders a Vietnamese summary; key actions show only the provider (test) | `audit.test.ts` › "auditSummary: one Vietnamese line per action", "key actions show only the provider", "unknown action falls back to the raw name", "missing or odd values never throw"; `AdminModal.test.tsx` › "audit: key entry shows provider and no hint text" |
| 3 | Data access only through `src/data/` (R1); copy in one place (R6) | Review: no `fetch` in `src/features/admin/**`; all strings in `copy.ts` `audit` block; `copy.test.ts` › "audit copy block is complete" |
| 4 | Works at 390px and in dark mode (R9) | Reuses existing `admin-*` classes (already theme-aware); implementer checks 390px and dark in a local run and states it in impl-log. Pixel check by reviewer from the log (see Ming verification) |

## Ming verification after merge
- On a phone (390px) in dark mode: open Admin, scroll to "Nhật ký quản trị", do one admin action (e.g. save grant settings), refresh the section: the new entry is on top with your short id; "Xem thêm" appears only when more than 20 entries exist.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/data/aiAdmin.ts` (types ~line 79-85, interface line 86-104, client after `generateCharacter`) | Export `AdminAuditEntry`, `AdminAuditPage`; add `listAudit(before?: string): Promise<AdminAuditPage>` to `AiAdminClient` and `createHttpAiAdmin`; strict parser (`isObj`, string `id` matching `/^[1-9]\d{0,17}$/`, ISO string, ids as strings, values object or null, `nextBefore` string or null; otherwise `bad()`); `before` checked against the same regex before sending (else `invalid_input`) | R1; scope | No |
| `src/data/aiAdmin.test.ts` (existing; confirm name) | Tests for `listAudit` | R8 | No |
| `src/features/admin/audit.ts` (new) | Pure `auditSummary(entry): string`, uses `COPY.audit` | AC2; pure logic first | No |
| `src/features/admin/audit.test.ts` (new) | Unit tests above | AC2 | No |
| `src/features/admin/format.ts` (append) | `dateTimeLabel(iso)`: "DD/MM/YYYY HH:mm" UTC+7, "" if invalid (mirrors `dateLabel`, line 25-32) | Entry time | No |
| `src/features/admin/format.test.ts` | `dateTimeLabel` cases (UTC+7 day rollover, invalid input) | R8 | No |
| `src/features/admin/AuditSection.tsx` (new) | Section: load first page, list, "Xem thêm", refresh, errors via `sectionState` | AC1, AC4 | No |
| `src/features/admin/copy.ts` (add `audit` block after `characters`, line ~92-114) | Title, empty, load more, per-action summary templates, "unknown" | R6 | No |
| `src/features/admin/copy.test.ts` | Audit block completeness (every server action has a template) | AC3 | No |
| `src/features/admin/AdminModal.tsx` (line 36-45) | Render `<AuditSection client={client} />` last, after `KeysSection` | Scope | No |
| `src/features/admin/AdminModal.test.tsx` (fake at line 50) | Add `listAudit` to `fake()`; audit section tests | AC1, AC2 | No |
| `src/index.css` | Only if a gap is found at 390px; default none (reuse `.admin-key-row`, `.admin-key-info`, `.admin-id`, `.admin-section-head`, `.admin-btn`) | R9 | No |

No file matches a High path (`supabase/migrations/**`, `src/features/auth/**`, deploy config).

## Data model / migration
None.

## API contract
None changed. Consumed: `GET /api/admin/audit` (see Scope summary); codes 400 `invalid_input`, 403 `forbidden`, 503 `db_unavailable` already map through `AiAdminError` and `adminErrorMessage`. Permission: admin or owner (D60); the section is shown to both, a 403 shows the existing forbidden `LoadError` (no retry button).

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `aiAdmin.test.ts` › "listAudit: GET /admin/audit, no query on first page, `?before=<id>` on next" | R1, paging |
| `aiAdmin.test.ts` › "listAudit: malformed page (numeric id, bad date, entries not array, bad nextBefore) throws internal" | strict parser |
| `aiAdmin.test.ts` › "listAudit: non-digit before rejected without a request" | input guard |
| `audit.test.ts` › "auditSummary per action" (6 actions, each exact Vietnamese text) | AC2 |
| `audit.test.ts` › "key replaced/deleted: only the provider label, nothing else from the values" | AC2 |
| `audit.test.ts` › "unknown action returns the raw action name; null/odd values don't throw" | robustness |
| `format.test.ts` › "dateTimeLabel: UTC+7, rolls over midnight, invalid gives empty" | time display |
| `AdminModal.test.tsx` › "audit: latest first, Xem thêm appends and hides at the end" | AC1 |
| `AdminModal.test.tsx` › "audit: empty state; load error shows retry that refetches; forbidden shows no retry" | states |
| `AdminModal.test.tsx` › "audit: Xem thêm is single-flight (double click sends one request)" | `useSingleFlight` |
| `AdminModal.test.tsx` › "audit failing does not affect other sections" | independence (as existing "load states" test, line 258) |
| `copy.test.ts` › "audit copy block is complete" | R6 |

## Approach
1. `aiAdmin.ts`: add types, interface method, `listAudit` using the existing `call("GET", path)` helper and `bad()`. Provider-less values stay `Record<string, unknown> | null`.
2. `format.ts`: `dateTimeLabel` next to `dateLabel`.
3. `copy.ts` `audit` block: `title: "Nhật ký quản trị"`, `empty`, `more: "Xem thêm"`, `actor`, `target` labels, and `actions` map keyed by the six server action names, each a function of the values (provider via `PROVIDER_LABELS`, amounts, version). Unknown action uses the raw name.
4. `audit.ts`: `auditSummary(entry)` reads values defensively (typeof checks, no assumptions). Key actions use only `newValue.provider`; settings show old to new amounts; approvals/manual show the amount; character shows character id and version.
5. `AuditSection.tsx`: pattern of `PendingSection.tsx` (state `SectionLoad<{entries, nextBefore}>`, `fetchAudit`, `LoadError`, `useSingleFlight`); `aria-labelledby="admin-audit-title"`. Row: `admin-key-row` with summary as the main line, then `dateTimeLabel` · actor `shortId` (full id in `title`) · target `shortId` when present. "Xem thêm" `Btn` appends the next page and tracks `nextBefore`; load-more failure shows an inline `role=alert` status and keeps the loaded entries. Refresh button reloads from the first page. Keys use entry `id`; duplicates by id are dropped on append.
6. `AdminModal.tsx`: add the section last.
7. R9: long ids truncated by `shortId`; rows allow wrapping (`admin-key-info` is already used at 390px); run `pnpm dev` and check 390px and dark; note in impl-log.
8. Run checks: `pnpm typecheck`, `pnpm format:check`, `pnpm test`, `pnpm build`.

## Specialist input used
None (no `consult-*.md`). Outline of slice F-1202.2 in `work/tickets/F-1202/plan.md` (line 209) adopted, with the corrections below (`dateTimeLabel` in `format.ts`, `shortId` imported from `credits.ts`).

## Assumptions
- A1: Section visible to owner and admin (D60 plus the server allowing both); no `isOwner` prop needed.
- A2: Page size is the server default 20; the client never sends `limit`.
- A3: Time is shown in UTC+7 as "DD/MM/YYYY HH:mm", like `dateLabel`.
- A4: Actor and target are shown as `shortId` with the full id in `title`; no email lookup (the API has none; privacy boundary).
- A5: Section loads on modal open like the others, with a "Làm mới" refresh button; no polling.
- A6: Unknown future actions render the raw action name rather than hiding the row.
- A7: Order is trusted from the API (latest first); the client does not re-sort.
- A8: `shortId` is reused from `src/features/admin/credits.ts:23` (no new helper).
- A9: Hotspots: `AdminModal.tsx`, `copy.ts`, `src/data/aiAdmin.ts` (interface and `fake()` in `AdminModal.test.tsx`) are also edited by F-1201.2 (planned in the same batch): both add a section/copy block/client method. Different insertion points (this one appends `audit` after `characters` and the section last in the modal); expect a trivial rebase, whichever merges second adds its `fake()` method to the shared list. `AdminModal.test.tsx` `fake()` is shared too.
- A10: No migration or server change; F-1202.1 is merged (read route exists).

## Blocking questions
None.

## Split proposal
None. Estimated ~220 product lines and ~200 test lines, one cycle.
