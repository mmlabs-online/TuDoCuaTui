# F-711.3: Character references (owner only)

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | S |
| Areas | security, architecture |
| Gate | plan-approval |
| Depends on | F-711.2 |
| Needs Ming | M-57, M-62 |
| Attempts | 0 |
| Created | 2026-12-12 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/135 |

## Goal
Provide two app-wide generated characters (OQ-19) that every render uses as its reference, created once by the owner and never from a user photo.

## Scope reference
`docs/feature-list.md` E7 → "AI stylist (F-705 to F-711)" overview and F-711 (split F-711.3); OQ-17 to OQ-22 (answered with defaults by Ming 2026-12-12). Draft decision replacing D58: `work/tickets/F-705/draft-decision-M57.md` (becomes binding once Ming records it, M-57). Applies: D32 (RLS), D48 (no server image dependency), D52 (shared key), D53 (credits, cap, price table), D54/D56 (AI data handling and notice). Evidence: `work/tickets/F-705/result.md`, `security-review.md`.

## Scope
- Owner-only way to create and replace the two character reference renders from a fixed text description (no person's photo), each with an id and a style version.
- App-wide storage and a narrow read path the render route can use (the `owner_only` RLS policy does not fit app-wide rows; the plan proposes the access path, as F-706 did).
- A list endpoint/constant the try-on screen can use to let the user pick a character per device.

## Out of scope
- User self-photos or uploads of any kind (non-goal; needs a new decision).
- Regenerating existing renders when a character changes (OQ-22: they stay until redraw).

## Acceptance criteria
- [ ] Only the owner can create or replace a character; non-owners get 403 (test).
- [ ] No code path accepts a user-uploaded image as a character reference (test).
- [ ] Each character has a stable id and style version that the cache key can use.
- [ ] Replacing a character does not delete or regenerate existing user renders.

## Technical notes
- High path: `server/**` → plan approval.
- Creating the characters costs about $0.04 each through the shared key once Ming has set it.
- No user photo reaches OpenAI until Ming meets the F-711 preconditions (terms and retention checked, console cap, live price, M-58). Tickets may merge before that; the OpenAI shared key stays unset.

## Test plan
- Unit/API: owner-only guard, id/version handling.
- Manual: owner creates both characters after the OpenAI key is set.

## Notes / answers from Ming
Waiting for Ming: plan approval (High tier) — M-62.
- 2026-12-12 — Ming: Plan approved (M-62), with defaults A1–A10 (including the A4 character text).

## Handoff
### 2026-12-12 — claude — BLOCKED (plan approval)
- Agent calls: 2 (software-architect×1 ~76k, planner×1 ~127k); default models.
- Done: PR #133 merged; the old session branch could not be reset (force-push refused), so work continues on new branch `claude/f711-3-179706309979` from main. Board: F-711.1/F-711.2 MERGED. Consult saved. Plan READY: table `character_refs` (read by any session, writes via `withCharacterAdmin`), `server/ai/characters.js`, `openAiGenerateCall` on `/v1/images/generations`, owner routes under `/api/admin/characters`, public `GET /api/characters`, spend kind `character_ref` (migration on `ai_spend_ops` only).
- In progress / next: Ming approves the plan and A1–A10 (M-62); then `/run F-711.3` implements.
- Gotchas: generations endpoint parameters unverified (A2); M-57 checks must also cover that endpoint. Implementer traps are listed in the plan (credits.test text search, migrator test, route order before the UUID check at api.js:194, no "owner" in spendPrices.js comments).
### 2026-12-12 — claude — DONE
- Agent calls: 3 (implementer×1 ~145k, reviewer×1 ~83k, security-ai-generated-code-auditor×1 ~62k); default models. Attempts: 1.
- Done: plan approved (M-62, A1–A10). `character_refs` + RLS, `character_ref` spend kind, `withCharacterAdmin`, `characters.js`, `characterStore.js`, `characterRoutes.js`, `openAiGenerateCall`; review PASS, security PASS. PR #135.
- In progress / next: Ming merges PR #135. After the OpenAI key is set, Ming generates `nu` and `nam` (verification steps 1–4). Next: F-711.4 (needs F-711.3 merged).
- Gotchas: F-711.4 decides the A1 cache-key fallback. Nits and follow-ups are listed in the PR.
