## Attempt 1 — 2026-12-13

### Files touched
| File | Required because |
|---|---|
| src/data/aiAdmin.ts | `AdminAuditEntry`/`AdminAuditPage`, `listAudit` with strict parser and `before` guard (R1) |
| src/data/aiAdmin.test.ts | listAudit tests (R8) |
| src/features/admin/audit.ts (new) | pure `auditSummary` (AC2) |
| src/features/admin/audit.test.ts (new) | auditSummary tests |
| src/features/admin/format.ts | `dateTimeLabel` |
| src/features/admin/format.test.ts | dateTimeLabel tests |
| src/features/admin/AuditSection.tsx (new) | section: first page, list, Xem thêm, refresh, errors |
| src/features/admin/copy.ts | `audit` copy block (R6) |
| src/features/admin/copy.test.ts | audit block completeness |
| src/features/admin/AdminModal.tsx | render `AuditSection` last |
| src/features/admin/AdminModal.test.tsx | `listAudit` in `fake()`; audit section tests |

### Tests added / changed
- aiAdmin.test.ts › listAudit: GET path/query; malformed page throws internal; non-digit before rejected without a request
- audit.test.ts › one line per action; key actions show only the provider; unknown action / odd values
- format.test.ts › dateTimeLabel
- copy.test.ts › audit copy block is complete
- AdminModal.test.tsx › audit: latest first + Xem thêm; key entry shows provider only; empty/error/forbidden; single-flight + load-more failure; independence

### Checks (actual output summary)
- typecheck: clean (tsc app + server)
- format:check: exit 0
- test: Test Files 213 passed (213), Tests 3137 passed (3137) (full suite, TEST_DATABASE_URL set); no flakes hit
- build: exit 0

### R9 (390px / dark)
Reuses existing theme-aware `admin-section`, `admin-key-row`, `admin-key-info`, `admin-key-hint`, `admin-id`, `admin-btn` classes; no CSS added. No browser available in this session, so 390px and dark mode were not checked visually; left for the Ming verification step.

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- Visual 390px/dark check of the audit rows in a real browser.

### Scope self-check
- Could the diff be smaller? No.
