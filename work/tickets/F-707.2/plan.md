Status: READY

# Plan — F-707.2: Suggest route accepts the occasion and enforces 20 candidates

## Scope summary
`docs/feature-list.md` E7, F-707 (lines 320-333):
- Line 322: "**F-707.2 Server contract:** the suggest route accepts the occasion and enforces the new candidate cap."
- AC used here (lines 326-328):
  - "Occasion is validated against the enum; free text is rejected with 400."
  - "At most 20 candidates reach the provider, enforced on the server (target about 15 to 20, down from 40)."
  - "The suggestion request contains no image data (test on the outgoing provider payload)."
- The cache AC (lines 329-333) belong to F-707.3 / F-707.4 and are out of scope.

OQ-7 (feature-list line 382), answered by Ming 2026-11-22: "the proposed list, mapped from category and tags"
("Đi làm", "Đi chơi", "Hẹn hò", "Dự tiệc", "Du lịch"). F-707.1 (MERGED) put the enum in
`src/constants/occasions.ts:2` as ids `["di_lam", "di_choi", "hen_ho", "du_tiec", "du_lich"]`.

Ticket scope: "`parseSuggestBody` accepts `occasion` from the enum (optional at first, so old bundles keep
working). Server cap: at most 20 candidate ids. Occasion added to the text prompt; no image data in the suggestion
request." Ticket AC 4: "A request without `occasion` from an older bundle is still accepted."
Advice (not a decision), `docs/ai-stylist-notes.md:76`: "Make `occasion` optional at first: `parseSuggestBody`
requires exact keys (`server/ai/outfitSuggest.js:63-72`), so a required field returns 400 to open old bundles."

