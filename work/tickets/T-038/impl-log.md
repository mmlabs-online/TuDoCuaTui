## Attempt 1 — 2026-12-17

### Files touched
| File | Required because |
|---|---|
| `server/validate.js` | `colors` now validated against `COLOR_IDS` (core rule) |
| `server/validate.test.ts` | R8: colour tests, tags/colours test split, parseBackup colour case |
| `server/api.db.test.ts` | Known ids in round-trip; two new DB tests |
| `server/README.md` | PUT /api/items contract clause |
| `src/data/mappers.ts` | `itemToRow` drops unknown colours so saves of legacy items do not 400 |
| `src/data/mappers.test.ts` | Replaced "keeps unknown colors" test |
| `docs/data-model.md` | Line 65 note |

### Tests added / changed
- Regression tests written first; before the fix 4 failed: validate "colors: unknown id, label, wrong case, '' -> invalidValue", parseBackup "an item with an unknown colour...", mappers "itemToRow keeps known colours...", api.db "colors: unknown id... row unchanged". 132 others passed.
- Added: validate "colors: structure errors keep their reasons", "every COLOR_IDS value ok...", "duplicates ... kept as sent"; tags test; api.db "stored unknown colours still load..." (passes before and after, as it documents unchanged read behaviour).
- Parity: existing `server/ai/parity.test.ts` unchanged and passing.

### Checks (actual output summary)
- typecheck: exit 0
- format:check: exit 0, all files correct
- test: 235 files, 3554 tests passed (0 skipped; TEST_DATABASE_URL set to a throwaway Postgres 16, so api.db tests ran; cluster stopped and removed)
- build: exit 0

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- Optional: show unknown stored colours as removable chips in the editor (A1 alternative).

### Scope self-check
- Could the diff be smaller? No.
- Diff size: see `git diff --shortstat` (mostly tests).
