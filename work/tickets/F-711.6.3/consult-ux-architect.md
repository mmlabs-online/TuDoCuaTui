> Orchestrator note (2026-12-13): F-711.6.3 is a split of F-711.6. This consult was written for F-711.6 and is reused verbatim. The plan defaults A1–A16 (work/tickets/F-711.6/plan.md) and A17–A23 (work/tickets/F-711.6.2/plan.md) are approved and override it where they differ.

# Consult: ux-architect (F-711.6)

## Findings

Everything below is from the worktree /home/user/TuDoCuaTui-f7116. I did not read the other checkout.

**Existing code to extend**
- `src/features/outfits/OutfitsModal.tsx` is the F-707.4 screen. It is one modal. AI suggestions render as `.outfit-card` sections with chip `.outfit-chip--ai`, a `.outfit-reason`, and a `.outfit-pieces` grid of `PieceButton`.
- The state for AI suggestions is `aiOn`, `aiOutcome`, `aiStale` and `aiLoading`. Calls fire only from an explicit tap through the `aiRequest` state, and the stale case already shows a "tap to re-run" button. The same tap-only pattern fits R1 and the first acceptance criterion.
- The `ai` prop carries only `credits` and `outfits`. F-711.6 needs a new `tryOn` client injected the same way, through `WardrobeRepo` / `src/data`, with a stub in tests.
- Gating and cost already exist. `aiAvailability(load, true, action)` from `src/features/items/aiFill.ts` returns these kinds: loading, load_error, misconfigured, cap_off, welcome_pending, out_of_credit, no_photo and ready. `ready` carries `cost` and `total`.
- `AiAction` is currently `"photo_fill" | "suggest"`. A `"render"` action is needed so the cost comes from the server price table (13). Do not hardcode 13 in the UI. A test can pin it against a stubbed price.
- `AiStateNote` in `src/features/settings/` is the one presenter for the blocked states. It maps `cap_off`, `welcome_pending` and `out_of_credit` to `CREDITS_COPY.states.*`. It also shows `balance · disclosure`, but the disclosure is the photo-fill wording ("Ảnh sẽ được gửi tới {provider} để AI phân tích") and names the text provider. For the render, pass `disclosure` as a render-specific line naming OpenAI (the prop exists for exactly this). Do not reuse `EDITOR_COPY.ai.disclosure`.
- Credit copy: `CREDITS_COPY.cost(n)` gives "· 13 credit", and `balance(total)` gives "Còn N credit". The word used is "credit", not "tín dụng", although D59's notice text says "tín dụng". See Open questions.
- There is no existing accept-once notice for photo fill. It uses only an inline disclosure line, so the accept-once notice is new UI.
- Tokens are in `src/index.css`. Two `:root` and `.dark` blocks exist, and the later one (about line 1359) wins. Use `--surface`, `--surface-2`, `--border`, `--muted`, `--text`, `--danger`, `--soft` and `--green-ink`. Use `--green-ink` for accents, as `.outfit-chip--ai` and the occasion chips do. Dark mode is the `.dark` class, with no media query. Touch targets are 44px (`.outfit-ai-toggle`, `.outfit-occasion-chip`). Do not add new colors.

**D59 points that drive the UI**
- Point 7: the notice is shown once, before the user's first render. It is separate from the photo-fill notice, names OpenAI and the render flow, and includes the faces sentence and the 13-credit price. No training or retention sentence is allowed until Ming verifies the terms.
- Point 8: at most 4 garment photos per render, taken from the main pieces, outer and shoes. Accessories are left out and listed as not shown.
- Point 9: two app-wide characters, saved per device. No user photo is ever offered as a character.
- Point 4: a cache hit costs 0. A style-version or character change does not auto-redraw. A new render is drawn only on tap.
- Point 6: one call per tap, with no auto-retry. The same idempotency key replays the stored result on reconnect.
- Point 5: the cost is 13 for a draw or a redraw.

## Recommendations