D53 (prices) is unchanged: a suggestion still costs 1 credit, and `KIND_CEILINGS` is not touched.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Occasion is checked against the enum; free text gets 400 | Unit `server/ai/outfitSuggest.test.ts › parseSuggestBody › accepts each of the five occasion ids` and `› rejects occasion that is not an enum id` (labels "Đi làm", "di_lam " with a trailing space, "DI_LAM", "work", "", null, 5, [], {}). Route `server/ai/suggestOutfits.test.ts › request guards › free-text or non-enum occasion -> 400 bad_request, no query, no fetch, no reserve` |
| 2 | At most 20 candidates reach the provider, enforced on the server | Unit `parseSuggestBody › accepts 20 candidate ids, rejects 21` and `SUGGEST_LIMITS.candidates is 20 and equals AI_CANDIDATE_CAP`. Route `candidates › 21 candidate ids -> 400 before any DB query or reserve; 20 -> 200 with aliases i1..i20 in the prompt and no i21` |
| 3 | The suggestion request has no image data (tested on the outgoing provider payload) | Route `shared key and credits › outgoing provider payload is text only: every part has only a text key, no inline_data / file_data / base64 JPEG` (parses `state.fetches[0].init.body` as JSON) |
| 4 | A request without `occasion` (older bundle) is still accepted | Unit `parseSuggestBody › without occasion: ok with occasion null` (the existing accept test now expects `occasion: null`). Route: the existing `BODY` (no occasion) tests still pass, plus `buildSuggestPrompt › without occasion the prompt is byte-for-byte the same as before` |
| 5 | All checks pass | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` all green, recorded in impl-log |

## Ming verification after merge
None. The route has no UI change, and the client does not send `occasion` until F-707.4.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `server/ai/outfitSuggest.js` | `SUGGEST_LIMITS.candidates` 40 → 20 (line 9). New exports `SUGGEST_OCCASIONS` (copy of the five ids) and `OCCASION_PROMPT` (id → short English hint for the model). `parseSuggestBody` (lines 52-92): `occasion` becomes an optional key, checked against the enum, and the parsed value gets `occasion: string \| null`. `buildSuggestPrompt` (lines 121-162): takes `occasion` in ctx and adds one line only when it is set | AC 1, 2, 4; prompt scope | Yes (`server/**`) |
| `server/ai/suggestOutfits.js` | Pass `occasion` from the parsed body into `buildSuggestPrompt` (lines 61, 69-74). Idempotency hash (line 90) includes `occasion` only when it is set. Header comment (lines 2-6): note "max 20 candidates, optional occasion" | AC 1, 2 at the route; replay safety | Yes |
| `server/ai/outfitSuggest.test.ts` | Update the accept test (line 28: add `occasion: null`). Change `many(41)` to `many(21)` for candidateIds (line 46). Add the occasion and cap cases and the prompt tests listed below | AC 1, 2, 4 | Yes |
| `server/ai/suggestOutfits.test.ts` | Route tests: occasion accepted and in the prompt, free text 400, cap 21/20, text-only payload, replay with a different occasion → 400 | AC 1-4 | Yes |
| `server/ai/parity.test.ts` | One assertion: `SUGGEST_OCCASIONS` equals `OCCASION_IDS` from `src/constants/occasions.ts`, and `SUGGEST_LIMITS.candidates` equals `AI_CANDIDATE_CAP` from `src/features/outfits/suggest.ts` | Server copy must not drift from the client enum or cap (existing mirror pattern, `server/README.md:164`) | Yes |
| `server/README.md` | Line 162: "1 to 40 item ids" → "1 to 20 item ids". Add `occasion?` (one of the five ids; anything else is 400) to the body, and say the occasion is sent as one prompt line | Docs match the contract | Yes |

No other files. `server/ai/spendPrices.test.ts:116-141` keeps its 40-candidate worst case. It is now stricter than
needed and still valid, because the occasion line adds far fewer bytes than the 20 dropped candidates.

## Data model / migration
None.

## API contract
| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| POST | `/api/ai/suggest-outfits` | JSON, at most 8 KB, header `Idempotency-Key`. Exactly these keys: `candidateIds` (1..**20** uuids, required), `season` (in `SEASONS`, required), `weather` `{cold, hot, rain}` booleans (required), `avoidIds` (0..40 uuids, optional, unchanged), **`occasion` (optional; when present a string exactly equal to one of `di_lam`, `di_choi`, `hen_ho`, `du_tiec`, `du_lich`)**. Any other key → 400 | Unchanged: `200 { outfits: [{ itemIds, reason }] }` | `400 bad_request` for: 21+ candidate ids; `occasion` that is not one of the five ids (labels such as "Đi làm", other case, spaces, `null`, non-string). All other codes unchanged (402, 409, 413, 415, 429, 503, 5xx) | Signed-in user, unchanged |

Contract notes for later tickets:
- **Missing `occasion` means "no occasion".** The prompt is then byte-for-byte the same as today. `null` is not
  accepted: a client with no occasion leaves the key out (same pattern as `avoidIds` in `src/data/aiOutfits.ts:67`).
- **Parsed value** (F-707.3 builds its cache key from this):
  `parseSuggestBody(...).value = { candidateIds: string[] (lowercased, deduped, ≤20), season, weather: {cold, hot, rain}, avoidIds: string[], occasion: "di_lam" | "di_choi" | "hen_ho" | "du_tiec" | "du_lich" | null }`.
- **Idempotency hash** = `hashJson({ candidateIds, season, weather, avoidIds, ...(occasion ? { occasion } : {}) })`.
  The same key with a different occasion is "other body" → 400 (the existing `paidCall` behaviour). Without an
  occasion the hash stays what it is today.
- **Client side:** `src/data/aiOutfits.ts` (`AiSuggestInput`) does not send `occasion` yet. F-707.4 adds
  `occasion?: OccasionId` there and leaves the key out when nothing is picked.
- The 400 for 21+ candidates happens before the DB query, the rate limiter, the reserve or a key open, so it
  costs no quota and no credit.

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `server/ai/outfitSuggest.test.ts › parseSuggestBody › without occasion: ok with occasion null` (edit the existing accept test, lines 23-33) | AC 4 |
| `… › parseSuggestBody › accepts each of the five occasion ids, with and without avoidIds` | AC 1, key-set logic |
| `… › parseSuggestBody › rejects occasion that is not an enum id` (`"Đi làm"`, `"Đi chơi"`, NFD `"Đi làm"`, `"di_lam "`, `"DI_LAM"`, `"work"`, `""`, `null`, `5`, `[]`, `{}`, `"toString"`, `"__proto__"`) | AC 1, free text, diacritics, prototype keys |
| `… › parseSuggestBody › accepts 20 candidate ids, rejects 21` (change `many(41)` to `many(21)` in the reject list; add a 20 accept) | AC 2 |
| `… › parseSuggestBody › 21 ids that dedupe to 20 are still rejected` (the length check comes before dedupe, as today) | AC 2 edge case, keeps current semantics |
| `… › parseSuggestBody › an unknown key next to occasion is still rejected` (`{...body(), occasion: "di_lam", extra: 1}`) | Exact key set |
| `… › buildSuggestPrompt › without occasion the prompt is byte-for-byte the same as before` (compare against a literal snapshot of today's line 148 header, or check that no "Occasion" line appears and the lines are unchanged) | AC 4 |
| `… › buildSuggestPrompt › with an occasion adds one line naming it, before the Rules` (for every id in `SUGGEST_OCCASIONS`, the prompt contains `OCCASION_PROMPT[id]` and the id) | Prompt scope |
| `… › SUGGEST_OCCASIONS / OCCASION_PROMPT have exactly the five ids` | Enum shape |
| `server/ai/parity.test.ts › server vocabulary equals src/data/mappers.ts` (add the occasion and cap asserts, or a new `it("occasion enum and candidate cap equal the client")`) | Drift guard |
| `server/ai/suggestOutfits.test.ts › shared key and credits › outgoing provider payload is text only` (parse the body: `contents[*].parts[*]` each has exactly the key `text`; the body has no `inline_data`, `inlineData`, `file_data`, `fileData`, `image/`, and no `/9j/` JPEG base64 prefix). Run it once without and once with `occasion` | AC 3 |
| `… › shared key and credits › occasion is accepted, appears in the sent prompt, and costs 1 credit` | AC 1, D53 unchanged |
| `… › shared key and credits › replay same key with a different occasion -> 400; same occasion -> stored result, one call` | Hash includes occasion |
| `… › request guards › free-text or non-enum occasion -> 400 bad_request, no query, no fetch, no reserve` (add rows to the cases table at lines 444-451: `occasion: "Đi làm"`, `occasion: null`, `occasion: "party"`) | AC 1 at the route, no quota used |
| `… › candidates › 21 candidate ids -> 400 before any DB query or reserve; 20 -> 200 with aliases i1..i20 and no i21` (wardrobe of 20 rows: 10 tops, 10 bottoms) | AC 2 at the route |

## Approach
1. `server/ai/outfitSuggest.js`:
   - Set `SUGGEST_LIMITS.candidates: 20`.
   - Add `export const SUGGEST_OCCASIONS = ["di_lam", "di_choi", "hen_ho", "du_tiec", "du_lich"];` with a comment
     that it is a server copy of `src/constants/occasions.ts` checked by `parity.test.ts`, the same way
     `server/validate.js` mirrors the mappers.
   - Add `export const OCCASION_PROMPT = { di_lam: "work / office", di_choi: "casual outing", hen_ho: "date", du_tiec: "party", du_lich: "travel" };`
     These are fixed English hints for the model. No user text goes into the prompt, so this adds no injection surface.
   - `parseSuggestBody`: replace the two-branch exact-key check with one check. Required keys are
     `candidateIds`, `season`, `weather`. Optional keys are `avoidIds` and `occasion`. Any other key → bad.
     Use `Object.hasOwn` and do not accept prototype keys. If `occasion` is present it must satisfy
     `typeof o.occasion === "string" && SUGGEST_OCCASIONS.includes(o.occasion)`, with no trim and no case folding.
     Return `occasion: o.occasion ?? null`, set only after the check passes. Update the JSDoc return type.
   - `buildSuggestPrompt`: the ctx gets `occasion?: string | null`. When it is set, add one line after the
     `Today:` line, for example
     `` `Occasion: ${OCCASION_PROMPT[occasion]} (${occasion}). Prefer items that suit it.\n` ``.
     When it is null or missing, emit nothing, so the old prompt stays unchanged.
2. `server/ai/suggestOutfits.js`: destructure `occasion` (line 61), pass it to `buildSuggestPrompt` (lines 69-74),
   and use `hashJson({ candidateIds, season, weather, avoidIds, ...(occasion ? { occasion } : {}) })` at line 90.
   Do not change the order of the guards.
3. Tests as listed. The route harness already records `state.fetches` (lines 106-109), so the payload test parses
   `JSON.parse(String(s.state.fetches[0].init.body))`.
4. `parity.test.ts`: import `OCCASION_IDS` from `../../src/constants/occasions.ts` and `AI_CANDIDATE_CAP` from
   `../../src/features/outfits/suggest.ts`, and import `SUGGEST_OCCASIONS` and `SUGGEST_LIMITS` from
   `./outfitSuggest.js`. If importing `suggest.ts` pulls in too much for the node environment, assert
   `SUGGEST_LIMITS.candidates === 20` in `outfitSuggest.test.ts` instead and record the reason in impl-log.
5. Update `server/README.md` line 162.
6. Run the checks.

Rules:
- R1: no client change.
- R3: nothing secret is added. Logs stay `{id, code, ms}`, and the occasion is not logged; it is not personal, but
  keep the fixed fields.
- R6: the Vietnamese labels stay in `src/constants/occasions.ts`. The server uses only ids and English model hints.
- R7: only the files listed above.
- R8: new parse and prompt logic has unit tests.
- R2, R4, R5, R9: not affected (no schema, photo or UI change).

## Specialist input used
None (no consult). `docs/ai-stylist-notes.md:76` (optional occasion) is adopted, as the ticket directs.

## Assumptions
- **21 to 40 candidate ids get 400, not a silent cut to 20.** This matches the ticket goal ("refuse more than 20
  candidates") and the current behaviour at 41. Since F-707.1 (merged 2026-12-01) the current client sends at most
  `AI_CANDIDATE_CAP = 20` (`src/features/outfits/suggest.ts:223`). Only a tab opened before F-707.1 that has more
  than 20 eligible items would get a 400 and the usual AI error with retry. It is charged no credit, and a reload
  fixes it. If Ming prefers a silent cut to the first 20 for old bundles, it is a one-line change in
  `parseSuggestBody` (slice before the uuid check) plus the test update. Ming sees this at the plan-approval gate.
- `null` for `occasion` is rejected, not treated as missing. This keeps one way to say "no occasion".
- `avoidIds` keeps its limit of 40 (out of scope). Avoid ids never reach the provider except as `avoid: true` flags
  on sent candidates.
- `KIND_CEILINGS` and the suggest price (D53) stay the same. Lowering the input ceiling for 20 candidates is a
  possible follow-up, not part of this ticket.
- Hotspots:
  - `server/ai/suggestOutfits.js` was also changed by F-706.4, which is now MERGED, so there is no conflict.
  - F-707.3 (PLANNING, same batch) will edit `server/ai/suggestOutfits.js` and probably its test file to add the
    cache lookup. It must rebase on this ticket and use `parsed.value.occasion` and the hash above.
  - F-706.9 (PLANNING) adds a credits route. It may touch `server/README.md`, so expect a trivial rebase there.
  - F-707.4 will edit `src/data/aiOutfits.ts`, which this ticket does not touch.

## Blocking questions
None.

## Split proposal
None. About 150 to 200 changed lines, most of them tests.
