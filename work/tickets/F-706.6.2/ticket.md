# F-706.6.2: Owner admin screen — grant settings, welcome approvals and manual credits

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | M |
| Milestone | M4 |
| Epic | E7 — AI |
| Areas | ui, ux, security |
| Gate | none |
| Depends on | F-706.6 |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-01 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/115 |

## Goal
Let the owner change grant settings, approve accounts waiting for welcome credits and add credits by hand, from the admin screen built in F-706.6.

## Scope reference
Split of F-706.6 (plan.md "Split proposal", approved by Ming 2026-12-01, M-52). `docs/feature-list.md` E7 → F-706 and its AC list; decisions D50, D52, D53.

## Scope
- Grant settings section: welcome and monthly amounts (`GET/PUT /api/admin/credits/settings`), integers 1–100000, changes apply to future grants only.
- Welcome-approval section: list from `GET /api/admin/credits/pending` (user ids and signup date, no email), approve per row (`POST …/pending/:userId/approve`; `already_approved` counts as success).
- Manual credits: `POST /api/admin/credits/users/:userId/grants` with `{amount, requestKey}`; one `requestKey` per form attempt, reused on retry.
- Extend the F-706.6 admin client and modal; data access through `src/data/` only (R1).

## Out of scope
- Server changes (email in the pending list, user lookup), key delete, ledger history.

## Acceptance criteria
- [ ] The owner can change grants, add credits and approve accounts waiting for welcome credits from the screen (F-706.6 AC 3).
- [ ] Add credits and approve ask for confirmation; a double tap sends one request; a retry reuses the same `requestKey`.
- [ ] Server errors (`invalid_input`, `not_found`, `unknown_user`, `grant_key_mismatch`, `forbidden`) show Vietnamese messages; one failing section does not blank the others.
- [ ] Works at 390px and in dark mode (R9; one-off Playwright check, D42); copy in `src/features/admin/copy.ts` (R6).
- [ ] All checks pass (format, typecheck, test, build).

## Technical notes
- Defaults approved with M-52: manual-credit target by UUID field, plus a "Tài khoản của tôi" shortcut (`me().id`) and a "Cộng credit" action on each pending row; approve by id with signup date, no email (email needs a server change, follow-up).
- Contract notes: work/tickets/F-706.6/plan.md "Split proposal".
- Hotspots: `src/features/admin/**` (from F-706.6), `src/index.css`.

## Test plan
- Unit: client paths/bodies/error mapping with a fake fetch; section states with a fake client; confirm gating; requestKey reuse.
- Manual (Ming): approve a real pending account and add credits on production.

## Notes / answers from Ming
Plan approved (2026-12-01, batch 2026-12-01-1) — all batch questions answered "theo mặc định" (defaults).
Merge approved (2026-12-01, batch 2026-12-01-1)

## Handoff

### 2026-12-01 — claude — DONE
- Done: batch 2026-12-01-1 ticket 1/5. Consults (frontend-developer, ux-architect), plan READY and approved in the batch round (defaults), attempt 1 implemented, reviewer PASS, security audit no 🔴; PR https://github.com/mmlabs-online/TuDoCuaTui/pull/115 (tier medium, merge approved by Ming).
- In progress / next: batch auto-merge after green CI.
- Gotchas: inputs stay editable during an in-flight grant (edit resets the requestKey) — follow-up; src/index.css also edited by F-707.4.
- Usage: agents — 2 consult, 1 planner, 1 implementer, 1 reviewer, 1 security auditor; ≈ 380k subagent tokens.