**1. Where the action sits**
- Put a secondary-weight button "Xem trên nhân vật" at the bottom of each suggested outfit card, under `.outfit-pieces`.
- Show it on both rule-based and AI cards. The ticket says "a suggested outfit", and the render needs no AI suggestion.
- Opening the card must send nothing. The button is the only trigger (criterion 1).
- Do not add a new modal for the preview. Expand the result inside the card. At 390px the card is full width, and the render is a 2:3 image (1024×1536) with `max-height` and `object-fit: contain` on `--surface-2`.
- A card shows one render at a time. Collapsing the result keeps the render in the cache, so reopening costs 0.

**2. Cost before the tap**
- Put the cost inside the button label, matching how the screen already does it: "Xem trên nhân vật · 13 credit".
- If a render for this outfit exists (cache hit), show "Xem trên nhân vật · 0 credit". Better is "Xem lại (miễn phí)", which makes clear that no OpenAI call is made.
- The cache key is the sorted garment photo ids, the character and the style version. The client cannot compute the server's key, so there are two options:
  - (a) Ask the server for a cost preview or lookup, as an idempotent read, before the tap.
  - (b) Have the suggestion payload carry a `cached` flag.
  Either way the server stays the source of truth (criterion 2: "matches the server").
- Show "Đang kiểm tra…" on the label, disabled, while the lookup runs. Never show 13 as a guess.
- Hold back any wording about the cost until the lookup answers.
- Redraw is a separate, explicit control that appears only when a render is displayed: "Vẽ lại · 13 credit". Show a one-line confirmation, "Vẽ lại sẽ tốn 13 credit và thay ảnh hiện tại.", only if the old image would be replaced. Do not auto-redraw on a character change. After a character change, show the existing render as stale (see states) and offer "Vẽ với {nhân vật} · 13 credit".

**3. Character picker**
- Use a 2-option radio group styled like `.outfit-occasion-chip`, but with a small portrait thumbnail (about 48px) and the name. Make each chip at least 44px tall and put it above the action button inside the render panel (not in every card), or once at the top of the modal under the occasion filter.
- The recommended placement is once at the top of the modal, shown only when the AI render is available, so one choice applies to all cards.
- Persist the choice in `localStorage`, per device, using the same pattern as `weatherPlace.ts` (`loadWeatherPlace` / `saveWeatherPlace`). Add a `characterChoice.ts` with a tested validator that falls back to the first character on an unknown id.
- Use `fieldset` and `legend` for a11y.
- No upload option, per D59 point 9.

**4. One-time notice flow**
- When the user taps "Xem trên nhân vật" and has not accepted, open the notice instead of sending. The notice is a small modal or inline sheet in the card, with the D59 point 7 text verbatim, the button "Đồng ý và vẽ · 13 credit", and a secondary "Để sau". Accepting stores the flag and then sends the render, so acceptance is the explicit tap.
- Dismissing sends nothing.
- Where the flag lives is the critical question. A per-device `localStorage` flag needs no server change and stays out of the High path, but it re-asks on a new device. The ticket says a server flag means a High path and a re-gate at PLAN. Recommendation: use a per-account local key (`render-notice:{accountId}`) and note the limitation as a known follow-up. Surface this to Ming (see Open questions).
- Keep the wording in `copy.ts` exactly as D59 point 7. Changing a word means changing the decision. Add no retention or training sentence.
- Test that the notice names "OpenAI" (criterion 3), that it shows once, and that nothing is sent before acceptance.

**5. Layout per state** (all in a render panel inside the card, below the pieces)
- **Idle:** the character picker (if at modal level, nothing extra), the cost button, and a small "not shown" line if any.
- **Generating:** disable the button and show a skeleton frame in the same 2:3 aspect ratio, so the layout does not jump. Add a spinner and the text "Đang vẽ… thường mất khoảng 1–2 phút. Bạn có thể đóng cửa sổ này." Use `role="status"` and `aria-busy`. Keep the tab usable, and keep the request alive when the user collapses the card.
  - Do not use a fake progress bar. After about 2 minutes show "Lâu hơn dự kiến, vui lòng chờ thêm." and still do not auto-retry.
  - Closing the modal while a render is running should not abort the server call, because the credit is spent. On reopen with the same idempotency key, replay it.
  - Keep the idempotency key per (outfit key, character) in memory and reuse it on a reconnect. Generate a new one only on a new explicit tap that is a redraw.
