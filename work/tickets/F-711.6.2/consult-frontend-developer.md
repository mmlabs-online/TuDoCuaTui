> Orchestrator note (2026-12-13): F-711.6.2 is a split of F-711.6. This consult was written for F-711.6 and is reused verbatim. Sections 3 (state machine), 4 (idempotency key persistence) and 5 (notice) apply to this slice; the plan defaults A1–A16 in work/tickets/F-711.6/plan.md are approved and override it where they differ.

# Consult: frontend-developer (F-711.6)

F-711.6 consult (read-only, worktree /home/user/TuDoCuaTui-f7116). No files changed.

## Findings

**Server contracts (as read)**
- `GET /api/ai/render?items=<uuid,...>&character=<slug>` (server/ai/renderLookup.js) returns `{renderId|null, stale, cost, notShown: string[]}`.
  - `cost` is 0 when a ready render exists, 13 otherwise. It also comes back 0 when no garment photo is left (nothing to render).
  - It is read-only. Errors: 400 bad_request, 404 not_found, 409 not_configured (character not generated).
- `POST /api/ai/render` takes the body `{itemIds: 1..5 uuids, characterId, redraw?: boolean}` and a required `Idempotency-Key` header. Any other key in the body is a 400.
  - It returns `{renderId|null, cached, stale, notShown}`.
  - A cached hit costs nothing. It needs no slot and no key, so it works even when credits are 0 or AI is off.
  - Errors: 402 `credits_exhausted` / `welcome_pending`, 503 `ai_busy` (with Retry-After 5), 503 `ai_cap_reached`, 429 `rate_limited`, 409 `not_configured`, 502 `provider_unavailable` / `provider_bad_response`, 404, 400.
- `GET /api/renders/:id` (renderServe.js) streams webp/jpeg. It needs auth (RLS owner check).
  - Headers: `Cache-Control: private, no-cache`, an ETag, and `Cross-Origin-Resource-Policy: same-origin`. Errors: 404, 503 `photos_unavailable`, 502 `photo_fetch_failed`.
- `GET /api/characters` returns `{characters: [{id, version|null, ready}]}`, in server order. It carries no Drive id and no label, so names and pictures are client copy (R6).
- `GET /api/ai/credits` now also returns `costs.outfit_render` and `render: {provider|null, capReached}`.
  - `parseCreditView` in src/data/aiCredits.ts does not read these yet. It drops extra fields, and `costs` only holds photo_fill and suggest.
  - `aiAvailability` in src/features/items/aiFill.ts is hard-wired to `view.provider` and `view.capReached` (the text provider and text cap). It must not be reused as-is for renders, which use `view.render.*`.
  - `AiAction` is `"photo_fill" | "suggest"`.

**Idempotency semantics (server/ai/paidCall.js)**
- A key that was committed replays the stored result, after a request-hash check.
- A key that was refunded replays the same error, forever.
- A key still in flight returns 503 `ai_busy`.
- The same key with a different `{sorted itemIds, characterId, redraw}` returns 400.
- Renders run to completion after the client disconnects (`ABORT_ON_CLIENT_CLOSE.outfit_render = false`). So a reconnect with the same key is how the user gets a paid result back.

**Client today**
- AI clients are small factories in src/data/: `createHttpAiOutfits` and `createHttpAiTagger` (aiTagging.ts). Each takes `(fetchFn, base="/api", auth)` and uses `createAuthedFetch`.
  - They accept `opKey = crypto.randomUUID()` as a default parameter. Neither persists the key. On a retry the caller mints a new one, so nothing survives a reconnect today.
  - Errors go through `AiSettingsError(status, code, requestId)`, with `isServerErrorCode` coming from src/shared/ai/errors.ts.
