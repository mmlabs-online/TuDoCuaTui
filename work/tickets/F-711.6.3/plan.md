Status: READY

# Plan — F-711.6.3: "Xem trên nhân vật" try-on UI

> Slice 3 of the F-711.6 split that Ming approved on 2026-12-13. Assumptions A1–A16 (`work/tickets/F-711.6/plan.md`)
> and A17–A24 (`work/tickets/F-711.6.2/plan.md`) are binding. A25–A34 below only make them concrete for the UI.
> No `server/**` change, so no High path and Gate stays `none`.

## Scope summary
- Ticket scope (verbatim):
  - "`useTryOn.ts` and `TryOnPanel.tsx` (cost button, notice, states, not-shown list, redraw with confirm, image frame;
    A6, A11, A14)."
  - "Small edit in `OutfitsModal.tsx`: one character picker at the top, a panel per card on rule-based and AI cards
    (A4, A5)."
  - "`App.tsx` wiring of `ai.render` (A3); `TRYON_COPY` in `src/features/outfits/copy.ts` with the D59(7) notice
    verbatim incl. "13 tín dụng" (A2); `outfit-render*` CSS."
  - Technical notes: the carry-over from the F-711.6.2 review (`done.lookup` test assertion and comment) and from the
    F-711.6 review (`image()` throws only `ApiError`, case-insensitive content type).
- `docs/feature-list.md:359`: "F-711.6 Try-on screen: "Xem trên nhân vật" from a suggested outfit, with the cost shown
  before the tap; the AI notice naming OpenAI before the first render; states for generating, failed (retry only by
  tap), out of credits, waiting for approval, and AI off or at the cap."
- `work/decisions.md:68` D59:
  - (4) "A hit costs 0 and makes no provider call. A style-version or character change does not regenerate renders;
    a new one is drawn only on tap (OQ-22)."
  - (5) "Drawing or redrawing a render costs 13 credits … Too few credits → nothing sent."
  - (6) "One provider call per tap, no automatic retry. The client idempotency key replays the stored result …"
  - (7) "Shown once and accepted before a user's first render, separate from the photo-fill notice, naming OpenAI and
    the render flow: "Khi bạn bấm "Xem trên nhân vật", ảnh chính của từng món trong bộ đồ được gửi tới OpenAI để vẽ
    một nhân vật 3D mặc bộ đồ đó. Nếu ảnh có người hoặc khuôn mặt, ảnh vẫn được gửi. Ảnh vẽ được lưu trong Google
    Drive của bạn. Mỗi lần vẽ tốn 13 tín dụng." A sentence on OpenAI training and retention is added only after Ming
    verifies the terms in (2)."
  - (9) "Two characters … the choice is saved per device."
- Merged modules this slice consumes (read, changed only where listed):
  - `src/data/aiRender.ts:36-46` `AiRenderClient` (`characters`, `lookup`, `render(input, opKey)`, `image`).
  - `src/features/outfits/tryOn.ts:20-41` `aiRenderAvailability`; `:43-134` state/event types; `:212-368`
    `tryOnReducer` (the only path to `generating` is `startPaid` `:159-192`, `TAP_RETRY` `:300-320` and
    `ACCEPT_NOTICE` `:321-325`).
  - `src/features/outfits/renderOpKeys.ts:16` `renderFingerprint`, `:52` `createRenderOpKeys`, `:122` `renderOutcome`.
  - `src/features/outfits/tryOnPrefs.ts` `loadCharacter`/`saveCharacter`/`offeredCharacters`/`pickCharacter`
    (`:8-36`), `loadNoticeAccepted`/`saveNoticeAccepted` (`:39-53`).
  - `src/constants/characters.ts` `characterLabel` (`:10`).
  - `src/features/items/useAiLoad.ts:13-42` (`load`, `retry`, `refresh`), already used by `OutfitsModal.tsx:113`.