- **Failed:** show a `--danger` text line "Chưa vẽ được. Credit đã được hoàn lại." plus a "Thử lại" button. This is manual only. The retry button reuses the same key if the failure was a network drop, and a new key after a server-reported failure. Do not retry automatically. Only say "đã được hoàn lại" if the server confirms a refund (D59 point 6). Otherwise use a neutral line.
- **Out of credits:** replace the button with the `AiStateNote`-style blocked text (`CREDITS_COPY.states.outOfCredit`). If the balance is above 0 but under 13, use a render-specific line: "Còn {n} credit, chưa đủ 13 credit để vẽ." The button is disabled, with no request.
- **Waiting for welcome approval:** `CREDITS_COPY.states.welcomePending`. Disable the action.
- **AI off or at cap:** `capOff`, or `misconfigured` when the shared key is unset (which is the case until Ming completes the preconditions). Keep the button disabled and say why. Do not hide it, so the user knows the feature exists. For `misconfigured` before preconditions, show "Tính năng này chưa sẵn sàng."
- **Stale render:** the stale case is a render drawn with a different character or style version. Show the old image dimmed at about 0.55 opacity, like `.outfit-list--loading`. Add a note "Ảnh này vẽ bằng nhân vật khác." and a button "Vẽ lại với {tên nhân vật} · 13 credit". Do not replace the image until the new one arrives. A garment removal or photo change makes a different cache key, so it starts from a new idle state.
- **Load error (credit lookup failed):** reuse `AiStateNote` with its retry link.

**6. "Not shown" list**
- Show it under the render once the outfit has accessories or more than 4 photos: "Không hiển thị: {tên các món}." Use plain text with a muted 12.5px style, like `.outfit-ai-note`.
- List by item name, falling back to the category, as `PieceButton` does.
- Show it before the tap too, in the idle state, so the user knows before paying: "Ảnh sẽ vẽ 4 món; {x} không hiển thị."
- The selection logic (4-photo cap and order: main, outer, shoes) must match the server. Put it in one tested pure function, and ask which side is the source of truth (see Open questions).
- A piece with no photo cannot be sent. List it as not shown too.

**7. 390px and dark mode (R9)**
- Single column. Stack the button, the redraw button and the picker, each with a minimum 44px height, and use `flex-wrap` so the buttons wrap.
- The render image has `width: 100%`, `max-width: 360px`, `aspect-ratio: 2/3`, `border-radius: 14px` and `border: 1px solid var(--border)`.
- Use `overflow-wrap: anywhere` for long item names, as in `.outfit-reason`.
- The notice should scroll inside the modal. Keep its buttons stacked full-width at 390px, with the primary first.
- Dark mode: tokens only (`--surface-2`, `--muted`, `--danger`, `--green-ink`). The rendered image is a dark-background or transparent image on a light card, so give it an opaque `--surface-2` frame so it never disappears on either theme. Check the skeleton contrast in both themes.
- Respect `prefers-reduced-motion` for the skeleton and spinner, as `.outfit-list` does.
- New CSS classes follow the `outfit-*` naming (for example `outfit-render`, `outfit-render-frame`, `outfit-character`).

**8. Vietnamese copy suggestions** (all in `src/features/outfits/copy.ts` or a new feature copy module, per R6)
- Action: "Xem trên nhân vật"; with cost: "Xem trên nhân vật · 13 credit"; cached: "Xem lại · 0 credit".
- Redraw: "Vẽ lại · 13 credit".
- Picker legend: "Chọn nhân vật"; the two names come from a constants file.
- Notice title: "Trước khi vẽ"; the body is D59 point 7 verbatim; buttons "Đồng ý và vẽ" and "Để sau".
- Generating: "Đang vẽ nhân vật mặc bộ đồ… thường mất 1–2 phút."
- Slow: "Lâu hơn dự kiến, bạn chờ thêm chút nhé."
- Failed: "Chưa vẽ được lần này." with a refund line only when confirmed, and the button "Thử lại".
- Insufficient: "Còn {n} credit, chưa đủ 13 credit để vẽ."
- Stale: "Ảnh này vẽ bằng nhân vật khác. Bấm để vẽ lại với {tên}."
- Not shown: "Không hiển thị: {danh sách}."
- Error codes from the server should map through the existing `AI_ERRORS` table, with new entries for render-specific codes.

