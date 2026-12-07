Status: READY

# Plan — F-706.8: Delete legacy BYOK ciphertext

> **High tier.** Every product file below is under `server/**` or `db/migrations/**`, so the loop stops after PLAN
> until Ming approves. **Precondition for IMPLEMENT (not for planning):** Ming's written confirmation that the shared
> key works (D52) must be recorded in `## Notes / answers from Ming` of `ticket.md`, dated and quoted. It is asked in
> the approval round of batch 2026-12-07-2. Without it the implementer must not start.

## Scope summary
- `docs/feature-list.md:307`: "**F-706.8 Legacy ciphertext deletion:** not runnable until Ming confirms in writing that the admin key works (irreversible)."
- `docs/feature-list.md:316` (F-706 AC): "After F-706.4 no code path decrypts a BYOK key; existing ciphertext is unchanged until F-706.8."
- `docs/feature-list.md:377` (OQ-5, answered by D52): "keep `DELETE /api/ai-settings/key`, because it is that user's own secret."
- `work/decisions.md` D52: "BYOK stops being read at the F-706.4 cutover; existing ciphertext is kept unchanged until Ming confirms in writing that the shared key works, then F-706.8 deletes it (irreversible). Until then a user can still delete their own stored key (`DELETE /api/ai-settings/key`)."
- `work/decisions.md` D45: "never run `server/migrate.js` from a dev machine against production (migrations ship only through the release pipeline, which backs up first)".
- Ticket Scope: "A new migration (or release-pipeline maintenance step) that deletes legacy BYOK ciphertext; never edit an applied migration." "Retire code that only existed to read or delete BYOK keys, if the plan shows it is unused." Out of scope: "Any change to the shared key storage, ledger or meter."

This plan does three things:
1. A new migration nulls the three BYOK key columns of `ai_settings`. It lifts FORCE RLS for the write and has a guard that fails the migration if any key value is left.
2. The server can no longer store new BYOK ciphertext. `PUT /api/ai-settings` rejects a body with `apiKey`, and `store.save` no longer writes key columns. Without this, AC2 would stop holding the first time someone sends a key.
3. Server code that is dead after step 2 is removed: `store.getSecret` and the BYOK `sealKey`/`openKey`/`openStoredKey` in `crypto.js`.

`DROP COLUMN` and the retirement of `DELETE /api/ai-settings/key` are follow-ups (see Specialist input and Assumptions).

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Ming's written confirmation that the shared key works is recorded in `## Notes / answers from Ming` before IMPLEMENT starts. | The orchestrator checks `work/tickets/F-706.8/ticket.md` before dispatching IMPLEMENT: a dated quote from Ming that the shared/admin key works (D52). The reviewer checks the same entry exists and is older than the first commit on `ticket/F-706.8`. |
| 2 | After the change no legacy BYOK ciphertext remains in the database. | `server/ai/byokPurge.db.test.ts` › "purges key columns of every user, as the NOSUPERUSER owner with FORCE RLS". After the migration, `select count(*) from ai_settings where key_ciphertext is not null or key_hint is not null or key_updated_at is not null` = 0. Seeded rows: three users, two with `v2:` keys. It runs with `ownerSub: OWNER_A`, so FORCE RLS would otherwise hide B's row. Also "the guard fails the file when the no-force wrap is missing". **No new ciphertext afterwards:** `server/ai/routes.test.ts` › "PUT with apiKey → 400 bad_request, store.save not called". `server/ai/store.db.test.ts` › "save never writes key columns, even when handed a sealed value". `server/ai/cutover.test.ts` › "no server code seals, opens or reads a BYOK key". |
| 3 | Shared key storage, credits and spend data are unchanged (test). | `server/ai/byokPurge.db.test.ts` › "ai_app_keys, credit_settings, credit_grants, credit_ops and ai_spend_ops are identical before and after". Each table is snapshotted through the admin pool as `select to_jsonb(t) from <table> t order by 1::text` and compared with `toEqual`. The same test checks that `ai_settings` keeps its row count, `user_id`, `provider` and `model`. |
| 4 | All checks pass (format, typecheck, test, build). | `pnpm format:check`, `pnpm typecheck`, `pnpm test` (with Postgres available, so the `*.db.test.ts` files run and are not skipped; record it in impl-log), `pnpm build`. |

