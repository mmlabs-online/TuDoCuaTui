Status: READY

# Plan — F-706.7: User credit UI and retire the BYOK form

> **Re-plan, 2026-12-07.** Ming answered "mặc định cả" on 2026-11-24, so all 7 questions in the earlier plan take
> their defaults. F-706.4 (cutover, codes) and F-706.9 (`GET /api/ai/credits`) are now MERGED. This plan was checked
> against `main`:
> - `server/ai/creditsRoute.js:27-35` serves the agreed contract, with one difference: `provider` can be `null`.
> - `src/shared/ai/errors.ts:31-33` has `ai_cap_reached` 503, `credits_exhausted` 402 and `welcome_pending` 402.
> - `src/data/photoImport.ts:46-48` already has all three codes in `AI_BATCH_OFF`.
> - `src/features/settings/copy.ts:61-63` already has `AI_ERRORS` text for all three codes.
>
> **Slice decision: one slice, no split.** With the server work and the codes on `main`, the whole ticket is about
> 480 added product lines and about 420 deleted, which is under the ≈600 guide. A split would also leave a released
> state that D52 forbids (cutover without the BYOK form retired). The Q7 split default is therefore dropped.
> **Client-only:** no file below matches a High path (`server/**`, `db/migrations/**`, deploy files).
>
> **Release note:** `main` already contains the F-706.4 cutover. Today `aiAvailability` returns `no_key` for every
> user without a personal key (`src/features/items/aiFill.ts:107`), so AI is off for non-owners on `main`. Per D52/D55,
> no release may be cut from `main` until this ticket merges.