- The clients are injected from App.tsx (`aiCredits`, `aiOutfits` via `useMemo`) as props `ai={{credits, outfits}}` into `OutfitsModal`. `WardrobeRepo` itself covers items, wear logs and photos only.
- Photos are fetched with the bearer token and shown as `blob:` URLs (D34). `createPhotoLoader` (photoUrls.ts) hard-codes `/photos/:id` and forces `image/jpeg`. It has no render path.
- The F-707.4 screen is `src/features/outfits/OutfitsModal.tsx`. AI suggestion cards are `<section className="outfit-card">` built from `aiOutfits[].pieces`. The AI request is fired only from an effect driven by `aiRequest` state, which only taps set. The code comment says so: "never from weather/place/seed changes".
- Copy lives in `src/features/outfits/copy.ts` (`OUTFITS_COPY`). Credit and error copy is in `src/features/settings/copy.ts` (`CREDITS_COPY`, `aiErrorMessage`), and `AiStateNote` handles the availability notes.
- There is no one-time AI notice anywhere in src/ today. A grep found no "notice/consent/OpenAI" copy outside admin and auth. "The photo-fill AI notice" does not exist as a pattern to copy, so F-711.6 introduces it.
- The per-device choice pattern is `weatherPlace.ts`: `localStorage` in try/catch, validated on load, and a blocked store reads as off.
- cutover.test.ts line 78 forbids `/api\/ai\/render|images\/edits/` in any non-test file under src/.
  - A client written as `` `${base}/ai/render` `` never contains the literal `api/ai/render`, so the guard would not catch it. The guard's intent is still to stop client code reaching the model, so update it.
  - Also, comments or docs in src/ that mention the path would trip it.
  - Lines 70-80 also assert `handleRender` and `openAiRenderCall` are referenced only from the server. That stays.

## Recommendations

**1. Repo methods (AC: cost matches the server, R1)**
- Add `src/data/aiRender.ts` with `createHttpAiRender(fetchFn, base, auth): AiRenderClient`, mirroring aiOutfits.ts. Do not add anything to `WardrobeRepo`: there is precedent for separate AI clients, and the render clients are not item persistence. State this choice in the plan. If the reviewer reads R1 strictly, the fallback is to expose the client from `src/data/` through `useWardrobe`, but the existing pattern is App-level injection.
- Methods:
  - `characters(signal?) → {id, version: number|null, ready}[]`.
  - `lookup({itemIds, characterId}, signal?) → {renderId|null, stale, cost, notShown}`.
  - `render({itemIds, characterId, redraw}, opKey, signal?) → {renderId|null, cached, stale, notShown}`. `opKey` is required (no `randomUUID` default), so the caller owns it.
  - `image(renderId, signal?) → Promise<string>` returning a blob URL. See point 2.
- Validate shapes with small `parse*` functions, as `parseCreditView` does. Map errors through `AiSettingsError` and `isServerErrorCode`.
- Extend `parseCreditView` and `CreditView` with `costs.outfit_render` (count) and `render: {provider: AiProvider|null, capReached: boolean}`. Update aiCredits.test.ts fixtures.
  - Decide whether to make the new fields required. A server older than F-711.5.1 would then fail with "internal". It is probably fine, since the server is deployed with the client.
- Add `aiRenderAvailability(load)` (a separate pure function, tested). It returns one of: loading, load_error, ai_off (render.provider null), cap_off (render.capReached), welcome_pending, out_of_credit (total < cost; use the lookup cost, not just the price), or ready.
  - A cost of 0 (cached) must stay tappable even with the cap reached, the balance at 0 or welcome pending, because the server answers it for free before any gate. Check `lookup.cost === 0` first.

**2. Showing the image**
- Use an authenticated fetch to a blob URL. Do not use cookie auth: D34 says `<img>` cannot send the bearer, and photos already work this way.
- Easiest low-risk route: generalise `createPhotoLoader` into a second small loader for `/renders/:id`, or add `renders` support through `acquire`. Reuse the LRU, the revoke handling and the abort-on-clear behaviour.
  - Do not reuse `apiPhotoId` as it stands. It only matches `/photos/`.
  - Do not force `image/jpeg`. Renders are webp or jpeg, so take the response blob's own type, and check it starts with `image/`.