## Acceptance criteria → verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | No render request without an explicit tap. Mounting the modal and viewing outfits (including turning AI suggestions on and shuffling) calls neither `lookup`, `render` nor `image`; only the read-only `characters` GET runs (A25). Opening a card's panel runs one `lookup` and no `render`. `render` is called only from the tap handlers (A26). | `OutfitsModal.test.tsx` › "try-on: viewing outfits sends no lookup, render or image"; "try-on: opening a panel runs one lookup and no render". `TryOnPanel.test.tsx` › "render is called only after the paid tap". Code read: `client.render` appears once in `useTryOn.ts`, inside `send`, reached only from `dispatch` when the next state is a new `generating`. |
| 2 | The cost shown before the tap is the server's `lookup.cost`, never a guess or the price table: label "Xem trên nhân vật · {cost} credit"; "Đang kiểm tra…" while the lookup runs; cost 0 with a render shows the picture and "Ảnh đã vẽ trước đó · 0 credit" with no `render` call. | `TryOnPanel.test.tsx` › "shows the lookup cost (13)"; "shows the lookup cost, not the price table (9 vs 13)"; "cost 0 shows the cached picture and 0 credit without render"; "checking label while lookup is pending" |
| 3 | The notice (D59 (7) verbatim, names OpenAI) appears before the first paid tap, sends nothing until "Đồng ý và vẽ", "Để sau" sends nothing and it asks again, and after acceptance no other card or tap shows it. The text equals D59 (7) in `work/decisions.md`. | `TryOnPanel.test.tsx` › "notice before the first paid tap; nothing sent until accept"; "Để sau sends nothing and asks again"; "accepted once: next paid tap sends without notice". `OutfitsModal.test.tsx` › "try-on: notice accepted on one card is not shown on another". `copy.test.ts` › "notice body equals D59 (7) in work/decisions.md"; "notice names OpenAI and 13 tín dụng" |
| 4 | Each state renders the right copy and action: generating (status text, skeleton, button disabled, picker disabled, slow note after 2 min), failed (error + "Thử lại", same key after an unknown outcome, new key after a definitive one), out of credits (short line or `outOfCredit`, disabled, no request), waiting for approval, AI off ("Tính năng này chưa sẵn sàng.", button visible and disabled), cap, character not configured, nothing to draw, lookup failure, image failure, stale, redraw with confirm. | `TryOnPanel.test.tsx` › one test per state (see `## Tests to write`) |
| 5 | R9: works at 390px and in dark mode. R6: every new Vietnamese string is in `TRYON_COPY` (or the existing `CREDITS_COPY`/`aiErrorMessage`/`characterLabel`). R1: no `fetch(` in components; the boundary test passes unchanged. | `src/data/aiRender.boundary.test.ts` (unchanged) passes. Grep the new `.tsx`/`.ts` non-test files for Vietnamese literals: none outside `copy.ts`. One-off Playwright check at 390×844 light and dark recorded in impl-log (A33). |
| 6 | Carry-overs: `image()` rejects only with `ApiError` (network → `ApiError(0, "network")`, 401 → `ApiError(401, …)`, abort rethrown) and accepts an upper-case content type; `DoneState.lookup` is commented as the pre-render lookup and the RENDER_OK test asserts it. | `aiRender.test.ts` › "image network failure rejects with ApiError(0, network)"; "image 401 after refresh rejects with ApiError(401)"; "image abort rethrows"; "image content type is case-insensitive". `tryOn.test.ts:291-295` gains `expect(d.lookup).toEqual(...)`. |
| 7 | Checks are green; no `server/**` path in the diff. | `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`; `git diff --stat main -- server/ db/` is empty |

## Ming verification after merge
- After D59 (2) preconditions are met and the OpenAI key is set (A14): one real render on a phone at 390px in light
  and dark mode; the notice shows once; the balance drops by 13, and a re-view of the same outfit shows
  "· 0 credit" and does not change the balance (ticket AC 2 against the real server).
- Before the preconditions: the panel on a real device shows "Tính năng này chưa sẵn sàng." with the button visible
  and disabled, and no error.

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/data/aiRender.ts` | `image()` (lines 172-182): call `authedFetch` directly instead of `send`; rethrow on `signal.aborted`; let an `ApiError` (401 from `authFetch.ts:39,51`, 0 from `:37`) pass through; map any other rejection to `new ApiError(0, "network")`; map a failing `res.blob()` to `ApiError(0, "network")`; lower-case the content type before `startsWith("image/")` as `photoUrls.ts:84` does. Keep `credentials: "same-origin"`, `redirect: "manual"`. Nothing else in the file changes. | AC 6 (F-711.6 review Issue 1 and note 2) | No |
| `src/data/aiRender.test.ts` | Add four tests to `describe("image")` (lines 178-201) | AC 6, R8 | No |
| `src/features/outfits/tryOn.ts` | Comment only on `DoneState.lookup` (line 66): "The lookup from before the render (availability input for redraw). Its `renderId`/`cost` may be stale: read `done.renderId`." | AC 6 (F-711.6.2 review) | No |
| `src/features/outfits/tryOn.test.ts` | Line 294: add `expect(d.lookup).toEqual(<the lookup the `done()` helper passed to ready>)` before the availability assertion | AC 6 | No |
| `src/features/outfits/useTryOn.ts` (new) | `useTryOn` (panel state, lookup, paid send, image blob URL, slow timer) and `useTryOnCharacters` (one `characters()` load per modal). See Approach 2. | AC 1-4, A7, A11, A13, A20 | No |
| `src/features/outfits/TryOnPanel.tsx` (new) | The per-card panel: toggle, cost button, notice / redraw confirm, state notes, not-shown list, image frame. See Approach 3. | AC 2-5 | No |
| `src/features/outfits/TryOnPanel.test.tsx` (new) | Component tests with a fake `AiRenderClient` | AC 1-4, R8 | No |
| `src/features/outfits/OutfitsModal.tsx` | `ai.render?: AiRenderClient` (optional, so existing tests keep working); character picker once under the AI toggle/note (lines ~280-303); `<TryOnPanel>` after `.outfit-pieces` in both card maps (lines 343-347 and 364-368); a busy counter that disables the picker. About +55 lines. | AC 1, A4, A5 | No (hotspot, A32) |
| `src/features/outfits/OutfitsModal.test.tsx` | `aiProps` gains an optional `render` fake; new "try-on" tests (see below). Existing tests unchanged. | AC 1, 3, A5, R8 | No |
| `src/features/outfits/copy.ts` | Export `TRYON_COPY` (keys in Approach 4). Import `CREDITS_COPY` from `@/features/settings/copy` next to the existing `aiErrorMessage` import. | AC 3, R6, A2 | No |
| `src/features/outfits/copy.test.ts` | `describe("TRYON_COPY")`: verbatim notice vs `work/decisions.md`, OpenAI and "13 tín dụng" present, no training/retention sentence, cost labels | AC 3, R6 | No |
| `src/App.tsx` | Import `createHttpAiRender`; `const aiRender = useMemo(() => createHttpAiRender(undefined, undefined, { getToken, onAuthLost }), [])` next to `aiOutfits` (lines 61-64); `ai={{ credits: aiCredits, outfits: aiOutfits, render: aiRender }}` (line 298) | A3 | No (hotspot, A32) |
| `src/index.css` | `outfit-render*` block after `.outfit-fallback-note` (line 3158), tokens only. See Approach 5. | AC 5, R9 | No |

No other file. `src/data/aiRender.boundary.test.ts` and `server/ai/cutover.test.ts` stay unchanged (A8).

## Data model / migration
None.

## API contract
None changed. The UI consumes, through the injected `AiRenderClient` only:

| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/characters` | — | `{characters:[{id, version, ready}]}` | 200 | signed-in |
| GET | `/api/ai/render` | `?items=&character=` | `{renderId\|null, stale, cost, notShown}` | 200, 400, 404, 409, 503 | signed-in, RLS |
| POST | `/api/ai/render` | `{itemIds, characterId, redraw}` + `Idempotency-Key` | `{renderId\|null, cached, stale, notShown}` | 200, 400, 402, 404, 409, 429, 502, 503 | signed-in, RLS |
| GET | `/api/renders/:id` | — | image bytes | 200, 404, 502, 503 | signed-in, owner |

