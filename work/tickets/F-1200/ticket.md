# F-1200: Admin role from mmlabs Identity

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | S |
| Areas | security, architecture |
| Gate | plan-approval |
| Depends on | — |
| Needs Ming | — |
| Attempts | 0 |
| Created | 2026-12-13 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/146 |

## Goal
Let accounts with the mmlabs Identity role `tudocuatui:admin` use the admin console, alongside the owner, so admin work no longer depends on one `TUDO_OWNER_SUB` account.

## Scope reference
`docs/feature-list.md` E12 → F-1200; D60 (amends D50(2)); D61 (OQ-36, OQ-37, OQ-38); D38, D46, D53.

## Scope
- The token verifier (`server/identity.js`) also reports whether `roles` contains exactly `tudocuatui:admin`.
- `/api/admin/*` allowed for admin or owner; owner-only routes (OQ-36: AI key replace/delete, raising the cap) stay owner-only.
- `GET /api/auth/me` returns `role: "owner" | "admin" | "user"`; client admin entry shown for owner and admin, with a separate owner check for owner-only sections.

## Out of scope
- Rate-limit/quota exemptions for the admin role (stay with the owner, OQ-37).
- Immediate role revocation via Identity API (OQ-38).
- Creating the role in Identity (Ming step M-70).

## Acceptance criteria
- [ ] A token with `tudocuatui:admin` passes `/api/admin/*` except owner-only routes (test).
- [ ] A token with only `tudocuatui:member` gets 403; `tudocuatui:admin2`, `other:admin` and similar do not count (tests).
- [ ] The owner without the admin role still passes every admin route, owner-only ones included (test).
- [ ] An admin who is not the owner gets no rate-limit or quota exemption (test).
- [ ] `/api/auth/me` returns the right role for owner, admin and user (test); the admin entry shows for admin and owner, owner-only sections only for the owner.

## Technical notes
- Files / notes: `server/identity.js`, `server/api.js`, `server/me.js`, `src/features/admin/useIsOwner*`. Role removal takes effect at token renewal (≤ 12 h, D46).
- Privacy boundary of E12 applies (no photo, render or item contents in admin responses).

## Test plan
- Unit/DB: one test per acceptance criterion above.
- Manual: admin screen at 390px and dark mode where UI changes.

## Notes / answers from Ming
Plan approved (2026-12-13, batch 2026-12-13-1). Ming: "duyệt hết, 7 câu theo mặc định, cho merge F-1201.3" — batch questions 1–7 answered with their defaults (see work/batches/2026-12-13-1.md).
Q7: admins may run the key test call and generate characters; only key replace/delete (and the cap raise, F-1201.1/F-1201.4) are owner-only.
Scope defaults confirmed by Ming 2026-12-13 (D60, D61).

## Handoff
- 2026-12-13 — claude — BACKLOG; created from E12 after PR #143 merged.

### 2026-12-13 — claude — DONE
- Agent calls: 5 (software-architect×1 opus 51k, planner×1 opus 95k, implementer×1 opus 85k, reviewer×1 opus 68k, security-auditor×1 opus 50k).
- Done: consult, plan (approved in batch 2026-12-13-1), implementation attempt 1, review PASS, security PASS (one 🟡: non-owner admin can self-grant credits). Merged origin/main (F-712 docs) and re-ran checks: 3010/3010. PR #146.
- In progress / next: Ming merges PR #146 (High: never agent-merged), then `/run-batch --resume` builds F-1202.
- Gotchas: BUG-018 flake can fail renderRoute.db tests; batch bookkeeping (board, batch file, new tickets) rides in this PR.
