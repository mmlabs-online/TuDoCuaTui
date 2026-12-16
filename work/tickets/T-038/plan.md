Status: READY

# Plan — T-038: Accept only known colour ids when saving an item

## Scope summary
- Ticket scope: "`server/validate.js`: `colors` must contain only ids from the server's colour list (`COLOR_IDS`, matching `COLOR_TO_DB`). Anything else gets a 400 `invalidValue` with the field name." / "A parity test that the server list equals the client's `COLOR_TO_DB` ids." / "Check whether stored items hold values outside the list. If they do, the plan says how reads handle them (no data rewrite in this ticket)."
- Out of scope (ticket): "A migration or a CHECK constraint" and "Rewriting existing rows".
- `docs/data-model.md:65`: "colors: `den, trang, xam, kem, be, nau, do, hong, cam, vang, xanhla, reu, xanhduong, navy, tim, hoatiet`".
- `docs/feature-list.md:242` (photo fill): "Output JSON: `{name, category, colors[], seasons[], material, brand, tags[]}`, restricted to the allowed ids."
- D62(2) (style rules use `hoatiet` and neutral ids) and D62(7) ("pick 0–3 dominant colours from the fixed colour list (no free text ...)").
- CLAUDE.md R6: "Labels ↔ DB ids only through `src/data/mappers.ts` / `src/constants/`." R8: changed pure logic (validation, mappers) gets unit tests.

## Findings (read-only audit of every colour writer)
| Writer | Where | Today | After T-038 |
|---|---|---|---|
| Item create/update `PUT /api/items/:id` | `server/api.js:406` → `parseItemInput` → `server/validate.js:159` `stringArray(b.colors, "colors", 50, null)` → `saveItem` `server/items.js:80-117` | Any string ≤ 50 code points, ≤ 50 entries | Only `COLOR_IDS`; else 400 `invalid_input` field `colors` reason `invalidValue`, before any DB call |
| JSON backup restore `POST /api/restore` | `server/backup.js:431` → `parseBackup` → `parseItemInput` (`server/validate.js:310-311`) | Same as above | Same rule; error field `items[i].colors`, whole restore rejected before the transaction (existing AC4 behaviour, `backup.db.test.ts:399`) |
| AI photo fill / tagging | `server/ai/tagging.js:115` `ids(own(o,"colors"), COLOR_IDS, TAG_LIMITS.colors)`; schema enum `tagging.js:49`; `tagPhoto.js:82` only returns a suggestion, never writes | Already allow-listed (exact case; `tagging.test.ts:59-63` proves `Đen`/`DEN`/`purple` dropped) | No change |
| Bulk photo import | `src/data/photoImport.ts:204` → `suggestionToFields` (`src/features/items/aiFill.ts:30-42`, `mapIds` drops ids not in `COLOR_FROM_DB`) → labels → repo save via `itemToRow` | Only known labels | No change |
| Editor chips | `src/features/items/Editor.tsx:408-414`, chips from `colors = Object.keys(COLOR_TO_DB)` (`src/constants/wardrobe.ts:7`) | Only known labels can be added | No change |
| CSV import | `src/features/import-export/csv/map.ts:183-198` | Unknown colour → row error, not imported | No change |
| Client save mapping | `src/data/mappers.ts:195` `colors: it.colors.map((c) => COLOR_TO_DB[c] ?? c)`, used by `src/data/repo.http.ts:89` for every item PUT | **Passes unknown values through** (test `mappers.test.ts:236-240` "keeps unknown colors") | Must drop unknown values, else any save of an item that already holds one would now fail with 400 |
| Outfit suggest body `colors` | `server/ai/outfitSuggest.js:114-117` | Already allow-listed (`SUGGEST_COLORS`) | No change |