## Ming verification after merge
- Merge timing: merge this PR only after the release that carries F-706.4 + F-706.7 is live and Ming has confirmed the shared key (Q1).
- In the deploy run of the release that carries this migration (`deploy-tudocuatui`, deployment repo), check that the `backup` step succeeded before `migrate`. The step is `deploy/deployment-repo/.github/workflows/deploy-tudocuatui.yml:168-176`: `docker compose -p postgres -f "$HOME/srv/postgres/compose.yml" exec -T pg-backup /backup.sh`. Its comment reads "same sidecar and folder as the nightly dumps", and restore follows `ops/backup/RESTORE.md` on the server. Then check that `migrate` is green. The migration's own guard makes a partial purge fail the deploy. In that case the old app keeps running and nothing is replaced.
- Optional spot check by Ming: `select count(*) from ai_settings where key_ciphertext is not null or key_hint is not null` returns 0 on production.
- Backup residue (Q4): that dump, and every earlier nightly dump, still holds BYOK ciphertext that the KEK can open. Ming decides how long they are kept. The default is in Q4.
- In the app: the AI & credit panel no longer shows the "Xoá key cũ" row for any account, because `hasKey` is now false for every account.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `db/migrations/20261207120000_ai_settings_purge_byok.sql` (new) | Header comment: F-706.8, D52, irreversible. Manual rollback: "none; the ciphertext is gone. The only copy is the pre-deploy dump of the release pipeline's `backup` step (pg-backup `/backup.sh`, `ops/backup/RESTORE.md`) and earlier nightly dumps." Expand-safe: the previous image reads `key_hint` null, so `hasKey` is false and nothing breaks. Body: see Data model. | AC2. Never edit an applied migration. | **Yes** |
| `db/migrations/README.md` | Add one bullet for `20261207120000_ai_settings_purge_byok`. It covers: F-706.8 nulls `key_ciphertext`/`key_hint`/`key_updated_at` of every `ai_settings` row; it is irreversible; it lifts FORCE on `ai_settings` for the write; the guard runs before FORCE is restored; DROP COLUMN is a later contract step. | Documents the irreversible step next to the T-019.3 precedent (`README.md:13-14`). | **Yes** |
| `server/ai/validate.js` (lines 35-51) | `parseSettingsBody` accepts exactly `{ provider, model }`. `apiKey` becomes an unknown field and gets `bad_request`. The return type drops `apiKey?`. Update the JSDoc. | AC2: no new key reaches the store. | **Yes** |
| `server/ai/routes.js` (lines 1-18, 54-92) | Remove the key branch of PUT (lines 68-83) and the imports `sealKey`, `keyHintOf` and `validateApiKeyFormat`. Keep `maskHint`, which `toView` uses. `input` becomes `{ provider, model }`. `save` now returns the row directly (no `ok`/`key_required` branch). Rewrite the header comment (lines 2-6): PUT saves provider and model only; DELETE /key stays until the follow-up; the ciphertext was deleted by F-706.8. GET and DELETE are unchanged. | AC2. Dead code after the change. | **Yes** |
| `server/ai/store.js` | `save(userId, { provider, model })` does a single upsert of provider and model (the current non-sealed branch, lines 72-77) and returns `AiSettingsRow`. Remove the `sealed` branch, the `select … for update` and the `key_required` branch (lines 52-61). Remove `getSecret` (lines 82-98). Update the `AiStore` typedef (lines 8-15). Keep `get`, `clearKey`, `COLUMNS` and `toRow` (`hasKey` is still derived from `key_hint`). | AC2. `getSecret` has no caller: `cutover.test.ts:35` pins it to `store.js` only, and grep finds no other non-test caller. | **Yes** |
| `server/ai/crypto.js` (lines 2-4, 9, 13-17, 41-85) | Remove `sealKey`, `openStoredKey`, `openKey`, `aad` and `VERSION`. Keep `importKek`, `fromBase64`, `IV_BYTES`, `B64`, `sealAppKey`, `openAppKey` and `APP_KEY_VERSION`. Rewrite the file header: shared app keys only; BYOK v2 sealing was retired in F-706.8. | Dead code. After the routes change the only users are tests (grep: `routes.js:10` is the last non-test import). | **Yes** |
| `server/ai/crypto.test.ts` | Remove the BYOK cases (lines 11-88 except the `importKek` case at 90-95, and `describe("openStoredKey")` at 97-134). Rewrite the cross-check at 184-209 as "a `v2:`-prefixed string is not an app key". It uses a literal `v2:` + base64 of 40 random bytes and expects `openAppKey` to throw `unreadable`. Trim the import (line 5). | Follows the crypto removal. | **Yes** |
| `server/ai/cutover.test.ts` (lines 29-37) | `mentioning(/\bopenStoredKey\b\|\bopenKey\b\|\bsealKey\b/)` → `[]`. `mentioning(/\bgetSecret\b/)` → `[]`. Add: in `read("store.js")` the string `key_ciphertext` appears only in the `clearKey` statement, so no insert or upsert writes it. Rename the describe to "BYOK keys are never sealed, opened or read (F-706.4, F-706.8)". | AC2 (structural). | **Yes** |
| `server/ai/routes.test.ts` | `Saved` loses `sealed`. The fake store loses `getSecret`, `secret`, `calls` and the `key_required`/keep logic: `save` upserts provider and model and keeps `keyHint`/`hasKey` from the existing row. Lines 7, 13, 83: drop `openKey`/`sealKey`/`OTHER_KEY` if unused. Lines 162-178: the two `invalid_key_format` rows become `bad_request`. Lines 180-190: send no `apiKey`. Replace `describe("PUT key handling")` (203-232) with "PUT with apiKey → 400 bad_request, store.save not called" and "PUT without key keeps an existing hasKey (legacy row) and saves hasKey:false for a new row". Line 351: drop `ok.saved.map(...)`, because `saved` carries no key now. Keep the DELETE, rate-limit and sentinel cases. | AC2, and follows the store/validate change. | **Yes** |
| `server/ai/validate.test.ts` (lines 5-29) | "accepts {provider, model} with or without apiKey" becomes "accepts exactly {provider, model}; apiKey (any type) → bad_request". | Follows `parseSettingsBody`. | **Yes** |
| `server/ai/store.db.test.ts` | Line 9: drop `openKey`/`sealKey`. Lines 69-86: the round trip saves without a key. `clearKey` runs against a row seeded by a direct insert of `'v2:AAAA','cdef'`. Remove the `key_required` (88-103) and `getSecret` (105-122) cases. Lines 124-136: seed A's key by insert; B's save and clear leave A's key in place (checked with `get`, `hasKey: true`). Lines 148-155: drop `getSecret`. Replace "stores ciphertext, never the key" (159-170) with "save never writes key columns, even when handed a sealed value". It calls `save(OWNER_A, { provider, model, sealed: {...} } as never)`, then checks `select key_ciphertext, key_hint, key_updated_at` is all null. | AC2. Follows the store change. | **Yes** |
| `server/isolation.db.test.ts` (lines 334-481) | Add a helper `seedKey(user)`: `update ai_settings set key_ciphertext = 'v2:AAAA', key_hint = 'cdef', key_updated_at = now() where user_id = $1` through `pool`. Use the same pool the BYOK-copy test already uses at line 421. Replace `save("a", { ...base_, apiKey: KEY_A })` at lines 406, 419, 438 and 473 with `save("a", base_)`, followed by `seedKey(OWNER_A)` where the case needs `hasKey` (406, 419). Drop `KEY_A` if it is unused afterwards. The assertions stay the same. | These cases PUT a key, which now answers 400. | **Yes** |
| `server/ai/byokPurge.db.test.ts` (new) | The migration test (see Tests). | AC2, AC3. | **Yes** |
| `server/README.md` (line 154) | Update the `/api/ai-settings` paragraph. PUT takes `{ provider, model }`; `apiKey` → 400 `bad_request`. Since F-706.8 no BYOK key is stored or sealed. `DELETE /key` stays (idempotent) until the follow-up. Remove the stale `POST /api/ai-settings/test` sentence (F-706.4 already removed that route, `cutover.test.ts:39-42`) and the BYOK AAD sentence. | The docs must match the API. | **Yes** |