## Tests to write
Fixtures for `TryOnPanel.test.tsx`: a fake client `{ characters, lookup, render, image }` as `vi.fn`s; `loaded(view)`
built like `OutfitsModal.test.tsx:192-200` (`render: {provider: "openai", capReached: false}`, `costs.outfit_render:
13`); `URL.createObjectURL`/`revokeObjectURL` stubbed with `Object.defineProperty` as `App.test.tsx:573-579`;
`localStorage.clear()` in `beforeEach`. Render `<TryOnPanel>` directly with three `Item`s (one accessory).

| Test (file › name) | Covers |
|---|---|
| `aiRender.test.ts` › image network failure rejects with ApiError(0, network) (fetchFn rejects a TypeError; not an AiSettingsError) | AC 6 |
| `aiRender.test.ts` › image 401 after refresh rejects with ApiError(401) (getToken returns a token, fetch 401 twice; `onAuthLost` called once) | AC 6 |
| `aiRender.test.ts` › image abort rethrows the abort error | AC 6 |
| `aiRender.test.ts` › image content type is case-insensitive ("Image/WEBP" resolves) | AC 6 |
| `tryOn.test.ts` › done reached through RENDER_OK keeps a lookup … (now also `expect(d.lookup).toEqual(...)`) | AC 6 |
| `copy.test.ts` › notice body equals D59 (7) in work/decisions.md (read the file, extract with `/render flow: "(.+?)" A sentence on OpenAI/`, compare exactly) | AC 3, A2 |
| `copy.test.ts` › notice names OpenAI and "13 tín dụng"; contains no "huấn luyện" / "lưu giữ" sentence; withCost(13) is "Xem trên nhân vật · 13 credit"; accept(13) is "Đồng ý và vẽ · 13 credit"; redraw(13) is "Vẽ lại · 13 credit"; notShown(["Vòng cổ","Túi"]) is "Không hiển thị: Vòng cổ, Túi." | AC 3, R6 |
| `TryOnPanel.test.tsx` › collapsed panel sends nothing on mount (lookup, render, image not called) | AC 1 |
| `TryOnPanel.test.tsx` › opening runs one lookup with the card's item ids and the character; checking label while lookup is pending (button disabled, no "13") | AC 1, 2, A13 |
| `TryOnPanel.test.tsx` › shows the lookup cost (13) | AC 2 |
| `TryOnPanel.test.tsx` › shows the lookup cost, not the price table (lookup 9, outfit_render 13 → "· 9 credit") | AC 2 |
| `TryOnPanel.test.tsx` › cost 0 shows the cached picture and "· 0 credit" without render; image called with the renderId; img alt names the character | AC 2, A11, A18 |
| `TryOnPanel.test.tsx` › not-shown ids are listed by item name (fallback category) before the tap and after the render | AC 4, A6 |
| `TryOnPanel.test.tsx` › notice before the first paid tap; nothing sent until accept; the notice text equals `TRYON_COPY.notice.body`; accept saves `AI_RENDER_NOTICE_KEY` "1" and calls render once with `{itemIds, characterId, redraw: false}` and a key | AC 3, A12 |
| `TryOnPanel.test.tsx` › "Để sau" sends nothing and the next paid tap shows the notice again | AC 3, A12 |
| `TryOnPanel.test.tsx` › accepted once (key stored): the paid tap sends without notice | AC 3 |
| `TryOnPanel.test.tsx` › render is called only after the paid tap (looking, ready, re-render of props, character prop change: render never called) | AC 1 |
| `TryOnPanel.test.tsx` › generating: role=status text, aria-busy, 2:3 skeleton, button disabled; `onBusy(+1)` then `onBusy(-1)` when done | AC 4 |
| `TryOnPanel.test.tsx` › generating longer than TRYON_SLOW_MS shows the slow note; still one render call (fake timers) | AC 4, D59 (6) |
| `TryOnPanel.test.tsx` › done after render: picture shown; credits refresh (`onSpent`) called once | AC 4 |
| `TryOnPanel.test.tsx` › failed (502 provider_unavailable): failed copy + "Bạn không bị trừ credit." + "Thử lại"; retry sends a new Idempotency-Key | AC 4, A7 |
| `TryOnPanel.test.tsx` › failed (network, AiSettingsError(0)): "Thử lại sẽ không bị trừ credit lần nữa."; retry sends the same key | AC 4, A7, A21 |
| `TryOnPanel.test.tsx` › out of credits before the tap: total 5 < 13 → "Còn 5 credit, chưa đủ 13 credit để vẽ.", button disabled; total 0 → `CREDITS_COPY.states.outOfCredit`; render never called | AC 4, D59 (5) |
| `TryOnPanel.test.tsx` › out of credits from the server (402 credits_exhausted) → outOfCredit note, no retry button | AC 4 |
| `TryOnPanel.test.tsx` › waiting for approval (welcome pending, total 0) → `CREDITS_COPY.states.welcomePending`, disabled | AC 4 |
| `TryOnPanel.test.tsx` › AI off (`render.provider` null) → "Tính năng này chưa sẵn sàng.", button visible and disabled; cost 0 cached still shows the picture | AC 4, A14 |
| `TryOnPanel.test.tsx` › cap (`render.capReached`) → `CREDITS_COPY.states.capOff`, disabled | AC 4 |
| `TryOnPanel.test.tsx` › credits load error → note + retry calls `onCreditsRetry` | AC 4 |
| `TryOnPanel.test.tsx` › lookup 409 not_configured → "Nhân vật chưa sẵn sàng, thử lại sau."; lookup cost 0 + renderId null → nothing-to-draw note, no button | AC 4, A17 |
| `TryOnPanel.test.tsx` › lookup failure (500) → note + "Thử lại" runs lookup again (not render) | AC 4 |
| `TryOnPanel.test.tsx` › image failure (ApiError 502) → "Không tải được ảnh." + "Thử lại" calls image again; render not called; image 404 re-runs lookup | AC 4, A11, A18 |
| `TryOnPanel.test.tsx` › stale cached render → hint "Ảnh vẽ theo phiên bản cũ của nhân vật." and "Vẽ lại · 13 credit" | AC 4, A6 |
| `TryOnPanel.test.tsx` › redraw: confirm line "Vẽ lại sẽ tốn 13 credit và thay ảnh hiện tại."; "Huỷ" sends nothing; confirm sends `redraw: true` with a key different from the normal render's; old picture stays (dimmed) while generating | AC 4, A6, A19 |
| `TryOnPanel.test.tsx` › collapse during generating does not abort: render's signal is undefined; a late result after collapse is ignored; reopening runs a new lookup | AC 4, A20 |
| `TryOnPanel.test.tsx` › unmount revokes the blob URL | A11 |
| `OutfitsModal.test.tsx` › try-on: viewing outfits sends no lookup, render or image (mount, settle, AI toggle on, shuffle); characters called once | AC 1, A25 |
| `OutfitsModal.test.tsx` › try-on: a panel on every rule-based card and every AI card; none when `ai.render` is absent | A4 |
| `OutfitsModal.test.tsx` › try-on: opening a panel runs one lookup with that card's item ids and no render | AC 1 |
| `OutfitsModal.test.tsx` › try-on: picker offers ready labelled characters in server order; default first; stored "nam" kept; unknown stored id falls back; choice saved to `CHARACTER_KEY`; changing it re-runs the lookup of an open panel with the new character (no render) | A5 |
| `OutfitsModal.test.tsx` › try-on: picker disabled while a panel is generating | A5 |
| `OutfitsModal.test.tsx` › try-on: no ready character → "Nhân vật chưa sẵn sàng." and the panel toggles are disabled; characters failure → note + retry calls characters again | A5, A29 |
| `OutfitsModal.test.tsx` › try-on: notice accepted on one card is not shown on another | AC 3 |