Can stored data already hold values outside the list? **Possibly, cannot be ruled out from the repo**: there is no DB constraint (`db/migrations/20261110120000_init.sql:53` `colors text[] not null default '{}'`), the API accepted any string until now, `itemToRow` passed unknown values through, and a hand-made restore file could carry anything. The app's own writers (editor, CSV, AI) only produce known values. Only a read-only query on production can answer it (see Ming verification).

How reads handle them today (unchanged by this ticket):
- Server: `listItems` returns `colors` as stored (`server/items.js:22`); `GET /api/backup` exports them as stored (`server/backup.js:105`); outfit suggestions filter them out (`server/ai/outfitSuggest.js:182` `allowList(c.colors, COLOR_IDS)`).
- Client: `rowToItem` maps known ids to labels and keeps unknown values as-is (`src/data/mappers.ts:151`, test `mappers.test.ts:182-190`). A stored legacy **label** such as `Đỏ` stays `Đỏ`, which is a valid label, so it shows as a selected chip in the editor and is saved back as `do` (self-heals). A truly unknown value (`purple`, `DEN`, `đỏ`) shows as raw text on the item card (`src/features/items/ItemCard.tsx:47`) and in search, is not shown in the editor (no chip), is ignored by the filter and by outfit style checks (`src/features/outfits/style.ts:27`).
- Editing after T-038: unknown values are **dropped on save** by `itemToRow` (see A1). The item loads and saves normally; nothing else changes.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Create and update with a known colour id succeed as before. | `server/validate.test.ts` › "colors: every COLOR_IDS value ok; ..." ; `server/api.db.test.ts` › "full round-trip of every field" (now with `["do", "vang"]`) and › "colors: unknown id, label, wrong case -> 400 invalidValue, row unchanged" (first PUT with known ids → 200) |
| 2 | An unknown id, a Vietnamese label, or wrong case gets a 400 with field `colors`, and nothing is written. | Unit: `server/validate.test.ts` › "colors: unknown id, label, wrong case, '' -> invalidValue"; restore: › parseBackup "unknown colour -> items[0].colors invalidValue". DB: `server/api.db.test.ts` › "colors: unknown id, label, wrong case -> 400 invalidValue, row unchanged" (create case: no row; update case: row's colors and `updated_at` unchanged) |
| 3 | Server and client colour lists are proven equal by a test. | Existing `server/ai/parity.test.ts:100-104` "server vocabulary equals src/data/mappers.ts" (`expect(COLOR_IDS).toEqual(Object.values(COLOR_TO_DB))`) runs in `pnpm test`; the reviewer confirms it still passes. No new parity test needed |
| 4 | Existing items with unknown values still load; editing them shows what the plan specifies. | DB: `server/api.db.test.ts` › "stored unknown colours still load via GET /api/items; a save with known ids replaces them". Client: `src/data/mappers.test.ts` › "rowToItem keeps unknown color/season ids as-is" (unchanged) and › "itemToRow keeps known colours, maps legacy labels, drops unknown ones" |
| 5 | Checks green, including the DB tests. | `pnpm format:check`, `pnpm typecheck`, `pnpm test` (includes `*.db.test.ts` when the test DB is available, as in previous server tickets), `pnpm build` |

## Ming verification after merge
- Recommended **before approving** (read-only, so the A1/A3 defaults are known to be harmless): on the production DB run
  `select c, count(*) from items, unnest(colors) c where c <> all (array['den','trang','xam','kem','be','nau','do','hong','cam','vang','xanhla','reu','xanhduong','navy','tim','hoatiet']) group by c;`
  Zero rows: nothing else to do. Rows: those values keep loading and show on cards; they disappear the next time that item is saved, and an old backup containing them can no longer be restored (A3).
- After deploy: edit and save one item in the app → saves as before.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/validate.js` | Line 159: `stringArray(b.colors, "colors", 50, COLOR_IDS)` (the allow-list check already exists in `stringArray`, line 96) | Core rule | Yes (`server/**`) |
| `server/validate.test.ts` | Update the shared colors/tags test (lines 122-130: `"x"` is no longer a valid colour); add colour table tests and a `parseBackup` colour case | R8; AC 1, 2 | Yes |
| `server/api.db.test.ts` | Line 144 `["đỏ", "vàng"]` → `["do", "vang"]`; add two DB tests (bad colour → 400 no write; stored unknown colours still load) | AC 1, 2, 4; existing test would fail | Yes |
| `server/README.md` | `PUT /api/items/:id` row (line 51): one clause "`colors` only ids from `COLOR_IDS` (else 400 `invalidValue`)" | Documented API contract | Yes |
| `src/data/mappers.ts` | `itemToRow` line 195: label → id, known id kept, anything else dropped (use the existing `own` helper) | Without it, saving an item that holds an unknown value would now 400 | No |
| `src/data/mappers.test.ts` | Replace test at lines 236-240 ("keeps unknown colors") with the new behaviour | R8; AC 4 | No |
| `docs/data-model.md` | Line 65: append "(enforced by the API since T-038; no DB constraint, older rows may hold other values)" | Keep the data model honest | No |

## Data model / migration
None. No migration, no CHECK constraint, no data rewrite (ticket out of scope).

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| PUT | `/api/items/:id` | unchanged body; `colors` now must be a subset of `COLOR_IDS` (exact, lower-case ids; duplicates of known ids accepted as today, A2) | unchanged | new failure: 400 `{ error: { code: "invalid_input", field: "colors", reason: "invalidValue" } }` | unchanged (signed-in user, own items) |
| POST | `/api/restore` | unchanged | unchanged | new failure: 400 `invalid_input`, field `items[<i>].colors`, reason `invalidValue` | unchanged |

Reason order inside `colors` follows `stringArray`: non-array → `invalidType`; > 50 entries → `tooMany`; non-string entry → `invalidType`; NUL or not in the list → `invalidValue` (the `tooLong` branch becomes unreachable for colours, harmless).

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/validate.test.ts` › parseItemInput › "colors: every COLOR_IDS value ok, all 16 together ok, [] and missing -> []" | AC1 known ids |
| `server/validate.test.ts` › parseItemInput › "colors: unknown id, label, wrong case, '' -> invalidValue" — cases `["purple"]`, `["Đen"]`, `["Đỏ"]`, `["đen"]` (no diacritic-insensitive match), `["DEN"]`, `["Den"]`, `[" den"]`, `[""]`, `["den", "x"]` (one bad among good), `["Hoạ tiết"]`, `["Đỏ".normalize("NFD")]` | AC2; Domain focus (diacritics, `đ`, empty) |
| `server/validate.test.ts` › parseItemInput › "colors: duplicates of a known id are kept as sent" (`["den","den"]` → `["den","den"]`) | Ticket test plan "duplicate"; A2 |
| `server/validate.test.ts` › existing "colors/tags: arrays of strings; ..." — split: tags keep the current assertions; colors: `Array(50).fill("den")` ok, `Array(51).fill("den")` → `tooMany`, `"x"` → `invalidType`, `[1]` → `invalidType` | Regression of unchanged reasons |
| `server/validate.test.ts` › parseBackup › "an item with an unknown colour -> items[0].colors invalidValue" | Restore writer (AC2) |
| `server/api.db.test.ts` › "colors: unknown id, label, wrong case -> 400 invalidValue, row unchanged" — create `uuid(9)` with `["purple"]` → 400 and `list()` has no such id; create `uuid(1)` with `["den"]` → 200; then PUT `uuid(1)` with `["Đen"]`, `["DEN"]`, `["den","nope"]` → each 400 `{code:"invalid_input", field:"colors", reason:"invalidValue"}`; row's `colors` still `["den"]` and `updated_at` unchanged | AC1, AC2 at the API + DB level |
| `server/api.db.test.ts` › "stored unknown colours still load via GET /api/items; a save with known ids replaces them" — insert directly via `pool.query` (pattern at line 105) an item with `colors '{purple,Đỏ,den}'` for `OWNER_A`; `GET /api/items` → 200 with those exact colours; PUT with `["do","den"]` → 200 and stored `["do","den"]` | AC4 |
| `src/data/mappers.test.ts` › "itemToRow keeps known colours, maps legacy labels, drops unknown ones" — `["Đen", "Lạ", "mystery", "DEN", "do", "constructor"]` → `["den", "do"]`; replaces the test at lines 236-240 (seasons assertion kept) | Client parity with server rule; prototype-key edge (`constructor`) |
| `src/data/mappers.test.ts` › existing round-trip at lines 85-104 (all labels) | Unchanged, must still pass |

## Approach
1. `server/validate.js:159`: pass `COLOR_IDS` as `allowed`. Keep `maxLen` 50 and the 50-entry cap as they are. No change to `parseBackup` (it reuses `parseItemInput`, errors come back as `items[i].colors`).
2. `src/data/mappers.ts:195`: `colors: it.colors.flatMap((c) => own(COLOR_TO_DB, c) ? [COLOR_TO_DB[c]] : own(COLOR_FROM_DB, c) ? [c] : [])` (or equivalent; must use own-property checks, not `?? c`, so `constructor` etc. never leak). Mirrors how seasons are already filtered on line 196. R6 met: labels ↔ ids only through `mappers.ts`.
3. Update/add the tests listed above; fix `api.db.test.ts:144`.
4. Docs: one clause in `server/README.md:51`, one parenthesis in `docs/data-model.md:65`.
5. Run the checks. Rules: R1 (all client saves still go through `WardrobeRepo`/`itemToRow`), R5/R2/R3/R4 untouched, R7 (no other cleanup; e.g. `rowToItem` stays tolerant), R8 (unit + DB tests), R9 not affected (no UI change).

Expected diff: about 80-120 changed lines, mostly tests.

## Specialist input used
None (no consults; areas data, security have no consult agent).

## Assumptions
For Ming at the plan-approval gate (each has a default the implementer uses unless Ming answers otherwise):
- **A1 — Unknown stored colours on edit: dropped silently on the next save.** The editor does not show them (no chip exists for them), `itemToRow` drops them, so the save succeeds. Until then they still show as raw text on the item card. Alternative: show them as extra removable chips with a note (UI work, a follow-up ticket).
- **A2 — Duplicates:** a known id sent twice is accepted and stored as sent, like `seasons` today (no behaviour change for valid input). Alternative: dedupe on the server, or reject with `invalidValue`.
- **A3 — Backup restore is strict:** a backup file with an unknown colour is rejected as a whole (400, field `items[i].colors`), consistent with categories and seasons. Consequence: if production holds unknown values (see the query in Ming verification), backups exported from it cannot be restored until those items are re-saved. Alternative: on restore only, drop unknown colours instead of rejecting.
- **A4 — Exact match only:** no case folding, trimming or label-to-id mapping on the server (`DEN`, ` den`, `Đen` are all rejected); mapping labels is the client's job (R6).
- **A5 — No new parity test:** `server/ai/parity.test.ts:100-104` already proves `COLOR_IDS` equals `Object.values(COLOR_TO_DB)` (in order), which is the ticket's parity criterion.
- **A6 — Reads stay tolerant:** `listItems`, `GET /api/backup`, `rowToItem` keep returning stored values as-is; no read-side filtering in this ticket.
- Hotspot: `server/README.md` is also edited by T-039 (same batch, env table) — different section, expect a trivial rebase. No other batch ticket (T-035, T-036, T-037, T-039) touches `server/validate.js`, `src/data/mappers.ts` or their tests.
- Gate: the plan touches High paths (`server/**`), so it needs Ming's plan approval (ticket Gate: plan-approval).

## Blocking questions
None.

## Split proposal
None.