Not touched:
- `server/api.js`: routing is unchanged.
- `server/ai/catalog.js` and `src/shared/ai/errors.ts`: `key_required` and `invalid_key_format` stay. Admin keys use `invalid_key_format`, and the files are parity-tested.
- `server/ai/mask.js`: `appKeys.js` still uses it.
- `server/ai/tagPhoto.test.ts` and `suggestOutfits.test.ts`: their stores are `as unknown as AiStore`, so a leftover fake `getSecret` still typechecks and still asserts that it is never called.
- `server/migrator.js`.
- Everything in `src/**`.

## Data model / migration
`db/migrations/20261207120000_ai_settings_purge_byok.sql` (body, after the header comment):

```sql
-- ai_settings is FORCE RLS: without lifting it the owner role sees only its own row (or none) and the update
-- silently changes nothing. The ALTER also takes ACCESS EXCLUSIVE, so no write can interleave.
alter table ai_settings no force row level security;

-- All three together: ai_settings_key_pair_chk requires (key_ciphertext is null) = (key_hint is null).
update ai_settings set key_ciphertext = null, key_hint = null, key_updated_at = null
 where key_ciphertext is not null or key_hint is not null or key_updated_at is not null;

-- Guard BEFORE force is restored: under FORCE the owner sees no other user's rows, so a count would pass trivially.
-- It therefore first asserts that FORCE is really lifted, then that no key value is left. Constant messages, no row data.
do $$
begin
  if (select relforcerowsecurity from pg_class where oid = 'ai_settings'::regclass) then
    raise exception 'byok purge: row level security still forced';
  end if;
  if exists (select 1 from ai_settings
              where key_ciphertext is not null or key_hint is not null or key_updated_at is not null) then
    raise exception 'byok purge incomplete';
  end if;
end $$;

alter table ai_settings force row level security;
```