- Cache key: `renderId` alone is not enough. A redraw gives a new renderId, which is good, because the ETag is the id and nothing stale is shown.
- Revoke blob URLs on unmount and on `clear()`.
- Show a skeleton while loading, and a retry tap on a failed load. A failed image load is not a failed render, and it costs nothing.
- Give the `<img>` real alt text, and a width and height or an aspect-ratio box, so there is no layout shift at 390px.

**3. State machine (a pure reducer in `src/features/outfits/tryOn.ts`, plus a `useTryOn` hook)**
- Inputs: `{itemIds, characterId}`, the credit load, and the lookup.
- States:
  - `idle`: nothing has been requested. No network traffic except the `lookup` and `characters` GETs. The lookup is read-only and free, so it may fire when the user opens "Xem trên nhân vật". Better still, fire it only on the action. Either way, viewing an outfit sends no POST (AC 1).
  - `looking` (lookup in flight) → `ready{cost, renderId?, stale, notShown}`.
  - `needs_notice` (when `!accepted` and the tap would cost or send photos), then `confirm`.
  - `generating`, then `done{renderId, notShown}`.
  - `failed{code, requestId, keyKept: boolean}`. Retry only by a user tap, never an auto-retry.
  - Blocked terminals: `out_of_credit`, `welcome_pending`, `ai_off`, `cap_off`, `not_configured` (character not ready). Each maps to copy plus the right action, such as a link to the credits settings or no action at all.
- Transitions only on explicit events: `TAP_RENDER`, `TAP_REDRAW`, `TAP_RETRY`, `ACCEPT_NOTICE`.
- The POST fires from one place: an effect or handler reached only by the tap events, as in OutfitsModal's `aiRequest` pattern. Keep it out of `useEffect` deps that change with item or character selection.
- When the user changes the character or the outfit during `generating`, do not abort the POST. The server runs to completion and the key lets the result be recovered. Instead detach the UI and re-run the lookup for the new selection.
  - The picker should be disabled while generating, to avoid confusion.
  - On unmount, do not rely on abort for anything paid. Aborting the fetch only closes the connection, which is fine.
- `redraw` is a separate tap, after confirming the cost (13 even though a render exists). Tell the user explicitly that it replaces the picture and charges credits. The old picture stays until the new one is ready.
- The "items not shown" list comes from `notShown` (ids, resolved against `items` for names). Show it after the lookup and after the render. For `renderId: null` with every item not shown, show an "nothing to draw" state and no tap.
- After any POST that reached the server, call `refresh()` on the credits load, as `useAiFill` does.

**4. Idempotency key persistence**
- Key rules, from the server semantics above:
  - Keep the key while the outcome is unknown: a network error, a timeout, an aborted request, a page reload, `ai_busy` (503), a 5xx without a recognised code, and a 502 that could be provider failure after a hold. The same key then recovers the committed result or says it is still busy.
  - Mint a new key after a definitive answer that refunded: `credits_exhausted`, `provider_unavailable`, `provider_bad_response`, `rate_limited`, `ai_cap_reached` and similar. The old key would replay the same error forever, so an automatic same-key retry would be stuck.
  - Mint a new key after success, on the next intent. A different `{itemIds, characterId, redraw}` must also get a new key (a reused key returns 400 `bad_request`).
  - Normal render and redraw are separate intents with separate keys.
- Persist in `sessionStorage` or `localStorage`, using the `weatherPlace.ts` pattern (try/catch, validated on load, blocked storage degrades to in-memory).
  - Entry: `tu-do-render-op` keyed by a fingerprint of `sorted(itemIds) + characterId + redraw`, value `{key, createdAt}`.
  - Delete on success or a definitive failure.
  - Add an expiry. Check the server's op-key TTL (credits.js, the reservation `expired` path) first. Drop entries older than that.
  - Use `localStorage` rather than `sessionStorage`: the "reconnect" case includes closing the tab on a phone.
- Where the key lives: a small module in `src/features/outfits/` (a pure `renderOpKeys.ts` with injected storage and `uuid`, which makes it testable). The data client only receives it as a parameter.
- Retry then goes through `TAP_RETRY` with the stored key. Document in copy that a retry does not charge twice.

