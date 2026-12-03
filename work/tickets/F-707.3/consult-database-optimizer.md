# Consult — database-optimizer (F-707.3)

**Findings**
1. Idempotent replay already exists. `credit_ops` stores `request_hash` and `result` (db/migrations/20261124120000_credit_ops_replay.sql:17-19). `runPaidCall` commits the result before sending (server/ai/paidCall.js:168-174) and replays a committed op as a 200 with `op.result` (paidCall.js:102-116). The AC "disconnect after dispatch, retry with same key gets it" is therefore mostly met for the credit path. F-707.3 needs a test, not a new mechanism. The one gap is that the replay branch returns a 400 if the request hash differs (paidCall.js:113). Any new fields (occasion) must go into the hash, or the cache and replay can disagree.
2. Today there is no cache. `handleSuggestOutfits` goes straight from candidate load (suggestOutfits.js:62) to the limiter (:68) and then `runPaidCall` (:76). The order inside `runPaidCall` is: app key, credit reserve (replay answered here), spend reserve (the cap), input, provider call, settle, commit. A cache hit has to sit before `credits.reserve` (paidCall.js:98), or it will reserve a credit and then refund it.
3. The request hash is `hashJson({candidateIds, season, weather, avoidIds})` (suggestOutfits.js:90). It has no occasion yet (F-707.2 adds it). It uses the client-sent ids and order, not a canonical form.
4. A conflict with the AC "fingerprint excludes wear logs". The prompt sends `wearCount` and `daysSinceWorn` per item (outfitSuggest.js:139-140) and asks the model to prefer unworn items (:154). If the fingerprint ignores wear, a cached answer can be stale on wear, which is the intended trade-off. But `daysSince(last_worn, today)` also changes by day, which is covered by the day key. Say plainly in the plan that wear data only influences a fresh call.
5. The day: `vnToday(now())` in server/validate.js:63 already gives the UTC+7 date, and `now` is injected in ctx (suggestOutfits.js:28), so the key is testable with a fake clock.
6. RLS convention (db/migrations/README.md:19-28): a new user table gets `enable` + `force row level security` and an `owner_only` policy in the same migration. Pattern: credit_ledger.sql:92-96, `using/with check (user_id = (select app_user_id()))`. A catalog test enforces this. The migrator checks that every TuDo table is forced (server/migrator.js:131-148). A new table must be added to that list if it is hard-coded there (check the list near :141). Migrations run in one transaction with no `grant`, `create index concurrently` or `begin/commit`, and are forward-only (README:5-8).
7. Test hotspot: server/rls.db.test.ts:201-237 (view test, then the credit-ledger block). `CREDIT_USER_TABLES` is the model for a new table list. The `pg_policies` test at :296 asserts an exact policy set, so it must be updated for the new table.

**Recommendations**
- Table `suggest_cache` (new migration, e.g. 20261125xxxxxx_suggest_cache.sql, expand-only, with a manual-rollback comment as in the replay migration):
  - `user_id uuid not null`
  - `day date not null` (UTC+7, from `vnToday`)
  - `fingerprint text not null check (~ '^[0-9a-f]{64}$')`
  - `occasion text not null`
  - `weather_bucket text not null` (derive from cold/hot/rain plus season, e.g. `c0h1r0:summer`)
  - `result jsonb not null`
  - `created_at timestamptz not null default now()`
  - `primary key (user_id, day, fingerprint, occasion, weather_bucket)`
  - Shuffle replaces via `insert ... on conflict (pk) do update set result, created_at`.
  - Put `user_id` first in the key so the PK index serves per-user lookups and cleanup. No extra index is needed except `(day)` for the sweep.
  - Enable and force RLS with an `owner_only` policy, identical to credit_ledger.sql:92-96. No FK to `items`, so it needs no ownership composite FK, but the `user_id` check in the policy is required.
