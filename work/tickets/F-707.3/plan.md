Status: READY

# Plan — F-707.3: Same-day suggestion cache in Postgres

## Scope summary
`docs/feature-list.md` E7, F-707 (lines 320-333):
- Line 323: "**F-707.3 Same-day cache:** server-side cache in Postgres."
- AC used here:
  - Line 329: "A repeat request on the same UTC+7 day with the same wardrobe fingerprint, occasion and weather bucket makes no provider call and costs 0 credits."
  - Line 330: "The fingerprint covers item ids and prompt metadata, not wear logs, so logging a wear does not spend a credit."
  - Line 331: "The existing shuffle action is a new AI suggestion (1 credit) and replaces the cached result."
  - Line 333: "A client disconnect after dispatch does not waste the call: the result is stored and committed, and a retry with the same idempotency key gets it."
- Line 332 ("Changing weather or place never triggers a paid call by itself ...") is F-707.4 (UI), out of scope.

Ticket scope: "Per-user cache table (RLS in the same migration) keyed by UTC+7 day, wardrobe fingerprint, occasion
and weather bucket. Fingerprint over item ids and prompt metadata, not wear logs. Shuffle ("Đổi gợi ý") bypasses and
replaces the cached result. Result stored when the provider answers, so a client disconnect after dispatch does not
lose it; a retry with the same idempotency key gets it." Out of scope: "Credit charging itself (F-706.4); UI (F-707.4)."

D53 (prices) is unchanged: a suggestion costs 1 credit; a cache hit costs nothing because it never reaches
`runPaidCall` (no reserve). R2 / D32 (RLS on every table) and R5 (wear values never stored) apply.

