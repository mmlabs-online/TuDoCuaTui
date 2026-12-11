Status: READY

# Plan — F-706.11: Remove leftover BYOK code from tests and shared validation

Gate: `plan-approval` (touches `server/ai/*.test.ts`, High path `server/**`; run.md step 2). Pure removal, no behaviour change.

## Scope summary
From ticket.md `## Scope`:
- "Drop the fake `getSecret` stubs in `server/ai/tagPhoto.test.ts` and `server/ai/suggestOutfits.test.ts`."
- "Drop `apiKey` from `parseRequest` in `src/shared/ai/validate.ts` (only used by `server/ai/parity.test.ts`) and its test cases."
- "Drop the unused body argument of `createHttpAiSettings`' internal `call` (`src/data/aiSettings.ts`)."
Out of scope: "Dropping columns or the `DELETE /api/ai-settings/key` route (F-706.10). Any behaviour change." Feature list: E7 → F-706 (legacy BYOK retired, D52).

Verified in the code (the ticket's wording is slightly off, see Assumptions):
- `getSecret` stubs: `server/ai/tagPhoto.test.ts:78-88` (state counter and store stub, test at `:181-185`), `server/ai/suggestOutfits.test.ts:93-107` (state counter and stub; assertions at `:227`, `:432`, `:538`).
- `parseRequest` apiKey: `src/shared/ai/validate.ts:30` (type), `:50` (allowed keys), `:52`, `:54`. Tests: `src/shared/ai/validate.test.ts:59` and `:81`. `server/ai/validate.js:2` says the server copy has no `parseRequest`, and `server/ai/parity.test.ts` does not call it (it only compares `MAX_BODY_BYTES`, `validateApiKeyFormat`, `isAllowedProvider`, `isAllowedModel`).
- `call(method, path, body?)` in `src/data/aiSettings.ts:31-65`: both callers (`:74`, `:75`) pass no body; `body` is only used at `:38` and `:40`.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | No test store defines `getSecret`; `rg -n 'getSecret' server src` returns nothing | `rg -n 'getSecret' server src`. The only allowed hits are the regex guard in `server/ai/cutover.test.ts:30,32` (see Assumptions); `pnpm test` green for `tagPhoto.test.ts`, `suggestOutfits.test.ts`, `cutover.test.ts` |
| 2 | `parseRequest` no longer accepts `apiKey`; other fields unchanged; parity green | `src/shared/ai/validate.test.ts` › parseRequest cases (save with `apiKey` now `ok: false`; others unchanged); `server/ai/parity.test.ts` green |
| 3 | `createHttpAiSettings` has no unused parameter; client tests green | Read `src/data/aiSettings.ts`; `src/data/aiSettings.test.ts` green (exact name per `Glob`) |
| 4 | All checks pass | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` |

## Ming verification after merge
None.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/tagPhoto.test.ts` | Remove `getSecret` from `state` (`:78`) and the stub (`:79-84`, keep `get()`); delete test "BYOK row present…" (`:181-185`) | Scope bullet 1 | Yes (`server/**`) |
| `server/ai/suggestOutfits.test.ts` | Remove `getSecret` from `state` (`:94`) and the stub (`:98-103`, keep `get()`); delete the `expect(s.state.getSecret).toBe(0)` lines at `:227`, `:432`, `:538`; delete a test only if it exists solely for that assertion | Scope bullet 1 | Yes |
| `src/shared/ai/validate.ts` | `AiRequest` save variant loses `apiKey?`; `onlyKeys` list `["action","provider","model"]`; drop `:52` and `:54`, build request directly | Scope bullet 2 | No |
| `src/shared/ai/validate.test.ts` | Update `:59` (save with `apiKey` now rejected) and `:81`; keep other cases | Scope bullet 2 | No |
| `src/data/aiSettings.ts` | `call(method, path)` without `body`; drop the conditional Content-Type and body `JSON.stringify` (`:38`, `:40`); `body: undefined` stays unnecessary so remove the key | Scope bullet 3 | No |

`server/ai/parity.test.ts` needs no change (no `parseRequest` use); touch it only if typecheck shows otherwise.

## Data model / migration
None.

## API contract
None. (No endpoint change; the client never sent a body.)

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `src/shared/ai/validate.test.ts` › parseRequest: save with `apiKey` (any type) -> `{ ok: false, code: "bad_request" }` | `apiKey` is now an unknown field and rejected like `user_id` |
| `src/shared/ai/validate.test.ts` › parseRequest: save `{provider, model}` -> ok with exactly those fields | Other fields unchanged |
| Existing `src/data/aiSettings` client tests | `get` sends GET without Content-Type or body; `deleteKey` sends DELETE; error mapping unchanged |
| Existing `server/ai/parity.test.ts` | Server and shared validators still agree |

No new pure logic is added; this is deletion plus tightening.

## Approach
1. `src/shared/ai/validate.ts`: remove `apiKey` from type, allowed keys and parsing; update its tests (rejection case replaces the acceptance case at `:59`).
2. `src/data/aiSettings.ts`: remove the `body` parameter and its two uses.
3. Server tests: remove the stubs, counters and assertions; delete the "BYOK row present" test in `tagPhoto.test.ts`, since without the stub it asserts nothing. `cutover.test.ts` already guards that no non-test file mentions `getSecret`.
4. Run `rg -n 'getSecret' server src` and all four checks.
Rules: R1 and R6 untouched; R7 means nothing else changes. Leave `server/ai/routes.test.ts` and `adminRoutes.test.ts` `apiKey` usages alone: they test that PUT rejects `apiKey` and that the admin key route accepts it (live behaviour).

## Specialist input used
None (fast lane: XS, no consult).

## Assumptions
- Ticket says `apiKey` in `parseRequest` is "only used by `server/ai/parity.test.ts`". It is not: parity does not call `parseRequest`; the only users are `src/shared/ai/validate.test.ts` cases. The plan follows the code. `parseRequest` itself has no production caller; removing the function is a larger change and is not in scope.
- The criterion "`rg -n 'getSecret' server src` returns nothing" conflicts with `server/ai/cutover.test.ts:30,32`, a guard that no non-test source mentions `getSecret`. Default: keep that guard (it protects the retirement) and treat those two lines as the one allowed hit. Otherwise the implementer would have to weaken the guard.
- Hotspots with T-033 (plan-approval, same batch; its plan could not be read here, only its ticket.md): T-033 lists `server/ai/catalog.js`, `gemini.js`, `appKeys.js`, `spendPrices.js` and the parity-tested `src/shared/ai/catalog.ts`, and its tests will edit model ids and request-body assertions. Likely overlap with this ticket: `server/ai/tagPhoto.test.ts` (e.g. `:176` `gemini-2.5-flash`), `server/ai/suggestOutfits.test.ts`, and possibly `server/ai/parity.test.ts`. My edits are in different hunks (store stub near `:78-88`, `:93-107`; the BYOK test at `:181-185`), so expect only a trivial rebase. Whichever merges second rebases. No overlap on `src/shared/ai/validate.ts`, `validate.test.ts` or `src/data/aiSettings.ts` is known.
- Diff is well under 100 lines; the risk-tier script will likely still rate High because of `server/**`, hence the plan-approval gate.

## Blocking questions
None. (Defaults above, if Ming disagrees: keep the cutover guard; delete the "BYOK row present" test.)

## Split proposal
None.