- Fingerprint: sha256 over the sorted, de-duplicated candidate ids after `loadSuggestCandidates` (so only own, active, outfit-category rows count). Add per item the prompt metadata that is sent (category, colors, seasons, material, name). Exclude `wear_count`, `last_worn` and `avoidIds`. Hash with the existing `hashJson` (paidCall.js:18), fixed key order. Season is already in `weather_bucket`.
- `avoidIds` (the "Đổi gợi ý" shuffle input): use shuffle as an explicit `shuffle: true` body flag (needs the F-707.2 contract to allow it, optional key like `occasion`) rather than inferring it from avoidIds. A request with `shuffle` skips the lookup, takes a paid call and upserts. Without the flag, a normal call with avoidIds would hit the cache and ignore avoid. Decide this in the plan.
- Flow: parse, load candidates, `<2` returns `[]` (unchanged), key lookup under `withUser` (RLS). On a hit, answer 200 without the limiter, reserve, spend or provider call. On a miss or shuffle, call `runPaidCall` as now. Write the cache row inside the commit path, after `credits.commit` succeeds (paidCall.js:170), through an optional `onCommitted(result)` hook, before `sendJson`. That satisfies "stored even if the client left". Make it a single short statement and swallow or log a failure, so a cache write never fails a committed call.
- Hit must still require a valid `Idempotency-Key` only if the plan wants uniform 400s. Otherwise, parse the key first as now (suggestOutfits.js:48), since the header is required anyway. A hit does not touch `credit_ops`, so a retry of a hit key is also a hit and costs 0. Keep that explicit.
- TTL and cleanup: the day in the key gives logical expiry, so a stale row is never read. Physical cleanup: delete rows `where day < vnToday - 1` opportunistically on write (`delete ... where user_id = $1 and day < $2`, bounded by the PK prefix), or in the existing maintenance path used by the credit admin (`tudo.maintenance`). Do not add a cron. At most about 6 rows per user per day, so the volume is small.
- Do not store the cache inside `credit_ops`. It is per-attempt, per op key, and has a different key.
- Tests (README / R8): hit and miss per key part (day via fake `now`, occasion, weather bucket, fingerprint), wear log leaves the fingerprint unchanged, shuffle replaces and the next normal request hits the new row, disconnect then retry with the same key returns the stored result, cross-user isolation under `withUser`, `pg_policies` and force catalog updates, route test showing that a hit makes zero fetch calls and zero `credit_ops` rows.

**Risks**
- Day boundary: a request that starts before 00:00 UTC+7 and commits after writes under the day computed at start. Compute the day once, at request start, and use it for both the read and the write.
- Concurrent identical requests with different idempotency keys both miss and both pay. Acceptable (the slot limiter `suggestSlots` already serializes per user, suggestOutfits.js:45), but state it.
- Cached ids may refer to items archived or deleted after caching. The fingerprint changes when the active set changes, so this only matters for non-fingerprint edits. Alternatively re-validate the stored ids against the loaded `rows` on a hit and treat a mismatch as a miss.
- Privacy: `result` holds Vietnamese reasons and item ids, so it has to stay out of logs (the route logs fixed fields only, suggestOutfits.js:1-6).
- Sequencing: F-707.3 depends on F-707.2, which changes `parseSuggestBody` and the same file (suggestOutfits.js is also a hotspot for F-706.4). Plan against F-707.2's merged shape. The `hashJson` input there must be settled first.
- High tier: the plan gate applies (migrations and `server/**`).

**Open questions**
1. Shuffle signal: explicit `shuffle` flag (extra contract key) or "avoidIds non-empty means shuffle"? Recommend the flag.
2. Should a hit with a new idempotency key leave any record, or be fully stateless? Recommend stateless.
3. `weather_bucket` granularity: the three booleans plus season, or only the booleans (the season is already implied by the date)?
4. Before F-706.4 cutover (OQ-16, D52), is "0 credits" verified only as "no provider call"? The ticket says yes, but `credits` already exists in `paidCall.js`, so the credit ledger path is live. Confirm the ticket note at F-707.3.md:44 is outdated.
5. Are cache rows excluded from backup and restore, like the credit tables (README:27)? Recommend yes.
