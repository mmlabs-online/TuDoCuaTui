Status: READY

# Plan: F-1201.2, AI settings screen (admin section for prices, cap and try-on switch)

## Scope summary
`docs/feature-list.md` E12, F-1201.2 (line 519):
> **F-1201.2 Settings screen:** a section on the existing admin screen for prices, cap and the try-on switch, next to the existing spend view, with a confirmation that shows old and new values. Vietnamese copy in one place (R6), 390px and dark mode (R9).

F-1201 AC (lines 522-529) that touch the screen:
> - The cap cannot be set above the hard ceiling (OQ-25) or below 0. Lowering it below this month's spend turns AI off at once; nothing is refunded.
> - Prices are whole numbers within bounds fixed in the plan (for example 0 to 100); a price of 0 needs an extra confirmation, because the cap is then the only limit.

Decisions (`work/decisions.md` D61, "Ming confirmed the proposed default of every E12 open question"):
> OQ-25: the owner may set any value from $0 to a hard ceiling of $20 [...]
> OQ-28: existing renders stay viewable at 0 credits, only new draws are blocked, and the switch covers try-on only.
> OQ-35: no notice beyond the cost already shown before every tap (F-711.6), and no price above 100 credits without a new decision.
> OQ-36: [...] raising the spend cap stay owner-only; every other admin action is open to admins.

Ticket (client only, no server changes): view and change prices, cap and switch through `src/data/`; confirmation old -> new, extra confirmation for price 0; cap raise hidden or disabled for a non-owner admin; Vietnamese copy in one place; 390px and dark mode; server errors (validation, 403) shown in Vietnamese without losing input.

**Depends on** F-1201.1 slice b (`GET`/`PUT /api/admin/ai-config`, contract fixed in `/home/user/TuDoCuaTui-b-F-1201.1/work/tickets/F-1201.1/plan.md` `## API contract`) and F-1200 (`useAdminRole`, `AdminModal` `isOwner` prop, `copy.ts` eyebrowAdmin). Implementation starts after both are merged (rebase first).

## Acceptance criteria -> verification
| # | Criterion | How the reviewer verifies it |
|---|---|---|
| 1 | Admin can view and change prices, cap and switch through `src/data/`, never direct fetch (R1) | `src/data/aiAdmin.test.ts` › "getAiConfig parses AiConfigView" / "putAiConfig sends the exact body to PUT /admin/ai-config"; `src/features/admin/AiConfigSection.test.tsx` › "loads the values into the fields" and "save calls client.putAiConfig with prices, cap in micro-USD and the switch"; `rg "fetch\(" src/features/admin` shows no new hit |
| 2 | Confirmation shows old -> new; a price of 0 needs an extra confirmation | `AiConfigSection.test.tsx` › "Save opens a confirmation listing only changed fields as old -> new; Cancel sends nothing and keeps the input" and "a price set to 0 opens a second confirmation after the first; cancelling it sends nothing; confirming both sends"; `aiConfig.test.ts` › "diffConfig" |
| 3 | Raising the cap is hidden or disabled for a non-owner admin | `AiConfigSection.test.tsx` › "canRaiseCap false: cap input max is the current cap, a higher value shows the owner-only message and Save is disabled; a lower value saves"; "canRaiseCap true: raising up to the ceiling is allowed" |
| 4 | Vietnamese copy in one place (R6); 390px and dark mode (R9) | `copy.test.ts` (existing, extended) › "aiConfig copy has no empty strings and every invalid_input field/reason has a message"; static: no Vietnamese string literal in `AiConfigSection.tsx`; manual: section at 390px and dark mode (new CSS uses `var(--…)` tokens only, `min-height: 44px` targets, no fixed widths) |
| 5 | Server errors (validation, 403) shown in Vietnamese without losing input | `AiConfigSection.test.tsx` › "400 invalid_input (field prices.suggest, reason priceInvalid) shows the field message, keeps every typed value" and "403 forbidden on save shows the owner-only message, keeps the input, reloads canRaiseCap"; `aiAdmin.test.ts` › "AiAdminError carries field and reason from a 400 body" |