## Approach
1. **Carry-overs first** (`aiRender.ts` image, `tryOn.ts` comment, `tryOn.test.ts` assertion) with their tests.
2. **`useTryOn.ts`**
   - `useTryOnCharacters(client?: AiRenderClient)` → `{ status: "loading" | "failed" | "loaded"; list: AiCharacter[];
     retry }`. One `characters()` call per mount (AbortController aborted on unmount), none when `client` is undefined.
   - `useTryOn({ client, selection: TryOnSelection | null, load: AiLoad, onSpent, onBusy })` returns `{ state,
     availability, redrawAvailability, image, slow, open, close, tapRender, tapRedraw, tapRetry, accept, decline,
     retryImage }`.
   - **State and dispatch (A26).** Keep `TryOnState` in `useState` plus a `stateRef`. `dispatch(event)` computes
     `next = tryOnReducer(stateRef.current, event)`, stores it in the ref and in state, then:
     - if `next.kind === "looking"` and `next.seq !== prev.seq` → `runLookup(next)`;
     - if `next.kind === "generating"` and `next !== prev` → `send(next)`.
     So `lookup` and `render` start in the dispatching call stack. There is no `useEffect` that calls `render`
     (also safe under React StrictMode double effects).
   - `runLookup(s)`: abort the previous lookup controller; `client.lookup(s.selection, signal)`; on success dispatch
     `LOOKUP_OK {seq: s.seq}`; on failure (not aborted) `LOOKUP_FAILED {seq, code}` (`AiSettingsError.code`, else
     `"internal"`). Abort on unmount (a free read).
   - `send(s)`: `fp = await renderFingerprint(s.intent)`; `key = opKeys.keyFor(fp)` (one `createRenderOpKeys()` per
     hook via `useState`); `client.render(s.intent, key)` **without a signal** (never abort a paid POST, A20). On
     success `settle(fp, "definitive")`, dispatch `RENDER_OK {seq: s.seq, result}`. On error `outcome =
     renderOutcome(e)`, `settle(fp, outcome)`, dispatch `RENDER_FAILED {seq, code, status, requestId, keyKept:
     outcome === "unknown"}` (non-`AiSettingsError` → code `"network"`, status 0). Always call `onSpent()` afterwards
     (credits `refresh`, as `OutfitsModal.tsx:181,190`). After unmount, dispatch is a no-op (mounted ref); the late
     seq is ignored by the reducer anyway.
   - Tap handlers read `loadNoticeAccepted()` at tap time and compute availability from the current state:
     `tapRender` → `aiRenderAvailability(load, ready.lookup, "render")`; `tapRedraw` → `(load, done|ready .lookup,
     "redraw")`; `tapRetry` → for `failed{phase:"render"}` `(load, back.lookup, intent.redraw ? "redraw" : "render")`.
     `accept()`: if `state.kind === "needs_notice" && state.notice` → `saveNoticeAccepted()`; then `ACCEPT_NOTICE`.
   - `open()` dispatches `OPEN {selection}` (no-op when `selection` is null). One effect keyed on the selection key
     (`characterId + sorted itemIds`): when the panel is open (state not `idle`, not `generating`) and the selection
     differs from the state's, dispatch `OPEN` (a re-lookup; the reducer cannot reach `generating` from it).
   - `availability` (for the main button in `ready`) and `redrawAvailability` (in `done`) are derived each render.
   - **Image (A11).** `shownId` = `done.renderId`, or `previous?.renderId` in `needs_notice` / `generating` /
     `failed{render}`, else null. An effect keyed on `[shownId, imageAttempt]` calls `client.image(id, signal)`,
     `URL.createObjectURL(blob)`, and revokes the previous URL on change and on unmount; abort on change. States:
     `none | loading | ready{url} | failed`. A 404 (`ApiError.status === 404`) on a `done{source:"lookup"}` dispatches
     `OPEN` again (A18). `retryImage()` bumps `imageAttempt`.
   - **Slow note.** Effect keyed on the generating seq: `setTimeout(TRYON_SLOW_MS = 120_000)` → `slow = true`; cleared
     on leave. Exported constant for the test.
   - **Busy.** Effect keyed on `state.kind === "generating"`: `onBusy(1)` and cleanup `onBusy(-1)` (covers unmount).
   - The file must not contain `fetch(` (also not `refetch(`), `/ai/render` or `/renders/` (boundary test).