**9. Tests (R8 and the ticket's test plan)**
- Component tests per state, with a stub `tryOn` client.
- A test that mounting and viewing an outfit sends zero requests.
- A test that the cost label shows 13 and 0 as the stub says.
- A test for notice acceptance (once, names OpenAI, no request before acceptance).
- Unit tests for the picker persistence and the garment selection.

## Risks

- **Notice persistence.** A device-local flag differs from D59's "a user's first render". A server flag is a High path (re-gate at PLAN).
- **Cost accuracy.** If the cached state is guessed on the client, the shown cost can disagree with the charge (criterion 2). A client-side guess of the cache key would drift from the server's rules in D59 point 4 (photo ids, style version).
- **Long wait.** Renders take up to about 2 minutes. Closing the modal, a reconnect, or a double tap can cause a double charge unless the idempotency key is kept per outfit and character and the button is disabled while generating. D59 point 6 gives server-side dedupe, but the client must still send the same key.
- **Credit/refund wording.** Claiming a refund that the server did not confirm is misleading (D59 point 6: the estimate stays in the meter).
- **Feature appears live before it is.** The OpenAI key is unset until Ming completes the D59 point 2 preconditions, so the real state for now is `misconfigured`. The UI must handle it gracefully and not look broken.
- **Faces.** The notice must state that people or faces in photos are sent. Do not shorten or paraphrase it. Any softening or added retention claim contradicts D59.
- **Hotspot.** `OutfitsModal.tsx` is already about 380 lines with a dense state machine. Adding the render flow inline raises the risk of regressions in F-707.4. Put the render panel in its own component and hook, such as `OutfitRenderPanel.tsx` and `useOutfitRender.ts`, and keep the modal changes small. A mid-render modal close could abort the in-flight call if the existing `abortRef` unmount cleanup is copied, so do not copy it for renders.
- **Image weight.** A 1024×1536 image on mobile should be loaded lazily, only after the tap, and shown through a signed or authenticated route in line with D48 (no server re-encode).

## Open questions

1. Where does the notice acceptance live: per device, per account in `localStorage`, or on the server (which makes this ticket High)? I recommend local, and recording the re-ask on a new device as acceptable.
2. How does the client learn the cost state (13 or 0)? Is there a server preview/lookup endpoint from F-711.2 to F-711.5, or does the suggestion payload carry a cached flag? If neither exists, a lookup is needed. That is not in scope for this ticket (server changes are out of scope), so confirm what F-711.5 exposes.
3. Does the server return which items are left out and why, or must the client compute the 4-photo selection? One source of truth is needed.
4. Character names, thumbnails and ids: who provides the two characters and their preview images (the owner creates them once, D59 point 9), and are they served from the app or the API?
5. Credit vs "tín dụng": D59's notice says "13 tín dụng", while the UI elsewhere says "credit". Use D59's text verbatim in the notice and "credit" elsewhere, or align? This needs Ming's call, since the notice text is in a decision.
6. Is the image shown at a fixed size inside the card or in a full-screen viewer with a download or save option? The ticket says nothing about save or share, so I assumed neither (R7).
7. After a user dismisses the notice with "Để sau", should the button show the notice again on the next tap? I assumed yes, until accepted.
8. Should the preview be available for rule-based suggestions (no AI toggle), or only when AI suggestions are on? I assumed both, since the ticket says "a suggested outfit".

Files referenced:
- /home/user/TuDoCuaTui-f7116/work/tickets/F-711.6/ticket.md
- /home/user/TuDoCuaTui-f7116/work/decisions.md (D59 at line 68)
- /home/user/TuDoCuaTui-f7116/src/features/outfits/OutfitsModal.tsx
- /home/user/TuDoCuaTui-f7116/src/features/outfits/copy.ts
- /home/user/TuDoCuaTui-f7116/src/features/settings/AiStateNote.tsx
- /home/user/TuDoCuaTui-f7116/src/features/settings/copy.ts
- /home/user/TuDoCuaTui-f7116/src/features/items/aiFill.ts
- /home/user/TuDoCuaTui-f7116/src/index.css (outfit styles about lines 2980 to 3158)