- No column, constraint, index or policy changes. `ai_settings` stays, because `credit_ledger` and `credit_ops_replay` read `user_id from ai_settings`, `migrator.js:123` lists it, and `provider`/`model` are still the user's preference.
- The `ai_settings_updated_at` trigger bumps `updated_at` on purged rows. This is accepted, as in the T-019.3 precedent (`migrator.db.test.ts:462`).
- The runner's `assertRlsForced` (`migrator.js:137-156`) passes, because the file leaves `ai_settings` forced. The file has no `begin`/`commit` and closes with `end $$;` (`db/migrations/README.md:7-8, 33-34`).
- Downgrade: none. This is irreversible (D52). Recovery is only possible from the pre-deploy dump (see Ming verification).
- Image rollback: safe. The previous image reads null key columns as `hasKey: false`, and BYOK has not been read since F-706.4.
- Timestamp `20261207120000` sorts after the latest file, `20261201120000_suggest_cache.sql`. If another branch lands a later migration first, keep this one later than that (rename before merge).

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| PUT | `/api/ai-settings` (changed) | `{ provider, model }` only; any other field, including `apiKey`, → 400 | `200 { settings: AiSettingsView }` (unchanged shape; `hasKey` false after the purge) | 400 `bad_request` (was `invalid_key_format` for a bad key; `key_required` no longer returned), 400 `invalid_provider`/`invalid_model`, 413, 415, 429, 503 (unchanged) | signed-in user, own row |
| GET | `/api/ai-settings` | unchanged | unchanged | unchanged | own row |
| DELETE | `/api/ai-settings/key` | unchanged (kept; a no-op on a purged row) | unchanged | unchanged | own row |

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/byokPurge.db.test.ts` › "purges key columns of every user, as the NOSUPERUSER owner with FORCE RLS". It follows the pattern in `credits.db.test.ts:563-584`: `createTestDb({ owner: true })`, copy the files `< NEW` into a temp dir, `runMigrations` with `ownerSub: OWNER_A`, then seed through the admin pool. Seeds: A (`gemini`, `v2:` ciphertext, hint, `key_updated_at`), B (`claude`, `v2:` ciphertext, hint) and C (no key). Then run `realDir` with `ownerSub: OWNER_A`. Asserts: all key columns are null for A, B and C; same row count; `user_id`/`provider`/`model` unchanged; `ai_settings` is still `relforcerowsecurity`. | AC2. FORCE RLS handling: B's row is outside the owner's policy. |
| `byokPurge.db.test.ts` › "ai_app_keys, credit_settings, credit_grants, credit_ops and ai_spend_ops are identical before and after". Seed one `ai_app_keys` row (`app-v1:…`), welcome/monthly grants, one `credit_ops` row and one `ai_spend_ops` row. Reuse the insert shapes from `credits.db.test.ts:32-62` and `spend.db.test.ts`. Snapshot as JSON before and after. | AC3. |
| `byokPurge.db.test.ts` › "the guard fails the file when the no-force wrap is missing". Copy the new file into the temp dir with only the `alter table ai_settings no force row level security;` line removed (string replace; assert that the replace changed the text). `runMigrations` rejects with `/byok purge/`, B's ciphertext is still present (the transaction rolled back), and the version is not recorded. A plain count guard would pass here, because under FORCE it sees nothing. This is why the guard checks `relforcerowsecurity` first. | The guard catches the silent no-op (consult risk 1). |
| `byokPurge.db.test.ts` › "re-running the purge body is a no-op". Execute the file body again through the admin pool: no error, and the rows equal the earlier snapshot. | Idempotence. |
| `server/ai/routes.test.ts` › "PUT with apiKey → 400 bad_request, store.save not called". Cases: a valid key, an empty string, a non-string. `saved` stays empty. | AC2 (route). |
| `routes.test.ts` › "PUT without key keeps an existing hasKey (legacy row) and saves hasKey:false for a new row" | Regression for the remaining PUT behaviour. |
| `server/ai/validate.test.ts` › "accepts exactly {provider, model}; apiKey (any type) → bad_request" | Parser (R8). |
| `server/ai/store.db.test.ts` › "save never writes key columns, even when handed a sealed value"; plus the reworked round trip, two-user and bad-user cases | AC2 (store), RLS per user. |
| `server/ai/cutover.test.ts` › "no server code seals, opens or reads a BYOK key" (`sealKey`/`openKey`/`openStoredKey`/`getSecret` → `[]`; `key_ciphertext` only in `clearKey`) | AC2 (structural). |
| `server/ai/crypto.test.ts` › "a `v2:`-prefixed string is not an app key" | Keeps the app-key cross-check after the BYOK functions go. |
| `server/isolation.db.test.ts` › the existing `ai_settings` cases, still green with seeded keys | Per-user isolation of GET/PUT/DELETE. |

## Approach
1. **Gate.** Do not start until the ticket's `## Notes / answers from Ming` holds Ming's written D52 confirmation (AC1).
2. **Migration first.** Write the SQL file and `byokPurge.db.test.ts`. Run the DB tests against a local Postgres (never production, D45). Update `db/migrations/README.md`.
3. **Stop new ciphertext.**
   - `parseSettingsBody` rejects `apiKey`.
   - Trim the PUT key branch in `routes.js`.
   - Simplify `store.save`.
   - Update `validate.test.ts`, `routes.test.ts` and `store.db.test.ts`.