Contract this plan builds on: `work/tickets/F-707.2/plan.md` (READY, same batch, not yet implemented):
- parsed body `{ candidateIds (≤20, lowercased, deduped), season, weather: {cold, hot, rain}, avoidIds: string[], occasion: "di_lam" | "di_choi" | "hen_ho" | "du_tiec" | "du_lich" | null }`;
- idempotency hash `hashJson({ candidateIds, season, weather, avoidIds, ...(occasion ? { occasion } : {}) })`;
- server cap 20 candidates (`SUGGEST_LIMITS.candidates`).
This ticket does **not** change the body contract or the hash.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Repeat request, same UTC+7 day + fingerprint + occasion + weather bucket → no provider call, 0 credits | Route `server/ai/suggestOutfits.test.ts › same-day cache › second identical request with a new Idempotency-Key is a hit: same body, 1 fetch total, credits.log only one reserve, balance 999, no spend reserve, no limiter use`. Miss per key part: `› a different day (fake now across 17:00Z), occasion, weather flag, season or wardrobe metadata is a miss and pays`. Unit `server/ai/suggestCache.test.ts › cacheKey / weatherBucket / suggestFingerprint` |
| 2 | Fingerprint covers item ids + prompt metadata, not wear logs | Unit `suggestCache.test.ts › suggestFingerprint › changes with id, name, category, colors, seasons, material; unchanged by wear_count, last_worn and row order`. Route `› logging a wear (wear_count / last_worn change) between two requests is still a hit` |
| 3 | Shuffle is a new AI suggestion (1 credit) and replaces the cached result | Route `› shuffle (non-empty avoidIds) bypasses a cached row, pays 1 credit, and the next normal request returns the shuffle result`. DB `server/ai/suggestCache.db.test.ts › put on the same key replaces result` |
| 4 | Client disconnect after dispatch: stored and committed, retry with same key gets it | Route `› client disconnect after dispatch: the provider call is not aborted, the op commits, the cache row is written; a retry with the same key returns the stored outfits with no second fetch and balance 999`, and `› cache write fails: the call still answers 200 and a same-key retry is served by the credit replay` |
| 5 | Cache table has RLS, covered by RLS tests; never served across users | `server/rls.db.test.ts` (catalog, `pg_policies`, withUser A/B, new `suggest cache (F-707.3)` block), `server/schema.db.test.ts` (forced + `user_id` lists), `suggestCache.db.test.ts › B never reads A's row with an identical key; B's put does not touch A's row`, route `› same key parts for user B are a miss` |
| 6 | All checks pass | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` green, recorded in impl-log. DB tests need the test Postgres (`dbAvailable`); impl-log records that they ran, not skipped |

## Ming verification after merge
- Apply the migration on the home server through the normal `migrate` one-shot (Ming's step, R2 / guardrail).
- Optional smoke after deploy: open "Gợi ý trang phục" with AI on twice on the same day without changing anything;
  the credit balance drops by 1, not 2. (Fully observable only after F-707.4 ships the explicit-tap UI.)

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `db/migrations/20261201120000_suggest_cache.sql` (new) | Table `suggest_cache`, ENABLE + FORCE RLS, `owner_only` policy, manual-rollback comment | AC 1, 5 | **Yes** |
| `server/migrator.js` | Lines 113-128: add `SUGGEST_CACHE_VERSION = "20261201120000"` and `suggest_cache: SUGGEST_CACHE_VERSION` to `RLS_TABLES` | The runner must refuse a later file that leaves the table unforced | **Yes** |
| `server/ai/suggestCache.js` (new) | Pure `weatherBucket`, `suggestFingerprint`, `cacheOccasion`, `isUsableCached`; `createSuggestCache(pool)` with `get` / `put` under `withUser` | AC 1-3, 5 | **Yes** |
| `server/ai/paidCall.js` | Optional `onCommitted(result)` hook in `PaidCall` typedef (lines 68-81); called after `credits.commit` returns `committed` (line 170-171), before `sendJson`; its error is caught and logged with fixed fields | AC 4 (store even if the client left) without failing a committed call | **Yes** |
| `server/ai/suggestOutfits.js` | Compute `today` once; build the cache key after candidate load; lookup before the limiter (line 68) unless shuffle; pass `onCommitted` to `runPaidCall`; stop passing `signal` to `suggestWithGemini` (line 100); header comment | AC 1-4 | **Yes** |
| `server/ai/routes.js` | `AiContext` typedef (line 21): add `suggestCache?: ... | null` | Typecheck | **Yes** |
| `server/app.js` | `ai` deps typedef (line 25) + `aiContext` (lines 76-92): `suggestCache: ai.suggestCache ?? (pool ? createSuggestCache(pool) : null)` | Wiring, injectable for route tests like `credits` | **Yes** |
| `server/test/fake-ai.ts` | Add `fakeSuggestCache({ failPut?, failGet? })`: in-memory map keyed by user + key parts, `gets` / `puts` logs | Route tests use fakes for every DB-backed AI store (fakePool answers every query as the candidate query, `suggestOutfits.test.ts:117-130`) | **Yes** |
| `server/ai/suggestCache.test.ts` (new) | Pure unit tests | R8 | **Yes** |
| `server/ai/suggestCache.db.test.ts` (new) | Real Postgres store tests (pattern of `server/ai/credits.db.test.ts:1-30`) | AC 3, 5 | **Yes** |
| `server/ai/suggestOutfits.test.ts` | `start()` (lines 67-155) takes/returns a `suggestCache` fake; new `describe("same-day cache")` | AC 1-5 | **Yes** |
| `server/ai/paidCall.test.ts` | `setup()` (lines 140-177) accepts `onCommitted`; 3 tests | Hook semantics | **Yes** |
| `server/rls.db.test.ts` | Lines 22-24, 50-86, 279-294, 296-434: add the table to lists, seed, truncate, catalog, `pg_policies`; new isolation block after line 277 | AC 5 | **Yes** |
| `server/schema.db.test.ts` | Lines 250-281: add `suggest_cache` to the forced list and the `user_id NOT NULL uuid` list | Exact-list catalog tests would fail otherwise | **Yes** |
| `server/migrator.db.test.ts` | Lines 683-696: add `suggest_cache` to the "all tables forced" list (rename "eight" in the title); one guard test like lines 744-758 (a later file that unforces `suggest_cache` fails and rolls back) | Guard coverage for the new `RLS_TABLES` entry | **Yes** |
| `db/migrations/README.md` | Line 27: `suggest_cache` (F-707.3) is not part of backup and restore | Docs | **Yes** |
| `docs/data-model.md` | Line 3: one sentence on `suggest_cache` | Data model is a scope source | No |
| `server/README.md` | Line 162 (suggest-outfits): same-day cache, shuffle = non-empty `avoidIds`, a hit costs 0 and makes no provider call | Docs match behaviour | **Yes** |

No other files. `src/**` is not touched (F-707.4 owns the client).

## Data model / migration
New file `db/migrations/20261201120000_suggest_cache.sql` (expand-only; an older image never reads the table, so an
image rollback is safe). No `begin`/`commit`, no `grant`, no `create index concurrently` (README:5-8).

```sql
-- F-707.3: same-day outfit-suggestion cache (one row per user, UTC+7 day, wardrobe fingerprint, occasion, weather bucket).
--   fingerprint     sha256 hex over the loaded candidates' ids and prompt metadata (never wear_count / last_worn, R5).
--   occasion        an occasion id, or 'none' when the request had no occasion.
--   weather_bucket  'c{0|1}h{0|1}r{0|1}:{season}', e.g. 'c1h0r0:winter'.
--   result          the 200 body ({ outfits: [{ itemIds, reason }] }) of the paid call that filled the row.
-- Expand-only: an older image never reads this table. Not part of backup and restore. No FK to items: a stale row is
-- never read because the fingerprint changes when the active candidate set or its metadata changes.
--
-- Manual rollback (never run automatically):
--   drop table suggest_cache;

create table suggest_cache (
  user_id uuid not null,
  day date not null,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  occasion text not null check (occasion ~ '^[a-z_]{1,32}$'),
  weather_bucket text not null check (weather_bucket ~ '^c[01]h[01]r[01]:[a-z]{1,16}$'),
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, day, fingerprint, occasion, weather_bucket)
);

alter table suggest_cache enable row level security;
alter table suggest_cache force row level security;
create policy owner_only on suggest_cache for all
  using (user_id = (select app_user_id()))
  with check (user_id = (select app_user_id()));
```
- The PK starts with `user_id`, so it serves the per-user lookup and the per-user cleanup
  (`user_id = $1 and day < $2`). No other index (consult: at most ~6 rows per user per day).
- The occasion check is a shape check, not the enum, so a later enum change needs no migration; the route only ever
  writes validated ids or `'none'`.
- Downgrade: the manual rollback above. The migration touches none of the existing tables' rows, so no
  `no force` / `force` wrapping is needed.

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| POST | `/api/ai/suggest-outfits` | Unchanged from F-707.2 (header `Idempotency-Key` required; body `candidateIds`, `season`, `weather`, optional `avoidIds`, optional `occasion`) | Unchanged shape `200 { outfits: [{ itemIds, reason }] }`. **New:** a cache hit answers 200 with the stored body | Unchanged. A hit never answers 402 / 409 / 429 / 503 `ai_cap_reached` because it skips the limiter, the shared key, the reserve and the spend cap. A missing / bad `Idempotency-Key` is still 400 before anything else | Signed-in user, unchanged |

Behaviour notes (for F-707.4 and F-706.9):
- **Cache key** = (user, `vnToday(now())` computed once at request start, `suggestFingerprint(rows)`,
  `occasion ?? "none"`, `weatherBucket(season, weather)`).
- **Shuffle = non-empty `avoidIds`.** Such a request skips the lookup, makes the paid call (1 credit) and on commit
  replaces the row under the same key (the key has no `avoidIds`). A request with no or empty `avoidIds` may hit.
  F-707.4's plan sends `avoidIds` only from "Đổi gợi ý" (its consult: toggle-on `avoid: []`), which matches.
- A hit is stateless: no `credit_ops` row, no spend row, no limiter count. Retrying a hit's key is another hit.
- Fewer than 2 loaded candidates still answers `{ outfits: [] }` for free before the lookup (unchanged).
- The idempotency hash is unchanged (F-707.2 shape).

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/suggestCache.test.ts › weatherBucket › 'c1h0r0:winter'; each flag and the season change the bucket` | Key part |
| `… › cacheOccasion › null → 'none'; each of the five ids passes through` | Key part, missing occasion |
| `… › suggestFingerprint › 64-hex; changes when an id, name, category, colors, seasons or material changes; changes when an item is added or removed` | AC 2 |
| `… › suggestFingerprint › unchanged by wear_count, last_worn and by row order` | AC 2, R5 |
| `… › suggestFingerprint › Vietnamese name with NFC vs NFD diacritics ("Áo dài đỏ") gives different fingerprints` (raw values hashed, a miss is the safe side) and `null name / null material are hashed as null` | Domain focus: diacritics, null fields |
| `… › isUsableCached › true for a stored body whose every itemId is in the loaded rows; false for a missing outfits array, a foreign id, a non-object` | Defensive hit check |
| `server/ai/suggestCache.db.test.ts › get on an empty table → null; put then get → the stored body` | Store |
| `… › put on the same key replaces result (one row)` | AC 3 |
| `… › each key part (day, fingerprint, occasion, weather_bucket) separates rows` | AC 1 |
| `… › put deletes the caller's rows older than yesterday, keeps yesterday and today, never touches another user's rows` | Cleanup |
| `… › B never reads A's row with an identical key; B's put with the same key creates B's own row and leaves A's result unchanged` | AC 5 |
| `server/rls.db.test.ts › withUser(A) sees only A's rows; withUser(B) only B's` (now includes `suggest_cache` via `READABLE`) and `› no GUC: every table and the view return 0 rows` | AC 5 |
| `server/rls.db.test.ts › suggest cache (F-707.3) › B cannot select A's row; insert for A → 42501; update/delete of A's row touch 0 rows` | AC 5 |
| `server/rls.db.test.ts › catalog …` and `› pg_policies …` (add `suggest_cache` and `row("suggest_cache")` between `locations` and `wear_logs`) | AC 5 |
| `server/schema.db.test.ts › RLS enabled and forced on all tables; user_id is NOT NULL on all user tables` (add `suggest_cache` to both lists) | AC 5 |
| `server/migrator.db.test.ts › empty DB … all tables forced` (list) and new `› a later file that leaves suggest_cache unforced fails the guard and rolls back` | Runner guard |
| `server/ai/paidCall.test.ts › onCommitted runs once with the result after commit and before the 200` | Hook |
| `… › onCommitted is not called on a provider failure, on commit status expired / noop, or on a replay` | Only paid, committed results are cached |
| `… › onCommitted throwing: still 200, op committed, log { event: "suggest_cache_write_failed", id } with no result text` | Cache write never fails a committed call |
| `server/ai/suggestOutfits.test.ts › same-day cache › second identical request with a new Idempotency-Key is a hit: same body, 1 fetch, one reserve, balance 999, one spend reserve` | AC 1 |
| `… › a hit works with no shared key configured, with balance 0 and with the spend cap reached` (fill the cache with one instance, then flip `appKeys`, `credits.state.balance`, `spend.state.cap` on the same instance) | AC 1, "costs 0" |
| `… › a different day (now 16:59:59Z then 17:00:00Z, the UTC+7 midnight), occasion (none vs di_lam), weather flag, season, or wardrobe metadata (rename an item) is a miss and pays` | AC 1 per key part, UTC vs UTC+7 |
| `… › logging a wear (wear_count / last_worn change on the fake rows) between two requests is still a hit` | AC 2 |
| `… › shuffle (non-empty avoidIds) bypasses a cached row, pays 1 credit, and the next normal request returns the shuffle result` (second provider answer differs, e.g. `["i3","i4"]`) | AC 3 |
| `… › the first request with non-empty avoidIds also writes the row; a following normal request hits it` | AC 3 (replace = upsert) |
| `… › same key parts for user B are a miss` (headerAuth, B's fake rows identical to A's) | AC 5 at the route |
| `… › a cached body naming an id no longer in the loaded rows is treated as a miss` (seed the fake with a stale body) | Defensive hit check |
| `… › fewer than 2 candidates → [] with no cache get` | Free path unchanged |
| `… › client disconnect after dispatch: provider not aborted, op committed, cache row written; same-key retry → stored outfits, 1 fetch, balance 999` (fetch handler waits on a promise released after the client `AbortController.abort()`; assert `init.signal` is not aborted at release; poll until `credits.log` contains `commit`) | AC 4 |
| `… › cache write fails (fake failPut): 200, same-key retry served by the credit replay, 1 fetch; logs carry no reason text or key` | AC 4, R3 logs |
| `… › cache read fails (fake failGet): request falls through to the paid call and answers 200` | Cache never blocks a suggestion |
| Existing `shared key and credits` tests keep passing unchanged (each uses a fresh `start()`, so the cache starts empty) | Regression |

## Approach
1. **Migration** as above; add `suggest_cache` to `RLS_TABLES` in `server/migrator.js`.
2. **`server/ai/suggestCache.js`** (`// @ts-check`, header comment: what is hashed and what never is):
   - `export const SUGGEST_CACHE_VERSION = 1;` (in the fingerprint, so a prompt change can invalidate same-day rows).
   - `weatherBucket(season, { cold, hot, rain })` → `` `c${+cold}h${+hot}r${+rain}:${season}` ``.
   - `cacheOccasion(occasion)` → `occasion ?? "none"`.
   - `suggestFingerprint(rows)`: sort a copy by `id`; map each to `{ id, category, colors, seasons, material, name }`
     (fixed key order, raw DB values); `hashJson({ v: SUGGEST_CACHE_VERSION, items })` (import from `./paidCall.js`).
     Never reads `wear_count` / `last_worn`.
   - `isUsableCached(body, rows)`: plain object, `outfits` array, each outfit has an `itemIds` array whose ids are
     all in the `rows` id set.
   - `createSuggestCache(pool)` → `{ get(userId, key), put(userId, key, result) }` where
     `key = { day, fingerprint, occasion, weatherBucket }`.
     - `get`: `withUser(pool, userId, c => c.query("select result from suggest_cache where user_id = $1 and day = $2::date and fingerprint = $3 and occasion = $4 and weather_bucket = $5", …), { readOnly: true })`; returns `rows[0]?.result ?? null`.
     - `put`: one `withUser` transaction: `insert … values ($1..$6::jsonb) on conflict (user_id, day, fingerprint, occasion, weather_bucket) do update set result = excluded.result, created_at = now()`, then `delete from suggest_cache where user_id = $1 and day < $2::date - 1`.
     - All values as parameters; `user_id = $1` in every statement as well as RLS.
3. **`server/ai/paidCall.js`**: add `onCommitted?: (result: unknown) => Promise<void>` to the typedef. After line 171:
   `if (c.status === "committed" && s.onCommitted) { try { await s.onCommitted(out.result); } catch (err) { s.log({ event: "suggest_cache_write_failed", id: s.id, code: err?.code ?? null }); } }`
   (use a generic event name if preferred, e.g. `after_commit_failed`; fixed fields only). Then `done` / `sendJson` as now.
   The hook runs whether or not the client is still connected. tag-photo does not pass it, so it is unchanged.
4. **`server/ai/suggestOutfits.js`** (on top of F-707.2's version):
   - `const today = vnToday(now());` once, right after parse; use it in `buildSuggestPrompt` and the cache key
     (consult risk: the day is fixed at request start for both read and write).
   - After `rows.length < 2` (unchanged), build
     `const cacheKey = { day: today, fingerprint: suggestFingerprint(rows), occasion: cacheOccasion(occasion), weatherBucket: weatherBucket(season, weather) };`
     and `const shuffle = avoidIds.length > 0;`.
   - If `!shuffle && ai.suggestCache`: `get` inside its own `try/catch` (a read error logs `{ event: "suggest_cache_read_failed", id }` and falls through). On a usable hit: `done("ok")` with a `cache: "hit"` field (extend `done` to take an optional extra object), `sendJson(res, 200, cached)`, return. This sits **before** `ai.limiter.check` (line 68) and `runPaidCall`, so no limiter count, no key open, no reserve, no spend.
   - `runPaidCall({ …, onCommitted: ai.suggestCache ? (result) => ai.suggestCache.put(userId, cacheKey, result) : undefined })`.
   - `call`: drop `signal` (line 93/100) so a client disconnect after dispatch no longer aborts the provider call; the
     30 s timeout in `suggestWithGemini` (`gemini.js:187`) still bounds it, well under `RESERVATION_TTL_MS`
     (`paidCall.test.ts:118-121`). The pre-dispatch `res.destroyed` check in `runPaidCall` (lines 148-152) stays: if the
     client left before dispatch, nothing is sent and nothing is owed.
   - Header comment: add the cache and "shuffle = non-empty avoidIds". Logs stay fixed fields; never the result,
     names, reasons, fingerprint or key.
5. **Wiring**: `server/app.js` and the `AiContext` typedef in `server/ai/routes.js`.
6. **Fakes and tests** as listed; `fakeSuggestCache` stores a `structuredClone` of the result so tests cannot mutate it.
7. **Docs**: `db/migrations/README.md`, `docs/data-model.md`, `server/README.md`.
8. Run the checks, with the DB tests against the test Postgres.

Rules:
- R1: no client change; the route keeps using `withUser` through the store. No component change.
- R2: new migration file with RLS (ENABLE + FORCE + `owner_only`) in the same file; no applied migration edited.
  (CLAUDE.md still says `supabase/migrations/` and `src/types/database.ts`; the real path since D23 is
  `db/migrations/` and there is no generated types file for the Node API, so nothing to regenerate.) Applying it is Ming's step.
- R3: nothing secret added; the result (Vietnamese reasons, item ids) is never logged.
- R5: `wear_count` / `last_worn` are neither stored nor hashed; the cached body holds item ids and reasons only.
- R6: no UI copy. R7: only the listed files. R8: pure fingerprint / bucket / hit-check logic and the store have unit
  and DB tests. R4, R9: not affected.

## Specialist input used
`consult-database-optimizer.md`:
- Adopted: table shape, PK starting with `user_id`, `owner_only` policy identical to `credit_ledger.sql:92-96`,
  `RLS_TABLES` entry, `pg_policies` / catalog test updates (finding 6, 7).
- Adopted: lookup before `credits.reserve` and before the limiter (finding 2); write after `credits.commit` through an
  `onCommitted` hook, failure swallowed and logged (recommendation "Flow").
- Adopted: fingerprint = sorted loaded ids + sent metadata (category, colors, seasons, material, name), excluding
  `wear_count`, `last_worn`, `avoidIds`, hashed with `hashJson`; day from `vnToday`, computed once (finding 5, risk 1).
- Adopted: hit is stateless (open question 2); re-validate stored ids against loaded rows (risk 3); opportunistic
  per-user cleanup on write, no cron; not part of backup and restore (open question 5).
- Adopted: `weather_bucket` = three flags plus season (open question 3), because `season` is a client-sent prompt
  input (`outfitSuggest.js:148`) and is not derived from the date on the server.
- **Rejected:** explicit `shuffle: true` body flag (open question 1). Reason: today's bundle has no flag and sends
  `avoidIds` on "Đổi gợi ý" (`OutfitsModal.tsx:163-168`); with a flag-only rule that bundle's shuffle would return the
  cached set for 0 credits until F-707.4 ships, and a normal request carrying `avoidIds` would get a cached answer that
  ignored them. Non-empty `avoidIds` = shuffle needs no contract change and never serves a result that ignored an
  avoid list. See Assumptions.
- Added beyond the consult: finding 1 says the disconnect AC is "mostly met", but `suggestOutfits.js:93-100` passes
  the close-abort `signal` to the provider, so today a disconnect after dispatch aborts and refunds the call. This plan
  drops that signal for suggest only.
- Open question 4: answered by the code: F-706.4 is MERGED and `credits` is live in `paidCall.js`, so the ticket's
  technical note (line 44) is outdated; tests assert both "no provider call" and the fake credit balance / reserve log.

## Assumptions
- **Builds on F-707.2's plan** (`work/tickets/F-707.2/plan.md`, READY, batch 2026-12-01-1): parsed body with
  `occasion: id | null`, the hash shape above, the 20-candidate cap. This branch is rebased on F-707.2 once it is
  merged; if F-707.2's merged shape differs, adjust only the destructuring and `cacheOccasion`.
- **Shuffle = non-empty `avoidIds`** (see Specialist input). Side effect with today's bundle: after one shuffle the
  modal keeps `aiAvoid` and its automatic weather-change calls carry it, so those calls bypass the cache and pay, which
  is today's behaviour (no regression). F-707.4 removes the automatic calls and sends `avoidIds` only from
  "Đổi gợi ý". If Ming prefers an explicit `shuffle: true` flag, it is an optional key in `parseSuggestBody` plus
  `const shuffle = parsed.value.shuffle === true || avoidIds.length > 0`; Ming sees this at the plan gate.
- **Not aborting on disconnect** keeps the user's suggest slot (`suggestSlots`, 1 per user) held until the provider
  answers (at most 30 s, usually a few seconds). A request sent in that window gets the existing
  `503 ai_busy` + `Retry-After: 5` at no cost; once the first call commits, the same request is a cache hit. tag-photo
  keeps its abort (out of scope; its AC differs).
- Only results whose commit returned `committed` are cached; a call whose reservation expired (`credit_commit_expired`)
  answers but is not cached, so a free answer is never replayed for free all day.
- Concurrent identical requests with different keys can both miss and both pay; the per-user slot makes this rare
  (consult risk 2). The client retry with a **new** key after a disconnect (`aiOutfits.ts:51` makes a new key per call)
  is served by the cache for non-shuffle requests.
- A hit skips the limiter, the shared-key check and the spend cap on purpose: it costs nothing.
- No FK from `suggest_cache` to `items`: deleting or archiving an item changes the loaded set and so the fingerprint.
  A backup restore that replaces items also changes the fingerprint, so no stale row is read.
- Rows of users who stop using the feature stay until their next write (tiny volume); no global sweep.
- Migration timestamp `20261201120000`: if another batch ticket lands a migration with a later timestamp first, keep
  ours later than every applied file (rename before merge if needed; forward-only rule).
- Hotspots:
  - `server/ai/suggestOutfits.js` and `server/ai/suggestOutfits.test.ts`: F-707.2 (PLANNING, same batch) edits both;
    rebase after it merges.
  - `server/README.md`: F-707.2 (line 162) and F-706.9 (PLANNING, credits route) also edit it.
  - `server/app.js`, `server/ai/routes.js`: F-706.9 (PLANNING) adds a credits route and probably touches the wiring.
  - `server/rls.db.test.ts:201-237` (ticket technical note): no other open ticket in the batch is known to edit it,
    but F-706.x tickets have before; expect a trivial rebase.

## Blocking questions
None. Decision points Ming sees at the plan-approval gate (defaults are what this plan does):
1. Shuffle signal: non-empty `avoidIds` (default) vs an explicit `shuffle: true` flag.
2. Suggest calls are no longer aborted on client disconnect (required by AC 4); the slot stays held up to 30 s.

## Split proposal
None. Estimate about 450 changed lines: about 160 of code and SQL, about 290 of tests. All parts depend on each
other (table, store, hook, route) and fit one implement/review cycle. If the implementer finds it larger, the fallback
slice is: migration + store + RLS/schema/migrator tests first (F-707.3a), route wiring + route tests second.