## Ming verification after merge
- After F-1201.1b is deployed and the migration applied: sign in as the owner, open "Quản trị AI", change a price, confirm the old -> new dialog, then check `GET /api/ai/credits` costs follow within ~10 s; set a price to 0 and see the second confirmation.
- With a non-owner admin account (Identity role from F-1200 step M-70): the cap cannot be raised, can be lowered.
- Screen at 390px and dark mode on a real phone (R9).

## Files to create / modify
| File | Change | Required because | High path? |
|---|---|---|---|
| `src/data/aiAdmin.ts` (types 32-83, `call` 109-144, return object 155-239) | Add `AiConfigView`, `AiConfigInput`; `AiAdminError` gains optional `field?`, `reason?` (read from `error.field`/`error.reason` of a 400, strings only); `ADMIN_ERROR_CODES` unchanged (`forbidden`, `invalid_input` exist); client methods `getAiConfig()`, `putAiConfig(input)`; strict parser `toAiConfig` (ints, bool, string `updatedAt`, `canRaiseCap` bool) | AC1, AC5 | No |
| `src/data/aiAdmin.test.ts` | Parser, request body, error field/reason cases | AC1, AC5, R8 | No |
| `src/features/admin/aiConfig.ts` (new, pure) | `parsePriceInput`, `parseCapUsdInput` (dollars with up to 2 decimals, "." or ","), `usdToMicro`, `buildInput(draft, view)`, `diffConfig(view, input)` -> list of `{ field, from, to }`, `zeroPriceKinds(input)`, `capRaise(view, input)` | Pure logic first (R8) | No |
| `src/features/admin/aiConfig.test.ts` (new) | Unit tests incl. edge cases | AC2, AC3, R8 | No |
| `src/features/admin/AiConfigSection.tsx` (new) | Section `aria-labelledby="admin-ai-config-title"`: three price fields, cap field in dollars with ceiling hint, try-on checkbox, Save; first `Confirm` (old -> new), second `Confirm` when any price is 0; inline status; input kept on every error | AC1-AC5 | No |
| `src/features/admin/AiConfigSection.test.tsx` (new) | Component tests | AC1-AC5 | No |
| `src/features/admin/AdminModal.tsx` (lines 27-34) | Render `<AiConfigSection client={client} />` right after `<SpendSection>` (before Pending) | "next to the spend view" | No (hotspot) |
| `src/features/admin/AdminModal.test.tsx` (`fake`, lines 50-64) | Add `getAiConfig`/`putAiConfig` to the fake; one case: section present for owner and admin | Type, AC1 | No (hotspot) |
| `src/features/admin/copy.ts` (after `grants`, line 87; `ADMIN_ERRORS` 96-102) | Add `aiConfig` block (title, field labels, hints, confirm texts, zero-price confirm, statuses) and `AI_CONFIG_ERRORS` / `aiConfigErrorMessage(code, field, reason)` mapping `invalid_input` field/reason and `forbidden` (cap raise) to Vietnamese; global `ADMIN_ERRORS` untouched | R6, AC5 | No (hotspot) |
| `src/features/admin/copy.test.ts` | Cover the new block and every field/reason pair | R6 | No |
| `src/index.css` (after `.admin-hint`, line 3377) | `.admin-check` (flex row, `min-height: 44px`, gap, uses `var(--text)`/existing tokens) for the switch; everything else reuses `.admin-field`, `.admin-key-actions`, `.admin-hint`, `.admin-key-error` | R9 | No |
| Other test files that build an `AiAdminClient` literal | Only if typecheck flags them (grep found `AdminModal.test.tsx` only) | Type | No |

No file outside this list may be touched without recording why in `impl-log.md`.

## Data model / migration
None. Client only.

