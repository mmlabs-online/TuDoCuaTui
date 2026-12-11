# F-706.11: Remove leftover BYOK code from tests and shared validation

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P3 |
| Size | XS |
| Areas | data |
| Gate | plan-approval |
| Depends on | F-706.8 |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-08 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/131 |

## Goal
Remove the dead bring-your-own-key leftovers that reviews of F-706.7 and F-706.8 listed, so the code no longer suggests a user key can be sent or read.

## Scope reference
`docs/feature-list.md` E7 → F-706 (legacy BYOK retired, D52). Follow-ups recorded in `work/tickets/F-706.7/review.md` and `work/tickets/F-706.8/{review.md,security-review.md,impl-log.md}`; Ming chose this follow-up on 2026-12-08.

## Scope
- Drop the fake `getSecret` stubs in `server/ai/tagPhoto.test.ts` and `server/ai/suggestOutfits.test.ts`.
- Drop `apiKey` from `parseRequest` in `src/shared/ai/validate.ts` (only used by `server/ai/parity.test.ts`) and its test cases.
- Drop the unused body argument of `createHttpAiSettings`' internal `call` (`src/data/aiSettings.ts`).

## Out of scope
- Dropping columns or the `DELETE /api/ai-settings/key` route (F-706.10).
- Any behaviour change.

## Acceptance criteria
- [ ] No test store defines `getSecret`; `rg -n 'getSecret' server src` returns nothing.
- [ ] `parseRequest` no longer accepts `apiKey`; every other field behaves as before; parity test green.
- [ ] `createHttpAiSettings` has no unused parameter; existing client tests green.
- [ ] All checks pass (format, typecheck, test, build).

## Technical notes
- Touches `server/ai/*.test.ts`, which sits under the High path `server/**` in loop.config.md; if the risk-tier script rates the diff high, set Gate `plan-approval` at PLAN (run.md step 2).
- Files: `server/ai/tagPhoto.test.ts`, `server/ai/suggestOutfits.test.ts`, `src/shared/ai/validate.ts`, its test, `server/ai/parity.test.ts`, `src/data/aiSettings.ts`.

## Test plan
- Unit: updated validate/parity tests; existing suites green.
- Manual: none.

## Notes / answers from Ming
- 2026-12-11 — Ming: "duyệt hết, theo mặc định". Plan approved (2026-12-11, batch 2026-12-11-1). Q7: keep the `server/ai/cutover.test.ts` guard; its two `getSecret` lines are the only allowed hits.

## Handoff

### 2026-12-11 — claude — DONE
- Agent calls: 4, tokens ~133k total (planner×1 sonnet 35k, implementer×1 29k, reviewer×1 30k, security-ai-generated-code-auditor×1 39k).
- Done: plan (fast lane, Gate → plan-approval for `server/**`; approved by Ming 2026-12-11, batch 2026-12-11-1), implement attempt 1, review PASS, PR https://github.com/mmlabs-online/TuDoCuaTui/pull/131.
- In progress / next: Ming merges (High). Trivial rebase may be needed against #130 (same test files, different hunks).
- Gotchas: the ticket's claim that `parity.test.ts` uses `parseRequest` was wrong; only `src/shared/ai/validate.test.ts` does.
