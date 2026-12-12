# F-711.4: Render route with cache, credits and dedupe

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | M |
| Areas | security, architecture, data |
| Gate | plan-approval |
| Depends on | F-711.1, F-711.2, F-711.3 |
| Needs Ming | M-57, M-63 |
| Attempts | 0 |
| Created | 2026-12-12 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/136 |

## Goal
Let a signed-in user tap once to get a render of an outfit, charged 13 credits only when a new render is drawn, with no double calls or double charges.

## Scope reference
`docs/feature-list.md` E7 → "AI stylist (F-705 to F-711)" overview and F-711 (split F-711.4); OQ-17 to OQ-22 (answered with defaults by Ming 2026-12-12). Draft decision replacing D58: `work/tickets/F-705/draft-decision-M57.md` (becomes binding once Ming records it, M-57). Applies: D32 (RLS), D48 (no server image dependency), D52 (shared key), D53 (credits, cap, price table), D54/D56 (AI data handling and notice). Evidence: `work/tickets/F-705/result.md`, `security-review.md`.

## Scope
- `POST` render route: ownership check of the outfit's items, primary photo per item (items with no photo listed as not shown; none left → no call, no charge), at most 4 garment photos (OQ-20), stored photos sent with the size cap (OQ-21).
- Cache key = sorted garment photo ids (immutable; M-60, amends D59(4)) + character id + style version + model, per user; hit → 0 credits, no provider call.
- Order: cache hit → pending claim on (user, cache key) → paid call (reserve, one provider call, commit) → Drive write → row ready; refund on failure; `credit_ops` result stores only the render id.
- Explicit redraw: charged, old render kept until the new one succeeds.

## Out of scope
- Serving bytes and deletion cascade (F-711.5); UI (F-711.6).

## Acceptance criteria
- [ ] Same idempotency key → replay of the stored render id, no second provider call or charge (test).
- [ ] Two concurrent requests for the same user and cache key → exactly one provider call (DB test).
- [ ] Cache hit costs 0 and makes no provider call (test).
- [ ] Provider failure refunds the user's credits; the spend estimate stays in the meter (test).
- [ ] No garment photo → no call, no charge; items without photos are reported as not shown (test).
- [ ] Garment cap and outgoing size cap are enforced (test); the request is sent only from this route on an explicit tap (code-path test).

## Technical notes
- High path: `server/**` → plan approval. Hotspot: the paid-call runner and credit code from F-706.
- If a Drive write fails after the provider call, credits are refunded; the provider spend stays in the meter.
- No user photo reaches OpenAI until Ming meets the F-711 preconditions (terms and retention checked, console cap, live price, M-58). Tickets may merge before that; the OpenAI shared key stays unset.

## Test plan
- Unit: cache-key builder, garment eligibility and cap (R8).
- DB tests: concurrency, replay, refund.

## Notes / answers from Ming
Waiting for Ming: plan approval (High tier) — M-63.
- 2026-12-12 — Ming: Plan approved (M-63), with defaults A1–A14.

## Handoff
### 2026-12-12 — claude — BLOCKED (plan approval)
- Agent calls: 2 (software-architect×1 ~98k, planner×1); default models.
- Done: PR #135 merged; new branch `claude/f711-4-179706926010580` from main; board F-711.3 MERGED. Consult saved. Plan READY: `POST /api/ai/render`, one `withUser` load, exported `arrange()`, cache lookup with stale fallback, derived redraw key, `runPaidCall` with `present` hook and `getInput({replay})`, render slots, rate limit, usage logging; no migration.
- In progress / next: Ming approves the plan and A1–A14 (M-63); then `/run F-711.4` implements.
- Gotchas: A13: F-711.6 needs a way to know whether a render exists before the tap (to show the cost 13 or 0); decide before F-711.6. About 450 product + 650 test lines (A14: keep one ticket).
### 2026-12-12 — claude — DONE
- Agent calls: 3 (implementer×1 ~207k, reviewer×1 ~88k, security-ai-generated-code-auditor×1 ~80k); default models. Attempts: 1.
- Done: plan approved (M-63, A1–A14). `POST /api/ai/render` (`renderRoute.js`, `renderPlan.js`), `loadRenderSources` / `findLatestRender` / `deleteSupersededRenders`, `paidCall.js` `present` + `getInput({replay})`, render slots, rate limit, usage logging; review PASS, security PASS. PR #136.
- In progress / next: Ming merges PR #136. Next: F-711.5 (serve + delete cascade; also the A13 pre-tap lookup).
- Gotchas: follow-ups listed in the PR (store budget not enforced, rate limit counted before claim, `any` cast at renderRoute.js:243).