3. **`TryOnPanel.tsx`** — props `{ client, pieces: Item[], characterId: string | null, characterName: string, load,
   onSpent, onCreditsRetry, onBusy }`. `selection` = `{ itemIds: pieces.map(id), characterId }` memoised by key, or
   null. Root `<div className="outfit-render">`. By state:
   - `idle`: `Btn` secondary `TRYON_COPY.open`, `aria-expanded={false}`, disabled when `characterId` is null.
   - any other state: a small "Thu gọn" link button (`CLOSE`, allowed during generating).
   - `looking`, or `ready` with `checking`/`loading`: disabled button `TRYON_COPY.checking`.
   - `ready` + `ready` availability: `Btn` primary `TRYON_COPY.withCost(cost)` → `tapRender`.
   - `ready` + blocked availability, or `blocked` state: disabled `TRYON_COPY.open` (A14: visible, not hidden) plus a
     `role="alert"` note: `ai_off` → `blocked.aiOff`; `cap_off` → `CREDITS_COPY.states.capOff`; `welcome_pending` →
     `CREDITS_COPY.states.welcomePending`; `out_of_credit` → `blocked.short(total, cost)` when credits are loaded,
     `total > 0` and the cost is known (ready lookup), else `CREDITS_COPY.states.outOfCredit`; `not_configured` →
     `blocked.notConfigured`; `nothing_to_draw` → `blocked.nothingToDraw` (no button).
   - `ready` + `load_error`: `TRYON_COPY.creditsFailed` + link button `TRYON_COPY.retry` → `onCreditsRetry`.
   - `needs_notice`: a `<div className="outfit-render-notice" role="dialog" aria-labelledby>`; when `notice` →
     title `notice.title` and body `notice.body` (verbatim); when `intent.redraw` → `redraw.confirm(cost)`. Buttons,
     primary first: `notice ? notice.accept(cost) : redraw.label(cost)` → `accept`; secondary `notice ? notice.later :
     redraw.cancel` → `decline`. Old picture shown when `previous`.
   - `generating`: frame with the previous picture dimmed (`outfit-render-frame--stale`) or a 2:3 skeleton;
     `<p role="status" aria-busy="true">` `generating`, plus `slow` when set. Main button not rendered.
   - `done`: frame with the picture; `cached` note when `source === "lookup"` or `cached`; `stale` hint when `stale`;
     `Btn` secondary `redraw.label(cost)` → `tapRedraw` only when `redrawAvailability.kind === "ready"`.
   - `failed{lookup}`: `lookupFailed` + `retry` → `tapRetry`.
   - `failed{render}`: `<p className="outfit-render-error">` `failed` + `aiErrorMessage(code, requestId)`, then
     `keyKept ? retryFree : noCharge`; `Btn` `retry` → `tapRetry`.
   - Not-shown line (`notShown(names)`) under the button in `ready` and under the picture in `done`; ids resolved
     against `pieces` (`item.name || item.category`, like `PieceButton`), unknown ids skipped.
   - Image frame: `<div className="outfit-render-frame">` holding `<img alt={image.alt(characterName)}
     width={1024} height={1536} decoding="async">` when ready, a skeleton when loading, `image.failed` + `retry`
     button when failed.
   - No Vietnamese literal in the file; no `fetch(`.