## Scope summary
- `docs/feature-list.md` F-706: "**F-706.7 User credit UI:** balance, cost display, waiting-for-approval, out-of-credit and AI-off states; the BYOK form is retired. Ships in the same release as F-706.4."
- F-706 AC: "At the cap, AI routes answer a distinct error with no provider call, and all non-AI routes still work." "The bulk import stops cleanly when credits run out: finished photos stay, the rest are reported as not tagged."
- D53: "Prices: cached result or existing chibi 0; AI photo fill 1; new AI suggestion (incl. shuffle) 1 … accounts that join later get theirs only after the admin approves them … monthly credits are spent first … at the cap every AI route returns a distinct error with no provider call and the rest of the app works."
- D52: "BYOK stops being read at the F-706.4 cutover … Until then a user can still delete their own stored key (`DELETE /api/ai-settings/key`). … F-706.4 ships in the same release as F-706.7".
- Ticket Scope: "Balance display and per-action cost (photo fill 1, new suggestion 1; 0 for cached)." "States: waiting for welcome-credit approval, out of credit, AI off (cap reached), each with Vietnamese copy (R6)." "Retire the BYOK key form; `aiAvailability` no longer returns `no_key` …" "Map the new error codes in the photo fill, bulk import and outfits flows."
- Ming, 2026-11-24 (ticket Notes): the defaults apply. That means `GET /api/ai/credits` with the plan contract; codes `credits_exhausted` 402, `welcome_pending` 402 and `ai_cap_reached` 503; no `hasKey` fallback; keep a "Xoá key cũ" row while `hasKey`, with no keyHint; and a read-only credit panel replaces the settings modal.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | A signed-in user without a personal key sees AI actions available when they have credits and the cap is not reached. | `aiFill.test.ts` › "ready from credits alone (no settings view involved)". `Editor.test.tsx` › "AI fill enabled from credits alone". `ImportModal.test.tsx` › "AI toggle enabled from credits alone". `OutfitsModal.test.tsx` › "AI toggle enabled from credits alone". None of these fakes has an `AiSettingsClient`. `App.test.tsx` › "the editor shows the AI button" stubs only `/api/ai/credits`. |
| 2 | The balance and the credit cost of each AI action are shown before the user taps. | `AiStateNote.test.tsx` › "ready shows balance and provider". The Editor button reads "Tự điền từ ảnh · 1 credit" before a click (`Editor.test.tsx`). `ImportModal.test.tsx` › "batch line shows N × cost and balance; short balance names how many get AI". `OutfitsModal.test.tsx` › "toggle, shuffle (AI on) and re-run show the cost". `AiCreditsPanel.test.tsx` › "shows total, monthly, lasting and the price list". |
| 3 | Waiting-for-approval, out-of-credit and AI-off states each show a distinct Vietnamese message and make no AI call. | `aiFill.test.ts` › state order and boundaries (see Tests). `AiStateNote.test.tsx` › "three blocked states render three different messages". `settings/copy.test.ts` › "state messages are distinct, non-empty, NFC". In each flow test, the button or toggle is disabled for each blocked state and the fake tagger or suggester is never called after a click. Server answers: `aiFill.test.ts` › "aiErrorText maps credits_exhausted, welcome_pending, ai_cap_reached". Each flow refreshes credits after such an answer and flips to the blocked state (`Editor.test.tsx`, `OutfitsModal.test.tsx`). |
| 4 | The BYOK key form is no longer reachable. | `AiSettingsModal.tsx`, `form.ts` and `form.test.ts` are deleted. `AiCreditsPanel.test.tsx` › "renders no input, select or password field" and "old-key row only when hasKey; never shows keyHint". `App.test.tsx` › "settings button opens the AI & credit panel" asserts there is no "Dán API key". `rg -n 'ai-api-key|keyPlaceholder|type="password"' src` returns nothing. `AiSettingsClient` no longer has `save`/`test` (typecheck). |
| 5 | Works at 390px and in dark mode (R9); Vietnamese copy stays in one place per feature (R6). | A one-off Playwright check at 390×844, light and dark, recorded in `impl-log.md` (D42). It covers the Editor AI block, the import AI row with the batch line, the outfits AI toggle and the AI & credit panel, in the states ready, out_of_credit, welcome_pending and cap_off. It uses a stubbed `/api/ai/credits` and checks for no horizontal overflow. R6: new strings live in `CREDITS_COPY` (`src/features/settings/copy.ts`), and the changed TSX has no Vietnamese literals. |
| 6 | All checks pass. | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`. |

## Ming verification after merge
Check these on production, after this merges and the release that holds F-706.4 and this ticket is deployed:
- With a non-owner account, the balance shows. One photo fill takes 1 credit, and the note shows the new balance.
- A newly joined account with no monthly credit left shows the waiting-for-approval note until its welcome grant is approved in the admin screen.
- The old-key row shows only for an account that still has a stored BYOK key, and "Xoá key cũ" removes it.

## Files to create / modify
No High path is touched.

| File | Change | Required because | High path? |
|---|---|---|---|
| `src/data/aiCredits.ts` (new) | Holds the `CreditView` type: `{ balance: { period, monthly, lasting, total }, welcome: "approved" \| "pending", capReached, costs: { photo_fill, suggest }, provider: AiProvider \| null }`. Adds a pure `parseCreditView(json)`, which throws `AiSettingsError(200, "internal")` on a bad shape. Adds `createHttpAiCredits(fetchFn, base, auth)` with `get()` over `GET ${base}/ai/credits`. Error handling is copied from `src/data/aiSettings.ts:38-73` (`createAuthedFetch`, envelope → `AiSettingsError`, 401 → `unauthorized`, throw → `network`). | R1: the only data seam. R8: the parser is pure logic. It is client-only, so it is not put in `src/shared/ai/` (which is mirrored and parity-tested). | No |
| `src/data/aiSettings.ts` | Removes `save`, `test` and `AiSaveInput` from `AiSettingsClient` and its implementation. Keeps `get`, `deleteKey` and `AiSettingsError`. | AC4: the form's API goes. `POST /ai-settings/test` no longer exists on the server (`server/api.js:27-32`). `get`/`deleteKey` serve the old-key row (D52). | No |
| `src/features/items/aiFill.ts` | `AiLoad` becomes `loaded; view: CreditView`. `AiAvailability` kinds: `loading`, `load_error`, `misconfigured`, `cap_off`, `welcome_pending`, `out_of_credit` (all carry no data), `no_photo` and `ready` (these two carry `{ total, cost, provider }`). New signature: `aiAvailability(load, hasPhoto, action: "photo_fill" \| "suggest")`. Order: loading → error (`server_misconfigured` → misconfigured, else load_error) → `provider === null` → misconfigured → `capReached` → cap_off → `total < cost` → (`welcome === "pending"` ? welcome_pending : out_of_credit) → `!hasPhoto` → no_photo → ready. Adds pure `batchCost(n, cost, total)` → `{ need, affordable }`; `cost === 0` gives `affordable = n`. `aiErrorText` maps `not_configured` to the `server_misconfigured` text, because a shared key is missing (`server/ai/appKeys.js:146`). Removes `needsSettings`, `SETTINGS_FIXES` and the `AiSettingsView` import. | Ticket scope (no `no_key`, new codes). AC1, AC3. | No |
| `src/features/items/useAiLoad.ts` | Takes `Pick<AiCreditsClient, "get"> \| undefined` and drops `rev`. Adds `refresh()`, which reloads without going back to `loading` (no flash). A stale response is ignored through a request counter. | The balance is the availability source, and it must refresh after paid calls (the `creditsRoute.js:20-21` comment: fetch on mount and after a paid call, never on a timer). | No |
| `src/features/items/useAiFill.ts` | `EditorAi` becomes `{ credits: Pick<AiCreditsClient, "get">; tagger }` (drops `settings`, `settingsRev` and `onOpenSettings`). Passes `"photo_fill"`. Calls `refresh()` in `finally` after a tag call that reached the server (success or `AiSettingsError`, not abort). Returns `refresh`. | AC2: a fresh balance after spending. AC3: a 402/503 answer flips the state. | No |
| `src/features/items/Editor.tsx` (lines 14, 102-108, 211-266) | The button label adds `CREDITS_COPY.cost(a.cost)` when `ready`/`no_photo`. Replaces the `no_key`, `model_unsupported`, `misconfigured` and `load_error` branches and the disclosure with `<AiStateNote availability={a} onRetry={fill.retry} />`, and keeps the `no_photo` line. Removes `settingsLink`, `needsSettings` and the `SETTINGS_COPY` import. | AC1–AC3. | No |
| `src/features/import-export/ImportModal.tsx` (lines 9-11, 50-56 and the `ai` prop to the tab) | `useAiLoad(tab === 0 ? ai?.credits : undefined)`, `aiAvailability(load, true, "photo_fill")`. Calls `aiLoad.refresh()` when `photos.phase` turns `done` or `stopped` after a run with AI on. Passes `{ availability, retry }` to the tab (no `onOpenSettings`). | AC1–AC3 in bulk import. | No |
| `src/features/import-export/ImportPhotosTab.tsx` (lines 14-16, 33-58, 129-164, 188-195) | `PhotosAi` drops `onOpenSettings`. In the AI row, `<AiStateNote>` replaces the `no_key`, `model_unsupported`, `misconfigured`, `load_error` and disclosure branches. When `ready` and there are photos, it adds `CREDITS_COPY.batch(jobs.length, cost)` and, if `affordable < jobs.length`, `CREDITS_COPY.batchShort(affordable)`. The run is not blocked (ux Q4 default: run until the server stops it). Removes the `needsSettings` settings link in the summary; the `aiStopped` text stays `AI.stoppedOther(aiErrorText(code))`. | AC2/AC3. Domain focus: partial batch failure (finished photos stay, the rest are untagged; `AI_BATCH_OFF` already covers the codes). | No |
| `src/features/outfits/OutfitsModal.tsx` (lines 14-19, 64-69, 112-116, 141-146, 173-187, 209-218, 274-320) | The `ai` prop becomes `{ credits, outfits }`. `availability = aiAvailability(load, true, "suggest")`. The toggle shows whenever `ai && outfits.length > 0 && kind !== "loading"`. It is disabled unless `ready`, and its label carries the cost. `<AiStateNote>` sits under it when not ready. While AI is on, the "Đổi gợi ý" and "Nhờ AI gợi ý" labels carry the cost. Calls `refresh()` after each settled suggest (not on abort). Removes `settingsLink`, `needsSettings` and the "Mở cài đặt" button. | AC1–AC3 for the outfits flow, which today hides the toggle silently (`:274`). D53: shuffle costs 1. | No |
| `src/features/outfits/copy.ts` | Removes the `needsSettings` import, the `needsSettings` branch and `ai.openSettings`. `ai.note` returns `` `${aiErrorMessage(code)}, đang dùng gợi ý thường.` `` for `credits_exhausted`, `welcome_pending` and `ai_cap_reached`. | Today they fall to the generic "AI không khả dụng" text. The settings hint is wrong after the cutover. | No |
| `src/features/items/copy.ts` (lines 24-34) | `ai.disclosure` becomes "Ảnh sẽ được gửi tới ${provider} để AI phân tích" (no "bằng key của bạn"). Removes `notConfigured` and `openSettings`. `loadFailed` becomes "Không tải được thông tin credit AI". | Copy is wrong after the cutover (R6). | No |
| `src/features/import-export/copy.ts` (line 48) | Same disclosure fix. | Same. | No |
| `src/features/settings/copy.ts` | Adds `CREDITS_COPY`. It holds: `cost(n)` → "· n credit"; `balance(total)` → "Còn n credit"; `batch(n, cost)` → "n ảnh × cost credit = n·cost credit"; `batchShort(k)`; `period("2026-11")` → "11/2026" (a string split, not `Date`, so no UTC/UTC+7 shift); `states.{welcomePending, outOfCredit, capOff}` (ux consult copy; capOff = `AI_ERRORS.ai_cap_reached`); `panel.{title: "AI & credit", total, monthly, lasting, prices, photoFill, suggest, provider}`; `oldKey.{label, button: "Xoá key cũ", deleted, confirm.{title, body, confirm, cancel}}`. Trims `SETTINGS_COPY` to `open`, `close`, `eyebrow`, `loading`, `retry` and `providerOptions`; the form strings go. `AI_ERRORS` is unchanged. | R6: one place for the AI/credit feature. AC2/AC3. | No |
| `src/features/settings/AiStateNote.tsx` (new) | Shared presenter: `({ availability, onRetry })`. `ready`/`no_photo` render `role="status"` with balance + disclosure. `cap_off`/`welcome_pending`/`out_of_credit`/`misconfigured` render `role="alert"` with their message. `load_error` renders text + retry button. `loading` renders nothing. Styled with existing `.ai-fill-note` / `.ai-fill-error` / `.ai-fill-link`, so dark mode comes from existing vars. | One presenter instead of three divergent branches. AC2, AC3, R6, R9. | No |
| `src/features/settings/AiCreditsPanel.tsx` (new, replaces `AiSettingsModal.tsx`) | A read-only modal with `({ credits, settings, onClose })`. It loads `credits.get()` and shows the total, `monthly` (with period), `lasting`, the price list from `costs`, the provider name, and `<AiStateNote>` for the blocked states, with retry on error. Separately it calls `settings.get()`. Only when that returns `hasKey: true`, it shows an "Xoá key cũ" row: `Confirm` → `deleteKey()` → the row disappears with a status. A failed `settings.get()` hides the row silently. The row never shows `keyHint`. There are no inputs or selects. | AC2, AC4. Q5/Q6 defaults. D52 promise until F-706.8. | No |
| `src/features/settings/AiSettingsModal.tsx`, `AiSettingsModal.test.tsx`, `form.ts`, `form.test.ts` | Delete. | AC4. | No |
| `src/App.tsx` (lines 22, 30, 48-51, 96-97, 145, 225-230, 289-294, 304-309, 343-351) | Adds an `aiCredits` memo (`createHttpAiCredits`, same injection as `aiClient`). The Editor and ImportModal get `ai={{ credits: aiCredits, tagger: aiTagger }}`, and OutfitsModal gets `ai={{ credits: aiCredits, outfits: aiOutfits }}`. Removes `aiSettingsRev`. `settingsOpen` renders `<AiCreditsPanel credits={aiCredits} settings={aiClient} …/>`. The Header entry stays. Hotspot: keep the diff to these lines. | Wiring for R1 clients and the panel. | No |

The `Header.tsx` entry and its aria-label "Cài đặt" are unchanged. This ticket does not touch `src/shared/ai/**` (mirrored), `server/**`, `src/data/photoImport.ts`, `src/data/aiTagging.ts` or `src/data/aiOutfits.ts`.

## Data model / migration
None.

## API contract
None changed. This ticket consumes the existing contract:

| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/ai/credits` (F-706.9, `server/ai/creditsRoute.js`) | none | `200 { credits: { balance: { period, monthly, lasting, total }, welcome: "approved"\|"pending", capReached, costs: { photo_fill, suggest }, provider: "gemini"\|null } }`, `Cache-Control: no-store` | 401 `unauthorized`, 503 `server_misconfigured`/`db_unavailable`, 500 `internal` (+requestId) | signed-in user, own data |
| GET / DELETE | `/api/ai-settings`, `/api/ai-settings/key` (existing) | — | `{ settings: AiSettingsView \| null }` | existing | own data; used only for the old-key row |

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `src/data/aiCredits.test.ts` › parses the F-706.9 body; accepts `provider: null`; rejects a missing `credits`, a missing or non-integer or negative `balance.total`, `welcome` not in {approved, pending}, a missing `costs.photo_fill`/`costs.suggest`, and `null`; ignores extra fields | Parser: empty/null fields (domain focus), R8. |
| `src/data/aiCredits.test.ts` › GET to `/api/ai/credits` with `cache: "no-store"` and Accept JSON; error envelope → code + requestId; unknown code → `internal`; fetch throws → `network`; 401 auth → `unauthorized`; malformed 200 → `internal` | Fetch seam (R1, R8). |
| `src/data/aiSettings.test.ts` › remove the save/test cases; `get` and `deleteKey` stay green | AC4. |
| `src/features/items/aiFill.test.ts` › "ready from credits alone"; order: provider null beats cap; cap beats pending and short; pending + `total < cost` → welcome_pending; approved + `total < cost` → out_of_credit; `total === cost` → ready; pending + `total >= cost` → ready; `!hasPhoto` → no_photo only when not blocked; `suggest` uses `costs.suggest`; error `server_misconfigured` → misconfigured, others → load_error | AC1, AC3. Boundaries per D53 (monthly counts at once; pending blocks only when short). |
| `aiFill.test.ts` › `batchCost`: n=0; total ≥ need; total < need → affordable = floor(total/cost); cost 0 → affordable = n | Partial batch (domain focus). |
| `aiFill.test.ts` › `aiErrorText` for `credits_exhausted`, `welcome_pending`, `ai_cap_reached` and `not_configured`; remove the `needsSettings` tests | AC3. |
| `src/features/settings/AiStateNote.test.tsx` › one case per kind; the three blocked messages differ; ready shows "Còn N credit" and "Gemini"; blocked kinds use `role="alert"`; load_error retry calls `onRetry`; loading renders nothing | AC2, AC3. |
| `src/features/settings/copy.test.ts` › `CREDITS_COPY.states` values distinct, non-empty, `=== s.normalize("NFC")`; `period("2026-01")` → "01/2026"; `cost`/`batch` texts | R6, diacritics. |
| `src/features/settings/AiCreditsPanel.test.tsx` › shows total, monthly with period, lasting, prices, provider; blocked state banner; load error → retry reloads; no `input`/`select`/password field; old-key row hidden for `hasKey: false`, `null`, or a `settings.get` error; shown for `hasKey: true` without keyHint text; Confirm → `deleteKey` once → row gone + status; cancel → no call | AC2, AC4, Q5. |
| `src/features/items/Editor.test.tsx` › enabled from credits alone, with the label carrying "· 1 credit"; cap/pending/out-of-credit disable the button and the tagger is not called on click; after a fill, `credits.get` is called again and the note shows the new balance; a 402 `credits_exhausted` answer → the refreshed state shows out_of_credit; no "Mở cài đặt" anywhere | AC1–AC3. |
| `src/features/import-export/ImportModal.test.tsx` › toggle enabled from credits alone; batch line with 3 photos and balance 2 shows the short line; blocked states disable the toggle; a `credits_exhausted` stop keeps finished photos and reports the rest untagged; credits refreshed after the run | AC2, AC3, partial batch. |
| `src/features/outfits/OutfitsModal.test.tsx` › toggle enabled from credits alone with cost; blocked states show a disabled toggle + the reason, and the suggester is never called; shuffle label carries the cost when AI is on; refresh after a settled suggest; a 402 note uses the credit text; update the "get pending" cases (toggle hidden while loading) | AC2, AC3. |
| `src/App.test.tsx` › change `stubSettings` to stub `/api/ai/credits` (and `{settings:null}` for `/ai-settings`); "editor shows the AI button" expects "Ảnh sẽ được gửi tới Gemini"; replace the "Mở cài đặt" test with "settings button opens the AI & credit panel" (title "AI & credit", no "Dán API key"); update the test at `:818-839` | AC1, AC4, wiring. |

## Approach
1. **Pure code first** (rule 6).
   - Write `src/data/aiCredits.ts` (parser + client) with its tests.
   - Rework `aiAvailability`, add `batchCost` and update `aiErrorText` in `aiFill.ts`, with their tests.
2. **Copy and presenter.** Add `CREDITS_COPY`, trim `SETTINGS_COPY`, fix the disclosure strings, then add `AiStateNote` with its tests.
3. **Hooks.** Switch `useAiLoad` to credits and add `refresh()`. Update `useAiFill`.
4. **Flows.**
   - Wire the Editor, ImportModal/ImportPhotosTab and OutfitsModal (+ `outfits/copy.ts`).
   - Remove every `needsSettings` and settings link. `rg needsSettings src` must return nothing.
5. **BYOK retirement.**
   - Add `AiCreditsPanel` and its tests.
   - Delete `AiSettingsModal.*` and `form.*`.
   - Trim `AiSettingsClient`.
   - Do the minimal `App.tsx` wiring and update `App.test.tsx`.
6. **Checks and record.**
   - Run the checks.
   - Run the one-off Playwright check at 390px, light and dark, with `/api/ai/credits` stubbed per state, and record it in `impl-log.md` (D42).
   - The PR body states: "Completes the F-706.4 release pair (D52/D55); `main` must not be released before this merges."

Rules:
- R1: credits through `src/data/aiCredits.ts`; no component `fetch`.
- R3: no key, `keyHint` or secret is shown, and the client sends nothing secret.
- R6: `CREDITS_COPY`.
- R7: server, `src/shared/ai/**` and `photoImport.ts` are untouched.
- R8: tests for the parser, availability, `batchCost` and the clients.
- R9: AiStateNote and the panel use existing CSS vars and classes. Lines wrap, and buttons keep the existing `Btn`/`.ai-btn` sizes (≥44px).
- The server stays authoritative. The pre-tap state is a hint, and every server refusal is still mapped.

## Specialist input used
- **frontend-developer**
  - Adopted:
    - Contract first; it is now merged as F-706.9.
    - One parser behind the fetch seam.
    - A pure state model.
    - Refresh after calls.
    - Removal of the misleading "Kiểm tra lại AI trong Cài đặt" hint.
    - Costs served by the server.
  - Rejected:
    - The client fallback cost table, which would drift (its own risk note).
    - The `hasKey` legacy fallback (Ming Q4: merge after F-706.4).
    - The 403 status for `welcome_pending`, which F-706.4 shipped as 402 (Q3).
    - "No UI for old key" (Ming chose the row, Q5).
- **ux-architect**
  - Adopted:
    - The state machine and its order.
    - One shared presenter.
    - The cost on the button and the balance in the note.
    - The bulk "N ảnh × 1" line, running until the server stops it (its Q4 default).
    - `role` on the notes.
    - R9 details.
    - The read-only "AI & credit" panel with monthly and lasting.
    - The "Xoá key cũ" row.
    - Its pending and out-of-credit copy.
    - The provider kept in the disclosure.
  - Adopted with a change:
    - Pending blocks only when `total < cost`, because D53 gates only the welcome grant and the server returns `welcome_pending` only when short (`server/ai/tagPhoto.test.ts:211`).
    - `provider: null` maps to the existing misconfigured state.
  - Rejected:
    - Links from blocked notes to the panel. The panel offers no action that fixes a blocked state.
    - A header balance chip (its own Q5 default: no).
    - A parity test for the credits shape. It is client-only, and the server route tests (`server/ai/creditsRoute.test.ts:75-92`) pin the body.
    - Renaming `SETTINGS_COPY` to `AI_COPY`. The churn is not needed for R6.
    - Showing "0 credit" for cached results. The client cannot know before tapping (cache is F-707.3), so the button shows the full price and the server charges 0.

## Assumptions
- `costs` holds only `photo_fill` and `suggest` (`creditsRoute.js:32`). Sticker costs wait for F-709.3.
- Existing accounts have `welcome: "approved"` after the F-706.4 backfill. If one still reads `pending`, it only matters when its balance is short, and then the pending note is correct.
- `refresh()` after each paid call adds one `GET /api/ai/credits` per AI action. That is acceptable: the route is cheap and is designed for "fetch on mount and after a paid call".
- In bulk import the balance is refreshed once at the end of the run, not per photo.
- Hotspots:
  - No other ticket is `IN_PROGRESS`, `REVIEW` or `DONE`.
  - F-706.8 is `PLANNING` in the same batch, depends on this ticket, and is High (server/DB). If its plan retires client code, it edits `src/data/aiSettings.ts` and `src/features/settings/AiCreditsPanel.tsx` after this merges.
- **What F-706.8 can rely on after this merges:**
  1. The "Xoá key cũ" row stays. It lives in `AiCreditsPanel.tsx`, uses `CREDITS_COPY.oldKey`, and calls `AiSettingsClient.get()` + `deleteKey()` (`GET /api/ai-settings`, `DELETE /api/ai-settings/key`). It renders only when `hasKey` is true, so once F-706.8 deletes the ciphertext the row never shows, even with no client change.
  2. No client code calls `PUT /api/ai-settings` or `POST /api/ai-settings/test` any more. `save`/`test` are removed, so F-706.8 may delete `PUT` server-side freely.
  3. If F-706.8 also removes `GET`/`DELETE /api/ai-settings`, it must remove, in one diff:
     - the old-key row and its copy;
     - `AiSettingsClient` and `createHttpAiSettings` (plus the `aiClient` memo and the `settings` prop in `App.tsx`);
     - `AiSettingsView` (mirrored in `src/shared/ai/catalog.ts` and `server/ai/catalog.js`).
  4. `AiSettingsError` and `isServerErrorCode` are used by every AI client (`aiCredits`, `aiTagging`, `aiOutfits`, `photoImport`) and must stay.
  5. Availability no longer reads `AiSettingsView` at all.

## Blocking questions
None.

## Split proposal
None. One slice is planned (≈480 added and ≈420 deleted product lines). The earlier F-706.7.1 / F-706.7.2 split default is withdrawn: the server work is merged, the codes and their copy are already on `main`, and shipping the BYOK retirement separately would leave a releasable `main` that breaks D52.
