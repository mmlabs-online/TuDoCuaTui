# F-706.7: User credit UI and retire the BYOK form

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | M |
| Milestone | M4 |
| Epic | E7 — AI |
| Areas | ui, ux, data |
| Gate | none |
| Depends on | F-706.1, F-706.2, F-706.3, F-706.4, F-706.9 |
| Needs Ming | — |
| Attempts | 2 |
| Created | 2026-11-22 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/127 |

## Goal
Show every user their AI credit balance and the cost of each AI action, with clear states for waiting for approval, out of credit and AI off, and remove the bring-your-own-key form.

## Scope reference
`docs/feature-list.md` E7 → F-706 ("Shared AI key, credit ledger and spend cap") and its AC list; open questions OQ-1 to OQ-5 and OQ-16 (answered). Decisions D52 (shared key, amends D33) and D53 (credits and cap). Split F-706.7 "User credit UI". Architecture consult: `docs/ai-stylist-notes.md` (refs as of commit `41ee069`) (advice, not decisions).

## Scope
- Balance display and per-action cost (photo fill 1, new suggestion 1; 0 for cached).
- States: waiting for welcome-credit approval, out of credit, AI off (cap reached), each with Vietnamese copy (R6).
- Retire the BYOK key form; `aiAvailability` no longer returns `no_key` for users without a personal key.
- Map the new error codes in the photo fill, bulk import and outfits flows.

## Out of scope
- Server cutover (F-706.4); admin screen (F-706.6); sticker costs (F-709.3).

## Acceptance criteria
- [ ] A signed-in user without a personal key sees AI actions available when they have credits and the cap is not reached.
- [ ] The balance and the credit cost of each AI action are shown before the user taps.
- [ ] Waiting-for-approval, out-of-credit and AI-off states each show a distinct Vietnamese message and make no AI call.
- [ ] The BYOK key form is no longer reachable.
- [ ] Works at 390px and in dark mode (R9; one-off Playwright check, D42); Vietnamese copy stays in one place per feature (R6).
- [ ] All checks pass (format, typecheck, test, build).

## Technical notes
- **Ships in the same release as F-706.4** (D52); merging order may differ but no release may contain one without the other.
- `aiAvailability` returns `no_key` without a per-user key (`src/features/items/aiFill.ts:107`), which would disable AI for every non-owner unless this ships with the cutover (ai-stylist-notes.md:70).
- Open for the planner: D52 keeps `DELETE /api/ai-settings/key` until F-706.8; decide whether the UI keeps a "delete my old key" action after the form is retired (flag to Ming).
- Hotspot: `src/App.tsx` (`AiSettingsModal` wiring, `src/App.tsx:328-336`).

## Test plan
- Unit: availability logic, state rendering per error code, BYOK form removed.
- Manual: one-off Playwright check at 390px/dark.

## Notes / answers from Ming
- Plan approved (2026-12-07, batch 2026-12-07-2)
- Merge approved (2026-12-07, batch 2026-12-07-2) — Ming: "duyệt hết, cho merge F-706.7".
- 2026-11-24 — Ming: "mặc định cả" — all 7 plan.md questions take their defaults (endpoint `GET /api/ai/credits` built in F-706.4 with the plan.md contract; codes `credits_exhausted` 402, `welcome_pending` 402, reuse `ai_cap_reached` 503; F-706.7 depends on F-706.4, merges after it, same release, no hasKey fallback; keep "Xoá key cũ" row while `hasKey`, no keyHint; read-only credit panel replaces the settings modal; split F-706.7.1 / F-706.7.2). Re-plan READY once F-706.4 is merged.

## Handoff

### 2026-11-24 — claude — BLOCKED
- Done: consults frontend-developer + ux-architect; plan written with Status BLOCKED (full plan under defaults included, split into F-706.7.1 client state/flows and F-706.7.2 settings panel + BYOK retirement).
- In progress / next: Ming answers the 7 questions in plan.md (M-50): endpoint owner (default F-706.4), contract shape, codes (credits_exhausted 402, welcome_pending 402, reuse ai_cap_reached 503), merge order (default: depend on F-706.4), "Xoá key cũ" row (default yes when hasKey), settings panel replacement, split. Answer "defaults" → re-plan READY and add F-706.4 to Depends on.
- Gotchas: no user balance endpoint exists and no ticket owns it; F-706.4 must set welcome=approved for existing accounts; avoid 403 for credit errors (T-030 sign-out handling).
- 2026-12-05 (solo): board BLOCKED → BACKLOG; all dependencies (F-706.1–.4, F-706.9) are MERGED, so the ticket is runnable. `Depends on` now lists F-706.4 and F-706.9 as the board already did.

### 2026-12-07 — claude — DONE
- Agent calls: 2, tokens ~65k total (implementer×1 default 31k, reviewer×1 default 34k) — this session only; attempt 1 calls are in the earlier session.
- Done: resumed batch 2026-12-07-2 on `claude/hopeful-hypatia-4rj79w` from rework 1; rework attempt 2 fixed review Issue 1 (outfits modal after the last credit is spent) with two tests; review attempt 2 PASS; merged `origin/main` into the branch (rebase conflicted only in `work/` history); PR #127. Real tier medium.
- In progress / next: CI on PR #127, then merge under the batch merge rule (merge approved by Ming). Then F-706.8 (High, waits for the D52 confirmation).
- Gotchas: branch history carries earlier `work/` edits that also landed on main; merge instead of rebase.