4. **Remove dead code.**
   - Grep again before deleting: `rg -n '\bgetSecret\b|\bsealKey\b|\bopenKey\b|\bopenStoredKey\b' server src --glob '!**/*.test.ts' --glob '!server/test/**'`. It must return only the definitions.
   - Remove `getSecret` and the BYOK crypto functions.
   - Update `crypto.test.ts` and `cutover.test.ts`.
5. **Fix callers in tests.** Switch the PUT-with-key cases in `isolation.db.test.ts` to `seedKey`.
6. **Docs and checks.**
   - Update `server/README.md:154`.
   - Run `pnpm format`, then `pnpm format:check`, `pnpm typecheck`, `pnpm test` (with Postgres, so no db test is skipped; note the skip count in impl-log) and `pnpm build`.
7. **PR body.** State "Irreversible (D52). Merge only after the F-706.4 + F-706.7 release is live and Ming confirmed the shared key", and name the pipeline `backup` step.

Rules:
- R1: no client change. The client keeps `GET /api/ai-settings` and `DELETE /api/ai-settings/key`.
- R2 (as adapted to `db/migrations/`, D44): a new file, RLS kept forced, no applied file edited, applied by the release pipeline only.
- R3/R4: secrets are removed and never logged. The guard message is constant.
- R7: DROP COLUMN, the DELETE route, `key_required` and client copy are follow-ups.
- R8: there are tests for the parser, the store, the route and the migration.

## Specialist input used
`consult-database-optimizer.md`:
- Adopted:
  - Rec. 1: update-to-null of all three key columns, keeping the table and the columns.
  - Rec. 3: the `no force` / `force` wrap following the 20261124120000 pattern, plus a constant-message guard. Changed: the guard runs *before* FORCE is restored and first asserts that FORCE is lifted. The consult's count-only guard would pass trivially under FORCE, because it sees no other user's rows.
  - Rec. 4: no rollback (dump only), and the pipeline backup named by its real step.
  - Rec. 5: the DB test seeds, the identical-tables check, idempotence, and the PUT-with-key test.
  - Risks: all three columns are nulled together (pair check), and callers were re-grepped before deletion.
- Adopted with a change (Rec. 2):
  - `getSecret`, `sealKey`, `openKey` and `openStoredKey` are removed in this PR, with `cutover.test.ts` and `crypto.test.ts` updated as the consult required.
  - PUT **rejects** `apiKey` (400 `bad_request`) instead of ignoring it, so a stale client gets an explicit error, not a silent success.
  - `DELETE /key` and `clearKey` stay, as recommended.