**5. Notice (AC 3)**
- Add a per-device `aiNoticeAccepted` flag in localStorage, version-tagged (`tu-do-ai-render-notice-v1`), so a future wording change can ask again.
- The copy names OpenAI and the render flow, and says faces in the photos are sent (OQ-18 d). The final wording comes from the decision replacing D58, which is `work/tickets/F-705/draft-decision-M57.md`. Use it as the wording source and cite it in the plan. Put it in a `TRYON_COPY` module.
- A device-local flag needs no server. If product wants the acceptance to follow the account across devices, that needs a server flag and is a High path, so re-gate at PLAN (the ticket already says this). Recommend device-local for this ticket and put it as an open question for Ming.
- The notice shows before the first render tap only (not before the free cached view). Render only after the accept tap. Declining sends nothing.
- No photo may reach OpenAI before the F-711 preconditions. The shared OpenAI key stays unset, so the server answers `render.provider: null` and the UI shows `ai_off`. The client must treat that as a normal state, not an error.

**6. cutover.test.ts relaxation**
- Change the check to allow the one data-layer file: `clientSources.filter(f => !f.endsWith("/src/data/aiRender.ts"))` for the `api\/ai\/render` regex, while keeping `images\/edits` forbidden everywhere in src/. Then add one positive assertion that only `aiRender.ts` mentions the route, and that no file under `src/features/` or `src/components/` does.
- Use a regex that matches `/ai/render` at word boundaries, so a component calling `fetch("/api/ai/render")` or `` `${base}/ai/render` `` still fails.
- Update the comment ("No client code reaches the model") to say the client reaches only the server route.
- Add an R1 guard in the same test or a new `src/` test: no `fetch(` in `src/features/**` non-test files, if one does not exist already (grep before adding).

**7. Testability**
- Pure units (vitest, node env): the reducer, `aiRenderAvailability`, the op-key store, `parseRenderLookup` and the other parsers, and error mapping.
- Client tests with a fake `fetchFn`, as aiOutfits.test.ts does: headers (`Idempotency-Key`, the JSON body with no extra keys), a failure on 402/503/409, and the blob loader with injected `createUrl` and `revokeUrl`.
- Component tests with fake clients, using the OutfitsModal.test.tsx pattern:
  - Open the screen and wait. Assert `render` was never called (AC 1).
  - The displayed cost equals `lookup.cost` (13 and 0) (AC 2).
  - The notice appears once, names "OpenAI", and blocks `render` until accepted. After accepting, a second render shows no notice (AC 3).
  - One test per state (generating, failed, out of credits, waiting for approval, AI off, cap, not configured) for the copy and the action (AC 4).
  - Retry after a network error re-sends the same key. Retry after a definitive failure sends a new key.
  - Redraw sends `redraw: true` and a different key.
  - The character choice persists and a stored unknown id falls back.
  - Not-shown items are listed.
- Manual: 390px and dark mode (R9). Reuse the `outfit-*` class styling, and use CSS variables for dark mode rather than new colors.

**8. R-rules**
- R1: the components only use the injected client. They never call `fetch`. `ai` props gain `render: AiRenderClient`, created in App.tsx through `useMemo` as the others are.
- R6: all Vietnamese copy goes into one `TRYON_COPY`, in `src/features/outfits/copy.ts` or a new `tryOnCopy.ts`. Error text goes through `aiErrorMessage` plus new render codes in `src/features/settings/copy.ts`, and a copy test, like copy.test.ts, covers every code. Character names are copy (a map from id to label), and the code is English.
  - If you add error codes to src/shared/ai/errors.ts, server/ai/catalog.js has to mirror them, because parity.test.ts compares the two. Prefer reusing the existing codes. The `photos_unavailable`, `photo_fetch_failed` and `not_found` codes from `/api/renders/:id` belong to the image loader. Treat a failed image as "could not load the picture, tap to retry" and do not show them as AI errors.