4. **`TRYON_COPY`** in `copy.ts` (exact strings; the tests pin them):
   - `open: "Xem trên nhân vật"`, `withCost: (n) => \`Xem trên nhân vật ${CREDITS_COPY.cost(n)}\``,
     `checking: "Đang kiểm tra…"`, `collapse: "Thu gọn"`, `retry: "Thử lại"`.
   - `picker: { legend: "Chọn nhân vật", none: "Nhân vật chưa sẵn sàng.", failed: "Chưa tải được danh sách nhân vật." }`.
   - `notice: { title: "Trước khi vẽ", body: <D59 (7) text exactly, including the straight inner quotes around
     Xem trên nhân vật; write it as a single-quoted string>, accept: (n) => \`Đồng ý và vẽ ${CREDITS_COPY.cost(n)}\`,
     later: "Để sau" }`.
   - `redraw: { label: (n) => \`Vẽ lại ${CREDITS_COPY.cost(n)}\`, confirm: (n) => \`Vẽ lại sẽ tốn ${n} credit và thay
     ảnh hiện tại.\`, cancel: "Huỷ" }`.
   - `generating: "Đang vẽ… thường mất khoảng 1–2 phút. Bạn có thể đóng cửa sổ này."`,
     `slow: "Lâu hơn dự kiến, bạn chờ thêm chút nhé."`.
   - `failed: "Chưa vẽ được lần này."`, `noCharge: "Bạn không bị trừ credit."`,
     `retryFree: "Thử lại sẽ không bị trừ credit lần nữa."`, `lookupFailed: "Chưa kiểm tra được chi phí."`,
     `creditsFailed: "Chưa tải được số credit."`.
   - `cached: \`Ảnh đã vẽ trước đó ${CREDITS_COPY.cost(0)}\``, `stale: "Ảnh vẽ theo phiên bản cũ của nhân vật."` (A6).
   - `notShown: (names: string[]) => \`Không hiển thị: ${names.join(", ")}.\``.
   - `blocked: { aiOff: "Tính năng này chưa sẵn sàng.", notConfigured: "Nhân vật chưa sẵn sàng, thử lại sau.",
     nothingToDraw: "Bộ đồ này chưa có ảnh để vẽ.", short: (total, cost) => \`Còn ${total} credit, chưa đủ ${cost}
     credit để vẽ.\` }`.
   - `image: { alt: (name) => \`${name} mặc bộ đồ\`, failed: "Không tải được ảnh." }`.
