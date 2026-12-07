# F-706.8: Delete legacy BYOK ciphertext

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | S |
| Milestone | M4 |
| Epic | E7 — AI |
| Areas | db, security |
| Gate | plan-approval |
| Depends on | F-706.4, F-706.7 |
| Needs Ming | Ming written confirmation (D52) |
| Attempts | 1 |
| Created | 2026-11-22 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/128 |

## Goal
Remove the stored per-user BYOK key ciphertext once Ming has confirmed in writing that the shared key works, so no unused user secrets remain.

## Scope reference
`docs/feature-list.md` E7 → F-706 ("Shared AI key, credit ledger and spend cap") and its AC list; open questions OQ-1 to OQ-5 and OQ-16 (answered). Decisions D52 (shared key, amends D33) and D53 (credits and cap). Split F-706.8 "Legacy ciphertext deletion". Architecture consult: `docs/ai-stylist-notes.md` (refs as of commit `41ee069`) (advice, not decisions).

## Scope
- A new migration (or release-pipeline maintenance step) that deletes legacy BYOK ciphertext; never edit an applied migration.
- Retire code that only existed to read or delete BYOK keys, if the plan shows it is unused.

## Out of scope
- Any change to the shared key storage, ledger or meter.

## Acceptance criteria
- [ ] Ming's written confirmation that the shared key works is recorded in `## Notes / answers from Ming` before IMPLEMENT starts.
- [ ] After the change no legacy BYOK ciphertext remains in the database.
- [ ] Shared key storage, credits and spend data are unchanged (test).
- [ ] All checks pass (format, typecheck, test, build).

## Technical notes
- High tier: touches `server/**` and/or `db/migrations/**` (loop.config.md High paths), so the loop stops after PLAN until Ming approves the plan.
- **Not runnable until Ming confirms in writing that the admin/shared key works** (D52). Irreversible.
- Migrations reach production only through the release pipeline, which backs up first; never run `server/migrate.js` from a dev machine (D45).

## Test plan
- Unit/DB: migration removes BYOK ciphertext and leaves shared-key and ledger tables intact.
- Manual: none.

## Notes / answers from Ming
- Plan approved (2026-12-07, batch 2026-12-07-2) — Ming: "duyệt hết … câu 3–7 mặc định": Q3 merge only after the F-706.4 + F-706.7 release is live and the shared key is confirmed there; Q4 PUT with apiKey → 400; Q5 remove dead BYOK crypto and getSecret; Q6 existing backup rotation + ming-todo item for dumps older than 30 days; Q7 defer DROP COLUMN and DELETE route retirement. Q2 (written D52 confirmation that the shared key works) NOT yet given — IMPLEMENT may not start.
- Shared key confirmed (2026-12-07, batch 2026-12-07-2) — Ming answered "Xác nhận, làm tiếp" to Q2: the shared AI key works (D52). IMPLEMENT may start. Merge stays Ming's (High) and, per Q3, only after the F-706.4 + F-706.7 release is live.

## Handoff

### 2026-12-07 — claude — DONE (waiting for Ming's merge, High)
- Agent calls: 3, tokens ~220k total (implementer×1 default 90k, reviewer×1 default 69k, security-ai-generated-code-auditor×1 default 61k).
- Done: Q2 (D52) confirmed by Ming in chat; implemented on `claude/hopeful-hypatia-4rj79w` (restarted from main, plan files carried over from `ticket/F-706.8`); DB tests ran against a throwaway local Postgres 16 (2615 tests, 0 skipped); review attempt 1 PASS; security review no 🔴. PR #128, tier high. Ming steps M-53 (merge after release, post-deploy count) and M-54 (backup retention) added.
- In progress / next: Ming merges PR #128 only after the F-706.4 + F-706.7 release is live (Q3).
- Gotchas: Postgres refuses to run as root (run as `postgres`); `/tmp/claude-0` kept losing its execute bit (chmod 711) during DB test runs.