- R9: the controls stay at least 44px tall, the picker wraps at 390px, the image has a bounded max-height and aspect ratio, and the text and notice use theme tokens, so dark mode works.

## Risks
- Reusing a key after a refunded failure would show the same error forever. Minting a new key after a success-unknown outcome could charge twice (13 credits). The key-handling rules in section 4 are the core of this ticket. Get them wrong in either direction and the user either cannot retry or pays twice.
- Cost display: if the UI shows a price from `costs.outfit_render` instead of `lookup.cost`, a cached outfit would show 13 where the server charges 0. Use the lookup cost for the outfit, and `costs.outfit_render` only for a redraw.
- Race: the lookup answer can be stale when credits or the cache change between the lookup and the tap. The server is authoritative. Handle a 402 after a "ready" display, and a tap that turns out to be a free cache hit (the response says `cached: true`).
- `render.capReached` and `render.provider` are the image-AI gates. Reusing the text gates (`view.capReached`, `view.provider`) would give wrong answers (for example the shared OpenAI key unset in production).
- Memory: blob URLs of 1024px renders. Revoke on unmount, and keep the LRU small.
- The `GET /api/renders/:id` ETag with no-cache means every load revalidates. With fetch+blob there is no benefit from a 304 unless the fetch uses the HTTP cache. Acceptable. Do not add `cache: "no-store"` for images.
- A device-local notice flag is not an audit trail. If M-57 requires proof of acceptance, that is a server change and a High-path re-gate.
- Idempotency storage can leak what outfit the user rendered to anyone with the same browser profile. Store only the fingerprint hash and the key, not item names.

## Open questions
1. Does the decision replacing D58 (M-57) fix the exact notice wording and say whether acceptance must be stored per account (server flag, High path) or per device (this ticket's default)?
2. Is `WardrobeRepo` required to host the render client (strict R1), or is the injected-client pattern in src/data/ (like aiOutfits and aiTagging) fine?
3. What is the op-key TTL on the server (credits.js)? That sets the client expiry for the persisted key.
4. Where does the "Xem trên nhân vật" action live: on each AI card in OutfitsModal, or also on the rule-based cards? The server needs 1..5 own item ids, and the AI cards already have `pieces`. The ticket says "a suggested outfit", so recommend both card types, but confirm.
5. Character labels and previews: `/api/characters` returns only id, version and ready. Should the picker show a preview image? There is no client endpoint for the character image, so recommend names only (copy) unless a new server route is added (out of scope).
6. For `stale: true` (a render exists but the style or character version changed): show the old picture with a "style changed" hint and let a redraw cost 13? Confirm with Ming.

Key files:
- /home/user/TuDoCuaTui-f7116/src/data/aiOutfits.ts
- /home/user/TuDoCuaTui-f7116/src/data/aiCredits.ts
- /home/user/TuDoCuaTui-f7116/src/data/photoUrls.ts
- /home/user/TuDoCuaTui-f7116/src/features/outfits/OutfitsModal.tsx
- /home/user/TuDoCuaTui-f7116/src/features/outfits/copy.ts
- /home/user/TuDoCuaTui-f7116/src/features/outfits/weatherPlace.ts
- /home/user/TuDoCuaTui-f7116/src/features/items/aiFill.ts
- /home/user/TuDoCuaTui-f7116/src/features/settings/copy.ts
- /home/user/TuDoCuaTui-f7116/src/App.tsx
- /home/user/TuDoCuaTui-f7116/server/ai/cutover.test.ts
- /home/user/TuDoCuaTui-f7116/server/ai/paidCall.js
- /home/user/TuDoCuaTui-f7116/server/ai/renderLookup.js
- /home/user/TuDoCuaTui-f7116/server/ai/renderRoute.js
- /home/user/TuDoCuaTui-f7116/server/ai/renderServe.js
- /home/user/TuDoCuaTui-f7116/server/ai/characterRoutes.js
- /home/user/TuDoCuaTui-f7116/server/ai/creditsRoute.js
