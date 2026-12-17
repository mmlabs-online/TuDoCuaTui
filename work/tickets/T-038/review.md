## Attempt 1 — 2026-12-17
Verdict: PASS

Reviewed: branch `claude/amazing-einstein-mnnup0`, implementation commit `420733a`, `git diff origin/main...HEAD`.

### Checks (run by reviewer)
- `pnpm format:check` — exit 0, "All matched files use the correct format." (507 files)
- `pnpm typecheck` — exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`)
- `pnpm test` (with `TEST_DATABASE_URL` → throwaway Postgres 16.15, password auth, under `/var/tmp`; stopped and removed afterwards) — exit 0, "Test Files 235 passed (235), Tests 3554 passed (3554)". Matches impl-log. No flakes this run.
  - DB tests confirmed to run (not skipped): `npx vitest run server/api.db.test.ts server/ai/parity.test.ts --reporter=verbose` → 72 passed, including both new `/api with real Postgres` colour tests.
- `pnpm build` — exit 0, "built in 519ms".
- Regression proof: with `server/validate.js` and `src/data/mappers.ts` replaced by `origin/main`'s versions, `server/validate.test.ts`, `src/data/mappers.test.ts`, `server/api.db.test.ts` → "4 failed | 132 passed": validate "colors: unknown id, label, wrong case, '' -> invalidValue", parseBackup "an item with an unknown colour…", mappers "itemToRow keeps known colours…", api.db "colors: unknown id, label, wrong case -> 400…". Same four as impl-log. Files restored afterwards (`git status` clean).

### Acceptance criteria
- [x] Create and update with a known colour id succeed as before — evidence: `server/validate.test.ts:147` (every one of the 16 `COLOR_IDS`, all together, `[]`, missing), `server/validate.test.ts:137` (50 × `den` ok), `server/api.db.test.ts:164` full round-trip now with `["do","vang"]` (line 175), `server/api.db.test.ts:133` first PUT with `["den"]` → 200; all pass.
- [x] Unknown id, Vietnamese label or wrong case → 400 with field `colors`, nothing written — evidence: `server/validate.js:159` passes `COLOR_IDS` to `stringArray`, whose allow-list check (`server/validate.js:97`) returns `invalidValue`; unit table `server/validate.test.ts:155` (`purple`, `Đen`, `Đỏ`, `đen`, `DEN`, `Den`, ` den`, `""`, one bad among good, `Hoạ tiết`, NFD `Đỏ`); restore `server/validate.test.ts:343` (`items[0].colors invalidValue`); DB `server/api.db.test.ts:133`: create with `["purple"]` → 400 and no row; updates with `["Đen"]`, `["DEN"]`, `["den","nope"]` → 400 `{invalid_input, colors, invalidValue}`, stored colours still `["den"]`, `updated_at` unchanged.
- [x] Server and client colour lists proven equal by a test — evidence: existing `server/ai/parity.test.ts:100` "server vocabulary equals src/data/mappers.ts" (`COLOR_IDS` toEqual `Object.values(COLOR_TO_DB)`), passing; `server/validate.js:22` comment points at it. Plan A5 (no new parity test) was approved.
- [x] Existing items with unknown values still load; editing behaves as the plan specifies (A1: unknown values dropped on save) — evidence: DB `server/api.db.test.ts:153` inserts `{purple,Đỏ,den}` directly, `GET /api/items` returns them unchanged, PUT with known ids → 200 and replaces them; client read side unchanged (`src/data/mappers.ts:151`, test `src/data/mappers.test.ts:182`); client write side `src/data/mappers.ts:195-197` keeps labels→ids and known ids, drops everything else using own-property checks; test `src/data/mappers.test.ts:241` (`["Đen","Lạ","mystery","DEN","do","constructor"]` → `["den","do"]`).
- [x] Checks green, including the DB tests — see Checks above.

Legacy-data save safety (asked by the orchestrator): the only client path that PUTs an item is `src/data/repo.http.ts:89`, which builds the body from `itemToRow`; after this change `itemToRow` can only emit ids in `COLOR_FROM_DB`, which equals `COLOR_IDS` by the parity test. So an item holding an unknown stored colour loads (raw text on the card) and saves without a 400; the unknown value is dropped on that save (approved A1). Other colour writers (AI tagging `server/ai/tagging.js:115`, photo import via `aiFill` `mapIds`, CSV import, editor chips) already produce only known ids, per the plan audit; unchanged by the diff. The one path that can still hit the new 400 is `POST /api/restore` with a backup file carrying unknown colours — that is the approved A3 behaviour (whole restore rejected, field `items[i].colors`), not an item-save failure.

### Issues
None.

### Scope
Implementation commit `420733a` touches exactly the 7 planned files plus the ticket's own `impl-log.md`/`ticket.md`. `work/batches/2026-12-16-1.md` and `work/tickets/T-037/ticket.md` in `origin/main...HEAD` come from the orchestrator's batch bookkeeping commit `398cdeb`, not from the implementation. High path `server/**` was named in the plan and approved by Ming (2026-12-16).

### Rules (CLAUDE.md)
No violations found. R1: saves still go through `WardrobeRepo`/`itemToRow`. R5: no derived values touched. R6: label↔id mapping stays in `src/data/mappers.ts`; server does no label mapping (A4). R7: diff matches the plan. R8: validation and mapper changes have unit tests plus DB tests. R9: no UI change.

### Blockers from review agents
None.

### Nits (do not block)
- `server/api.db.test.ts:154-156` builds the INSERT by string interpolation of constants; parameterised `pool.query(sql, [..])` would be tidier (test-only, constant inputs).
- `stringArray`'s `tooLong` branch is now unreachable for `colors` (noted in the plan; harmless).

### Follow-ups (out of scope)
- Ming: run the read-only production query from plan.md "Ming verification after merge" to learn whether any stored rows hold unknown colours (affects A1 silent drop on save and A3 restore of old backups).
- After deploy: edit and save one item in the app → saves as before.
- Optional (from impl-log): show unknown stored colours as removable chips in the editor (A1 alternative).
- Optional: a DB CHECK constraint on `items.colors` (ticket out of scope; needs Ming's migration step).