## API contract
None added here. The screen consumes the F-1201.1b contract:

| Method | Path | Request | Response | Codes | Permission |
|---|---|---|---|---|---|
| GET | `/api/admin/ai-config` | none | `AiConfigView` `{ prices: { photo_fill, suggest, outfit_render }, capMicroUsd, capCeilingMicroUsd, priceMax, tryOnEnabled, updatedAt, canRaiseCap }` | 200, 403, 503 | admin or owner |
| PUT | `/api/admin/ai-config` | exact `{ prices: { photo_fill, suggest, outfit_render }, capMicroUsd, tryOnEnabled }` | `AiConfigView` | 200, 400 `invalid_input` (`field`, `reason`), 403 `forbidden` (cap raise by a non-owner, or non-admin), 503 | admin or owner; cap raise owner only |

## Tests to write
| Test (file › name) | Covers |
|---|---|
| `src/data/aiAdmin.test.ts` › "getAiConfig returns the typed view; rejects a missing price, a string cap, a non-boolean tryOnEnabled or canRaiseCap" | AC1, R8 |
| `src/data/aiAdmin.test.ts` › "putAiConfig PUTs exactly {prices, capMicroUsd, tryOnEnabled} as JSON with no extra keys and returns the parsed view" | AC1 |
| `src/data/aiAdmin.test.ts` › "400 invalid_input keeps field and reason on AiAdminError; a non-string field is dropped; 403 gives code forbidden" | AC5 |
| `src/features/admin/aiConfig.test.ts` › "parsePriceInput: '0', '13', '100' ok; '', ' ', '-1', '101', '1.5', '1e1', '１３', '13a' null" | AC2, bounds (priceMax from view) |
| `src/features/admin/aiConfig.test.ts` › "parseCapUsdInput/usdToMicro: '0', '20', '12.5', '12,50', '0.01' ok with exact integer micro-USD (no float drift, e.g. 0.07); '', '-1', '20.01', '1.234', 'abc' null" | AC4 of F-1201 (0..ceiling) |
| `src/features/admin/aiConfig.test.ts` › "diffConfig lists only changed fields as {from,to}; no change returns []" | AC2 |
| `src/features/admin/aiConfig.test.ts` › "zeroPriceKinds lists each kind whose price is changed to 0; a price already 0 and unchanged is not listed" | AC2 |
| `src/features/admin/aiConfig.test.ts` › "capRaise true only when new cap > current cap" | AC3 |
| `src/features/admin/AiConfigSection.test.tsx` › "loads values; loading and load-error with retry; 403 on load shows the message without a retry button" | AC1, AC5 |
| `src/features/admin/AiConfigSection.test.tsx` › "Save disabled when nothing changed or any field invalid" | AC2 |
| `src/features/admin/AiConfigSection.test.tsx` › "Save opens the confirmation with old -> new for changed fields only; Cancel keeps input and sends nothing; Confirm sends once (double click sends one request)" | AC1, AC2 |
| `src/features/admin/AiConfigSection.test.tsx` › "price 0: second confirmation names the action; cancel sends nothing" | AC2 |
| `src/features/admin/AiConfigSection.test.tsx` › "try-on switch off is included in the confirmation (Bật -> Tắt) and sent" | AC1 |
| `src/features/admin/AiConfigSection.test.tsx` › "canRaiseCap false: raising shows owner-only message, Save disabled; lowering saves; canRaiseCap true allows up to the ceiling and not above" | AC3 |
| `src/features/admin/AiConfigSection.test.tsx` › "400 invalid_input and 403 forbidden on save: Vietnamese message, typed values unchanged; after a 403 the view is reloaded and canRaiseCap updates" | AC5 |
| `src/features/admin/AiConfigSection.test.tsx` › "after a successful save fields show the returned view and status 'Đã lưu cài đặt AI' (the spend meter is not refreshed, A5) | AC1 |
| `src/features/admin/AdminModal.test.tsx` › "the AI config section renders between spend and pending for the owner and for a non-owner admin" | placement |
| `src/features/admin/copy.test.ts` › "aiConfig copy complete; aiConfigErrorMessage maps every field x reason and unknown codes fall back to the generic message" | R6, AC5 |