- Deferred to follow-ups:
  - DROP COLUMN, because an older image selects `key_hint` and would get 42703.
  - Retirement of `DELETE /api/ai-settings/key`, after a client release no longer calls it.
- Not adopted: a `check (key_ciphertext is null)` constraint was considered as a DB-level lock. It would block seeding the legacy rows that the kept DELETE/`hasKey` paths are tested with. Belongs with the DROP COLUMN contract step, which removes the possibility completely.

## Assumptions
- **Built on the F-706.7 plan** (READY, branch `claude/beautiful-hypatia-o9myw3`, not merged yet). After F-706.7 no client code calls `PUT /api/ai-settings` or `POST /api/ai-settings/test` (`save`/`test` are removed from `AiSettingsClient`). The client keeps `GET /api/ai-settings` and `DELETE /api/ai-settings/key` for the "Xoá key cũ" row in `AiCreditsPanel.tsx`, which shows only while `hasKey`. After this purge `hasKey` is always false, so the row never renders, with no client change. This plan therefore touches no `src/**` file. The PUT change only affects a stale pre-F-706.7 bundle, which gets `bad_request`.
- Release order: F-706.4 is on `main`, and F-706.7 must merge before any release (its plan, D52/D55). This migration is expand-compatible with that release's image, so even if it ships in the same release nothing breaks. The intended order is still F-706.4 + F-706.7 live → Ming confirms → this PR merges (Q1).
- Residual window: between `migrate` and the container replace, the old image could still accept a hand-crafted PUT with a key and seal it. The window is seconds long, needs a deliberate request, and the key would be the caller's own. The DROP COLUMN follow-up removes it for good. Ming's optional count check covers it.
- `pnpm test` runs the `*.db.test.ts` files only when Postgres is available (`dbAvailable`). The implementer runs them against a local test database and records that they ran.
- Hotspots: no ticket is `IN_PROGRESS`, `REVIEW` or `DONE` (`work/backlog.md`). F-706.7 (same batch) is client-only and shares no file with this plan. `server/isolation.db.test.ts` and `server/ai/routes.test.ts` are shared test files that other AI tickets also edit, so expect a rebase if one lands first.
- Follow-ups (not in this diff, R7):
  1. Contract migration: drop `key_ciphertext`, `key_hint` and `key_updated_at` and the pair check, once no deployed image selects them.
  2. Retire `DELETE /api/ai-settings/key`, `clearKey`, `hasKey`/`keyHint` in `AiSettingsView`, the "Xoá key cũ" row and `CREDITS_COPY.oldKey`, in one diff (F-706.7 plan, Assumption 3).
  3. Drop `key_required` from `server/ai/catalog.js`, `src/shared/ai/errors.ts` and `AI_ERRORS`.
  4. The leftover fake `getSecret` in `tagPhoto.test.ts` and `suggestOutfits.test.ts`.

## Blocking questions
None. Non-blocking questions for the batch approval round; each default applies if Ming does not answer:
- **Q1 Merge timing.** Should this PR merge only after the F-706.4 + F-706.7 release is live in production and Ming has confirmed the shared key there? *Default: yes.* The D52 confirmation is the IMPLEMENT gate, and the merge waits for that release.
- **Q2 PUT with a key.** Reject with 400 `bad_request`, or silently ignore the key? *Default: reject.* A stale client sees an error instead of a false "saved".
- **Q3 Dead crypto code.** Remove `sealKey`/`openKey`/`openStoredKey` and `getSecret` now (about 150 deleted lines, mostly tests), or keep them for a later cleanup? *Default: remove now*, since nothing outside tests calls them after this change.
- **Q4 Backup retention.** The pre-deploy dump (pg-backup `/backup.sh`, the same folder as the nightly dumps) and earlier dumps still contain BYOK ciphertext that the KEK can open. The repo does not define how long the sidecar keeps them. *Default:* the existing rotation of the pg-backup sidecar applies, and Ming adds a `work/ming-todo.md` item to make sure dumps older than 30 days after this deploy are gone. That item is Ming's step; the implementer does not edit `ming-todo.md`.
- **Q5 DROP COLUMN / DELETE route.** Both are deferred to follow-up tickets (see Assumptions). *Default: yes, deferred.*

## Split proposal
None. About 200 added and 350 deleted lines (mostly tests), one implement/review cycle.
