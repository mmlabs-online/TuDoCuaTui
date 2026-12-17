# T-037: Map Claude 400 and 529 to their own error codes

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P2 |
| Size | S |
| Areas | architecture, security |
| Gate | plan-approval |
| Depends on | — |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-14 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/174 |

## Goal
`mapClaudeError` maps every status it does not know (including 400 and 529) to `provider_unavailable`, and D62(4) falls back to Gemini on that code. A 400 means our request is wrong, so a fallback only spends a second call. A 529 means Anthropic is overloaded. Each should get the code that matches what happened, so fallback, logs and user messages are correct.

## Scope reference
D62(4) (fallback only on provider-side failures; app-side errors never fall back), D53 (spend). This is a follow-up from the F-712.2 review (A12).

## Scope
- `server/ai/providerErrors.js` `mapClaudeError`: 400 maps to an app-side code that is **not** in `FALLBACK_CODES`. 529 maps to `provider_rate_limited` (or `provider_unavailable`, as the plan decides with reasons). Both still fall back as D62(4) allows.
- If the Gemini mapper has the same gap, apply the same rule there.
- The new code reaches the client as an existing user-facing message (no new copy unless the plan needs it).

## Out of scope
- Changing which codes fall back, beyond keeping a 400 from falling back.
- Retries.

## Acceptance criteria
- [ ] A Claude 400 on a suggestion does not call Gemini, refunds the credits as for any failed call, and logs the code.
- [ ] A Claude 529 maps to the code the plan picks and falls back once to Gemini (D62(4)).
- [ ] Unknown 5xx statuses still map to `provider_unavailable`.
- [ ] Tests cover each status in `mapClaudeError` and the fallback decision in `paidCall`.
- [ ] Checks green.

## Technical notes
- Files: `server/ai/providerErrors.js`, `server/ai/paidCall.js` (`FALLBACK_CODES`), `server/ai/claude.js`, their tests. Possibly `src/features/outfits/copy.ts` if a code needs a message.
- Open question for the plan: which existing code a 400 should use (e.g. `provider_bad_response` is in `FALLBACK_CODES`, so it is not suitable).

## Test plan
- Unit: status → code table; `runPaidCall` with a fake primary returning 400 / 529.

## Notes / answers from Ming
- Plan approved (2026-12-16, batch 2026-12-16-1): Ming 2026-12-16: "duyệt hết; câu 1 A; câu 2 mặc định; cho merge T-035"; plan defaults accepted.
- Q1 answered (2026-12-16, batch 2026-12-16-1): option A — a Claude 400 maps to `internal`, stops with no Gemini fallback, refunds. The plan (written for default A) stands as is.

## Handoff

### 2026-12-17 03:19 — claude (batch 2026-12-16-1)
- Plan was BLOCKED on Q1. Ming answered A on 2026-12-16. plan.md status is now READY.
- Implement attempt 1. Reviewer: PASS. Security audit: PASS (no red or yellow findings).
- Checks green: format, typecheck, 3546 tests with the DB, build. The 11 regression tests fail on the old mapper.
- PR #174 opened. Tier is high, so the agent does not merge it.
- Stopped: Ming merges PR #174, then runs `/run-batch --resume` (next: T-038).
- Agent calls: implementer x1 (47k), reviewer x1 (46k), security x1 (47k).

### 2026-12-17 03:30 — claude (batch 2026-12-16-1)
- Ming merged PR #174 (squash 7c17077). State: MERGED.
