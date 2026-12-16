# T-039: Gate Claude outfit suggestions behind a readiness env var

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | S |
| Areas | architecture, security |
| Gate | plan-approval |
| Depends on | — |
| Needs Ming | M-69 (sets the variable after the checks; not needed to build or merge) |
| Attempts | 2 |
| Created | 2026-12-14 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/172 |

## Goal
D62(8) requires the Claude key to be on a paid tier with no training on inputs, with a console spend cap and confirmed prices, before any suggestion goes to Claude. Today that relies only on Ming's checklist (M-69). Claude is the default provider and also the fallback, so storing the key too early sends user data to Claude. The server should refuse to use Claude for suggestions until Ming confirms readiness with an env var.

## Scope reference
D63 (code gate for D62(8)), D62(3), (4) and (8), D54, D53. F-712 in `docs/feature-list.md`.

## Scope
- `server/ai/config.js`: read `TUDO_CLAUDE_SUGGEST_READY`. Unset means not ready; exactly `1` means ready; any other value (empty included) exits 2 without printing the value.
- The suggestion target chain (`server/ai/shared.js` `kindTargets` / `server/app.js` `ai.targets`): when not ready, the chain is Gemini only. Claude is neither primary nor fallback, whatever `TUDO_SUGGEST_PROVIDER` says.
- One start-up log line saying Claude suggestions are off until the variable is set (no values).
- Docs: `server/README.md` env table, `.env.example` name list, M-69 wording in `work/ming-todo.md` (setting the variable is the last step).

## Out of scope
- Photo fill, try-on and any other AI kind.
- Blocking the admin from storing the Claude key (a separate decision if wanted).
- Changing prices or the spend cap.

## Acceptance criteria
- [ ] Variable unset, `TUDO_SUGGEST_PROVIDER=claude` (or unset): a suggestion calls Gemini only. A stored Claude key is never read or called for suggestions, and a Gemini failure does not fall back to Claude.
- [ ] Variable unset, `TUDO_SUGGEST_PROVIDER=gemini`: Gemini only, no Claude fallback.
- [ ] `TUDO_CLAUDE_SUGGEST_READY=1`: behaviour is exactly as after F-712.2 (provider choice and single fallback per D62(3)–(4)).
- [ ] Any other value (`0`, `true`, empty, `1 `) exits 2 at start, and the value never appears in output.
- [ ] Start-up logs one line when Claude suggestions are off; the log contains no key or env value.
- [ ] Checks green, including DB tests (test harness sets what it needs explicitly).

## Technical notes
- Files: `server/ai/config.js` (`loadSuggestProvider`), `server/ai/shared.js`, `server/app.js`, `server/ai/paidCall.js` (target chain), `server/ai/suggestOutfits.js`, their tests, `server/test/fake-ai.ts`, `server/README.md`, `.env.example`, `work/ming-todo.md`.
- Hotspot: `server/ai/config.js` and `server/app.js` may also be edited by F-1201.x tickets.
- Open question for the plan: whether the chosen chain is cached per process (env read once at start) — expected yes, like `TUDO_SUGGEST_PROVIDER`.
- Deploy note: until Ming sets the variable, production suggestions run on Gemini 3.8 Flash.

## Test plan
- Unit: env parsing table (unset, `1`, `0`, empty, `true`, whitespace); target chain for each provider × ready combination; fallback never reaches Claude when not ready.
- Integration: suggest route with fake providers and a stored Claude key, variable unset → Claude fake never called.

## Notes / answers from Ming
- Plan approved (2026-12-16, batch 2026-12-16-1): Ming 2026-12-16: "duyệt hết; câu 1 A; câu 2 mặc định; cho merge T-035"; plan defaults accepted.
- 2026-12-14: Ming chose a confirmation env var for D62(8) ("dùng biến môi trường xác nhận"); recorded as D63.

## Handoff

### 2026-12-16 02:56 — claude (batch 2026-12-16-1)
- Implement (attempt 1), review REWORK: the "ai_suggest log keys per path" test lost its Claude and fallback paths.
- Rework (attempt 2): review PASS. Security audit PASS, no red or yellow findings.
- Checks green: format, typecheck, 3535 tests with DB, build.
- PR #172 opened. Tier high, so the agent does not merge it. Stopped: waiting for Ming to merge PR #172, then `/run-batch --resume` (next: T-036).
- Agent calls: implementer x2, reviewer x2, security auditor x1. Tokens about 53k + 23k (implementer), 58k + 37k (reviewer), 44k (security).

### 2026-12-16 03:53 — claude (batch 2026-12-16-1)
- Ming merged PR #172 (squash 15a409a). State: MERGED.