5. **CSS** (`src/index.css` after line 3158; tokens `--surface`, `--surface-2`, `--border`, `--muted`, `--text`,
   `--danger`, `--green-ink` only; dark mode follows from the `.dark` tokens):
   - `.outfit-render` flex column, gap 8px; `.outfit-render .btn { min-height: 44px }` (`.btn` is 39px,
     `index.css:1445`).
   - `.outfit-render-actions` flex, `flex-wrap: wrap`, gap 8px.
   - `.outfit-render-frame` `width: 100%`, `max-width: 360px`, `aspect-ratio: 2 / 3`, `border-radius: 14px`,
     `border: 1px solid var(--border)`, `background: var(--surface-2)`, `overflow: hidden`, `display: grid`,
     `place-items: center`; `img` `width/height: 100%`, `object-fit: contain`.
   - `.outfit-render-frame--stale { opacity: 0.55 }`; `.outfit-render-skeleton` uses `animation: pulse 1.5s infinite`
     (existing keyframes, `index.css:1119`), turned off under `prefers-reduced-motion: reduce`.
   - `.outfit-render-notice` `border`, `background: var(--surface)`, padding 12px, radius 14px, `max-height: 60vh`,
     `overflow-y: auto`; at `max-width: 420px` its buttons are full width, stacked, primary first.
   - `.outfit-render-note` muted 12.5px (like `.outfit-ai-note`), `overflow-wrap: anywhere`;
     `.outfit-render-error` `color: var(--danger)`.
   - Picker: reuse `.outfit-occasion` / `.outfit-occasion-chip` (44px chips, wrap); add only `.outfit-character
     :disabled` dimming if needed.
6. **`OutfitsModal.tsx`**: add the optional prop; `useTryOnCharacters(ai?.render)`; `useState(loadCharacter)` for the
   stored id; `characterId = status === "loaded" ? pickCharacter(stored, list) : null`; `busy` counter state with
   `onBusy = useCallback((d) => setBusy((b) => b + d), [])`. Picker `<fieldset className="outfit-occasion
   outfit-character" disabled={busy > 0}>` with radios over `offeredCharacters(list)` and labels from
   `characterLabel`, shown when `ai?.render && outfits.length > 0` and at least one character is offered; on change
   `saveCharacter(id)` then `setStored(id)`. Notes for none / failed (+ retry) from `TRYON_COPY.picker`. Then
   `{ai?.render && <TryOnPanel … pieces={o.pieces} />}` in both card maps, passing `load`, `refresh` (as `onSpent`),
   `retryLoad` (as `onCreditsRetry`). The existing AI-suggest flow, its `abortRef` and its tests stay untouched.
7. **`App.tsx`** wiring; run the checks; run the one-off Playwright check (A33).

Rules:
- **R1**: components and the hook use only the injected `AiRenderClient` (A3); no `fetch(`; the boundary test is the
  guard.
- **R3**: no secret; the bearer comes from `createAuthedFetch` in App's client.
- **R4/D48**: the picture is fetched with the bearer as a blob URL, never a public URL.
- **R5**: nothing derived is stored; only the notice flag, character id and op keys (hashes) in localStorage.
- **R6**: all new copy in `TRYON_COPY`; character names from `src/constants/characters.ts`; credit/error copy reused
  from `src/features/settings/copy.ts` as `OutfitsModal.tsx:22-23` already does.
- **R7**: only the files above. **R8**: component tests for every state; the pure modules already have unit tests.
- **R9**: 44px targets, wrap at 390px, bounded 2:3 frame, tokens only, reduced motion respected; Playwright check.
- **R2** does not apply.

## Specialist input used
- ux-architect (reused from F-711.6; A1–A23 override it):
  - Adopted: §1 action at the bottom of each card on both card types, result expanded in the card, no new modal;
    §2 cost in the label, "Đang kiểm tra…", never a guessed 13, redraw as a separate control with a one-line confirm;
    §3 one picker at modal level with fieldset/legend and 44px chips; §4 inline notice with "Đồng ý và vẽ · 13 credit"
    / "Để sau"; §5 state layouts (skeleton 2:3, `role="status"`, slow note after ~2 min, no fake progress, no
    auto-retry, old picture dimmed until the new one arrives); §7 R9 layout and tokens; §8 most copy; §9 test list;
    the hotspot advice (own component and hook, no abort of a paid POST).
  - Adjusted: §5 failed copy says "Bạn không bị trừ credit." after a definitive answer instead of "đã được hoàn lại",
    because a 4xx was never charged and only refunded errors are definitive (A7); after an unknown outcome it says the
    retry is free (A21). §5 stale copy follows A6 ("phiên bản cũ của nhân vật"), not "nhân vật khác". §3 names only,
    no thumbnails (A5). §6 not-shown list comes from the server's `notShown`, not a client selection (F-711.6 plan).
  - Rejected: per-account notice key (A1).