## Approach
1. **Data layer** (`aiAdmin.ts`): add types, `AiAdminError.field/reason`, `toAiConfig` parser, `getAiConfig`/`putAiConfig`. In `call`, on `!res.ok` read `e.field`/`e.reason` only when strings (ignore anything else; no server text reaches the UI). `getAiConfig` uses `GET /admin/ai-config`; `putAiConfig` sends `{ prices, capMicroUsd, tryOnEnabled }` built by the caller. No direct fetch in components (R1).
2. **Pure module** `aiConfig.ts`: parsing and diff functions as listed. Cap field is dollars in the UI, stored and sent as integer micro-USD (F-1201.1 A5); convert with integer maths on the decimal string (split on the separator, pad to 2 decimals, `* 10_000`) to avoid float drift. Bounds come from the view (`priceMax`, `capCeilingMicroUsd`), not constants, so a server change needs no client release.
3. **Section** `AiConfigSection.tsx`, patterned on `GrantSettingsSection.tsx` (load state via `SectionLoad`, `useSingleFlight`, `messageOf`-style error handling, `Btn`, `.admin-field`):
   - Drafts are strings per field; the view in state is the "old" value. Fields: `Giá chụp ảnh điền sẵn`, `Giá gợi ý phối đồ`, `Giá thử đồ`, cap in USD with hint `Tối đa $20` from `capCeilingMicroUsd`, checkbox for try-on (`.admin-check`).
   - Cap hint under the field shows the current month's spend context only as static text: "Hạ trần xuống dưới mức đã chi sẽ tắt AI ngay, không hoàn lại" (feature list line 526), always visible when the draft is below the current cap.
   - Non-owner (`!view.canRaiseCap`): cap input `max` is the current cap; typing a higher value shows the inline owner-only message and disables Save (disabled-with-reason, not hidden, so the admin sees why). Lowering stays allowed.
   - Save -> `Confirm` (icon `ai`, kind `primary`) with body "Giá thử đồ: 13 -> 5; Trần: $20.00 -> $10.00" (one string; `Confirm.body` is a string, so entries are joined with "; "). If any changed price is 0, a second `Confirm` follows after the first: "Giá X = 0: người dùng dùng miễn phí, chỉ còn trần chi tiêu giới hạn", confirm label distinct, cancel returns to the form with input intact.
   - Success: replace view and drafts from the response, status `Đã lưu cài đặt AI`. Failure: `aiConfigErrorMessage`, drafts untouched (AC5). On 403 or 400 also re-fetch the view silently, keeping drafts, so `canRaiseCap` and bounds stay current.
