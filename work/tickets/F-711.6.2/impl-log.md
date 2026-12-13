## Attempt 1 — 2026-12-13

### Files touched
| File | Required because |
|---|---|
| src/constants/characters.ts (new) | A5, R6: labels and id guard |
| src/constants/characters.test.ts (new) | AC 4, A22: labels, guard, parity with server ids (text read) |
| src/features/outfits/tryOnPrefs.ts (new) | A1, A5: character choice and versioned notice flag |
| src/features/outfits/tryOnPrefs.test.ts (new) | AC 4 |
| src/features/outfits/renderOpKeys.ts (new) | A7, AC 3: fingerprint, key store, outcome classifier |
| src/features/outfits/renderOpKeys.test.ts (new) | AC 3 |
| src/features/outfits/tryOn.ts (new) | AC 1, AC 2, A12, A13: availability and reducer |
| src/features/outfits/tryOn.test.ts (new) | AC 1, AC 2 |

### Tests added / changed
- characters.test.ts: ids/labels, guard + characterLabel, server id parity.
- tryOnPrefs.test.ts: character default/unknown/save/load, offeredCharacters, pickCharacter, notice flag (exact "1", key, old key), blocked storage.
- renderOpKeys.test.ts: fingerprint (hex, order, differences, WebCrypto default works in jsdom, no injected digest needed in prod path), keyFor/settle, reload persistence, TTL edges, future-dated, cap 10, stored shape, corrupt data, blocked storage, renderOutcome unknown/definitive tables.
- tryOn.test.ts: availability (all kinds, cost-0 first, text gates ignored, redraw), reducer (lookup, paid taps, notice, redraw, results, stale seq, retry, "only taps reach generating" table).

### Checks (actual output summary)
- typecheck: pass (tsc --noEmit && tsc -p tsconfig.server.json, no errors)
- format:check: pass ("All matched files use the correct format")
- test: with TEST_DATABASE_URL on throwaway PG16 cluster f71162 (port 55449, scram-sha-256 for TCP), OPENAI_API_KEY unset, no skipped tests reported.
  - Run 1: 1 failed | 202 passed files, 1 failed | 2938 passed tests. The failure is the known flaky `server/ai/renderRoute.db.test.ts` "replay of a refunded key" (got 503 ai_busy instead of 502 provider_unavailable).
  - Run 2 (re-run once): 203 passed (203 files), 2939 passed (2939 tests).
- build: pass (vite built in 441ms)
- Cluster f71162 stopped and dropped (`pg_lsclusters` shows only the stock main cluster, down).

### Out-of-plan files
None. `server/**` and `vitest.config.ts` untouched. No new non-test file contains `/ai/render`, `/renders/`, `api/ai/render`, `images/edits` or `fetch(`; `aiRender.boundary.test.ts` passes.

### Follow-ups (noticed, not done)
- A24: add the new modules to `vitest.config.ts` coverage thresholds.
- The `done` state does not carry a `lookup` field (plan listed it); renderId, stale, notShown and cached cover what slice 3 needs. All states carry `seq` (idle too) so it stays monotonic across CLOSE/OPEN. `needs_notice`, `generating` and `failed(render)` also carry `back` and `previous` so DECLINE_NOTICE, the redraw's old picture and failure recovery need no extra data.

### Scope self-check
- Could the diff be smaller? No; pure modules plus their tests only.
- Diff size: +~1410 lines across 8 new files (about 480 production, rest tests), -0.