- frontend-developer (reused from F-711.6):
  - Adopted: §2 bearer fetch to a blob URL, revoke on unmount/replace, skeleton and image retry that costs nothing,
    real alt text and a sized box; §3 tap-only transitions, POST from one place, no abort on selection change, refresh
    credits after any POST; §4 key handling through `renderOpKeys` (already merged); §7 component test list; §8 R6
    note that image codes are not AI errors (done by the `image()` carry-over).
  - Adjusted: §3 the POST fires from the dispatch wrapper rather than an effect (A26).
  - Already settled: §6 cutover test (A8), §1 data client (F-711.6.1).

## Assumptions
A1–A24 are binding. New, non-blocking:

- **A25. Characters load on modal mount.** `GET /api/characters` runs once when the modal mounts with `ai.render`.
  It is read-only, free, and carries no item id, photo or user data, like the credits GET that already runs on mount
  (`OutfitsModal.tsx:113`). It is needed to show the picker at the top (A5). AC 1 "viewing an outfit alone sends
  nothing" is read as: no `lookup`, `render` or `image` request and nothing carrying the outfit. The test asserts
  exactly that. Alternative if Ming reads AC 1 literally: load characters on the first panel open (the picker then
  appears after the first tap).
- **A26. POST from the dispatch wrapper.** `useTryOn` runs the pure reducer synchronously in `dispatch` and starts
  `render` only when the next state is a new `generating`. Combined with the reducer guarantee (tested in F-711.6.2),
  a POST can only follow `TAP_RENDER`, `TAP_REDRAW`, `TAP_RETRY` or `ACCEPT_NOTICE`. No effect calls `render`.
- **A27. Two taps for a paid render.** "Xem trên nhân vật" opens the panel and runs the free lookup (A13). The paid
  send needs a second tap on "Xem trên nhân vật · {cost} credit" (or "Đồng ý và vẽ" on the first time). A cached
  outfit shows its picture after the first tap at 0 credit (A18).
- **A28. Failed-render copy.** Definitive (`keyKept: false`) → "Bạn không bị trừ credit." (true for refunded and
  never-charged answers). Unknown (`keyKept: true`) → "Thử lại sẽ không bị trừ credit lần nữa." (same key, A21).
  The server error detail comes from `aiErrorMessage(code, requestId)`. The render-specific `not_configured` uses
  `TRYON_COPY.blocked.notConfigured`, because `AI_ERRORS.not_configured` talks about API keys.
- **A29. No character available.** While characters load, panel toggles are disabled. With none offered (none ready
  or the load failed), the modal shows one note under the picker area (failed: with "Thử lại"), and the toggles stay
  disabled. There is no per-card note.
- **A30. Redraw button visibility.** In `done`, "Vẽ lại · {cost} credit" shows only when the redraw availability is
  `ready`. When AI is off, at the cap or short of credits, a cached picture is still shown (free) with no redraw
  button; the stale hint stays.
- **A31. `TAP_RETRY` with a `free` availability.** The F-711.6.2 review noted that this leaves `failed` unchanged.
  It cannot occur from the UI: a render retry reads `back.lookup`, whose `cost` is > 0 for a normal render
  (`ready` is only reached with cost > 0, `tryOn.ts:229-241`) and `"redraw"` never yields `free`. No reducer change.
- **A32. Hotspots.** `OutfitsModal.tsx`, `App.tsx` and `src/index.css` are shared files. No other ticket is
  `IN_PROGRESS`, `REVIEW` or `DONE` on the board (`work/backlog.md`: only F-711.6.3 is active), so no rebase is
  expected.
- **A33. R9 check.** jsdom cannot see CSS. The implementer runs a one-off Playwright check at 390×844 and 1280×800,
  light and dark, with route mocks for `/healthz`, `/api/items`, `/api/ai/credits`, `/api/characters`,
  `/api/ai/render` (GET 13, GET 0 + renderId, POST delayed then 200) and `/api/renders/:id` (a 1024×1536 image),
  following the F-704.5 pattern (`work/tickets/F-704.5/impl-log.md:24-26`). Script and screenshots stay in the
  scratchpad; results go into impl-log.
- **A34. Size.** About 1,050 changed lines: production ~520 (useTryOn ~180, TryOnPanel ~180, OutfitsModal +55,
  copy +50, CSS ~80, App +6, aiRender/tryOn carry-overs ~15) and tests ~530. This is above the ~900 Ming approved for
  this slice in the split, by about 15%, mostly tests. Redraw and stale account for about 150 lines; moving them to
  F-711.6.4 would cost a full extra cycle and re-open the same files, so no split is proposed (see below).

## Blocking questions
None.

## Split proposal
None. The ticket allows moving redraw and stale to F-711.6.4 if over budget; the estimate (A34) is close to the
approved ~900, and redraw/stale reuse the same reducer paths, frame and tests, so splitting would save little.
Fallback for the orchestrator: if the implementer's diff passes ~1,300 lines, cut at redraw and stale (the
`tapRedraw` handler, the redraw confirm branch of the notice block, the stale hint, and their four tests) into
F-711.6.4 and keep everything else in this slice.