4. **Placement**: `AdminModal.tsx` renders the section right after `SpendSection`. No prop change needed: the section reads `canRaiseCap` from the server view (A3). No new route in the modal.
5. **Copy** (R6): everything in `copy.ts` `ADMIN_COPY.aiConfig` and `aiConfigErrorMessage`. `invalid_input` maps by `field` to a field-specific sentence ("Giá thử đồ phải là số nguyên từ 0 đến 100"; "Trần chi tiêu phải từ $0 đến $20"; "Cài đặt thử đồ không hợp lệ"; body shape -> generic reload hint); `forbidden` on save -> "Chỉ chủ sở hữu mới được nâng trần chi tiêu. Bạn vẫn có thể hạ trần hoặc đổi giá." Unknown codes go through the existing `adminErrorMessage`. The global `forbidden` text is not changed.
6. **CSS** (R9): only `.admin-check` added; checkbox row min-height 44px, fields stack in one column (the modal body is already single-column at 390px); tokens only, so dark mode follows the theme. Manual check at 390px and dark mode.
7. Checks: `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

Rules: R1 (only `AiAdminClient`), R3 (nothing new in env or client secrets), R6 (copy only in `copy.ts`), R7 (no server change, no try-on screen change: see A6), R8 (pure module and parser tests), R9 (390px, dark). E12 privacy boundary: the response carries no user, photo or render content.

## Specialist input used
None (no `consult-*.md` for this ticket).

## Assumptions
- A1: **Dependencies.** F-1201.1 slice b must be merged first (routes and `AiConfigView` as fixed in its plan: `prices{photo_fill,suggest,outfit_render}`, `capMicroUsd`, `capCeilingMicroUsd`, `priceMax`, `tryOnEnabled`, `updatedAt`, `canRaiseCap`; 400 `invalid_input` with `field` in `body|prices.photo_fill|prices.suggest|prices.outfit_render|capMicroUsd|tryOnEnabled` and `reason` in `shape|priceInvalid|capInvalid|flagInvalid`; 403 `forbidden` for a non-owner cap raise). F-1200 must be merged first (`useAdminRole`, `AdminModal` `isOwner`, `copy.ts` `eyebrowAdmin`). This ticket (Depends on F-1201.1) cannot start before then; the branch is based on main without them, so rebase first.
- A2: **No server change.** If the real slice-b response differs from the contract, only `toAiConfig` and the error mapping change; the implementer records the difference in `impl-log.md`.
- A3: **Cap-raise control** is disabled with an inline reason for a non-owner admin (not hidden), driven by `view.canRaiseCap` from the server (single source of truth), not by `isOwner` from `useAdminRole`. A client-side check is UX only; the server's 403 is the real gate.
- A4: **Cap input is in dollars** (2 decimals, "." or ","), sent as integer micro-USD (F-1201.1 A5); the displayed old/new values use `formatUsd`. Ceiling text comes from `capCeilingMicroUsd`.
- A5: After a save the spend section is not re-fetched (the cap shown there refreshes through its own "Làm mới" button); keeps the diff small.- A6: **Try-on screen "off" state is a follow-up, not in this ticket.** It needs `render.enabled` in `src/data/aiCredits.ts` (`render` type line 20, parse line 60), a new `BlockedReason` and `tryon_off` in `BLOCKING_RENDER_CODES` (`src/features/outfits/tryOn.ts:206`), copy and a panel state in `TryOnPanel.tsx`, plus updates across ~10 tests (`tryOn.test.ts`, `TryOnPanel.test.tsx`, `aiCredits.test.ts`). That is a separate feature in `src/features/outfits/`, outside the ticket's Areas and scope, and would exceed the "small" bar. Proposed ticket: "F-1201.3b try-on off state" (depends on F-1201.1a, which adds `render.enabled` and `tryon_off`). Until then the generic `tryon_off` message from F-1201.1a is shown.
- A7: Price bounds in the UI are `0..view.priceMax` (100, OQ-35); no price field for `sticker` (F-1201.1 A2). A price changed to 0 triggers the extra confirmation; a price already 0 and unchanged does not.
- A8: Confirmation is one `Confirm` dialog with old -> new joined into one string (the shared `Confirm` takes a string body; it is not modified). If a list layout is wanted later, extend `Confirm` in a separate change.
- A9: The save sends the full current form (full replace per contract), not only changed fields.
- A10: Hotspots with other open batch tickets (all PLANNING, batch 2026-12-13-1): `src/features/admin/AdminModal.tsx`, `AdminModal.test.tsx`, `copy.ts`, `copy.test.ts` (F-1200, F-1201.3), `src/data/aiAdmin.ts` and `aiAdmin.test.ts` (F-1200, F-1201.3, F-1202 client work). Expect rebases.
- A11: Size: ~350 product lines (section ~170, pure module ~80, data ~60, copy ~60) plus ~450 test lines; within one cycle by the ticket's S size, slightly above the 400-line guide only counting tests, so no split.

## Blocking questions
None.

## Split proposal
None.
