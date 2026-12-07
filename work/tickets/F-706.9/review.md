## Attempt 1 — 2026-12-01
Verdict: PASS

### Checks (run by reviewer)
- `pnpm typecheck`: exit 0
- `pnpm format:check`: exit 0, "All matched files use the correct format."
- `pnpm test` (no DB): exit 0. Test Files 161 passed | 16 skipped (177); Tests 2202 passed | 303 skipped (2505)
- `TEST_DATABASE_URL=postgres://postgres:pw@localhost:55432/postgres pnpm test`: exit 0. Test Files 177 passed (177); Tests 2505 passed (2505)
- `pnpm build`: exit 0, "built in 306ms"
- The impl-log check summary matches these runs exactly.

### Acceptance criteria
- [x] The signed-in user gets their own balance, welcome state, costs, capReached and provider, and never another user's. Evidence: `creditsRoute.test.ts` "200 shape: exact keys …" (exact `toEqual` on the body; the extra ledger field and spend numbers are dropped), "uses the session userId; a ?userId= query is ignored" (the fake records `balance:<OWNER_A>`), and `creditsRoute.db.test.ts` "user B's GET never shows A's lasting credits". The handler gets only the session `userId` (`server/api.js:185-186`). Passed in the DB run.
- [x] A user with no ledger rows gets the lazy grants. Evidence: `creditsRoute.db.test.ts` "new user: 200, welcome "pending", monthly 60, lasting 0, total 60; one monthly and one pending welcome row exist" and "existing user with an approved welcome row: welcome "approved", lasting 300, total 360". Passed against real Postgres.
- [x] capReached is true exactly when the spend meter would refuse the next cheapest call. Evidence: `reserve` and `capReached` share the same predicate `wouldRefuse` (`server/ai/spend.js:110`, `:183-190`) and the same `SPENT_SQL`. `spend.db.test.ts` "capReached: false at remaining est + 1 and est (reserve then succeeds), true at est - 1 (reserve is cap_reached) …" covers both sides of the boundary against `reserve`. `spend.test.ts` "cap helpers (F-706.9)" covers `wouldRefuse`, `cheapestEstimate` (10240) and the unpriced case. `creditsRoute.test.ts` "capReached comes from spend.capReached …" covers the route side.
- [x] There are route tests with injected fakes and a DB test for the balance path. Evidence: `server/ai/creditsRoute.test.ts` uses the fakes from `server/test/fake-ai.ts`, and `server/ai/creditsRoute.db.test.ts` runs `createApp` with real stores.
- [x] All checks pass. See Checks above.

Ming verification after merge: none (ticket: "Manual: none"). Release rule D52/D55: this ships with F-706.4 and F-706.7.

### Scope
Every changed code file is in the plan's file list. The `work/tickets/F-706.9/*` files are workflow files. No High path was changed beyond the `server/**` files the plan names, and nothing changed in `db/migrations/` or the auth flow. The contract matches the F-706.7 plan (impl-log step 0).

### Issues
None blocking.

### Rules (CLAUDE.md)
No violations found. R3/R4: `has()` never decrypts (`server/ai/appKeys.js:105-122`, and the DB test works with a wrong kek). The body is an explicit allow-list with no key, hint or spend numbers. R5: the balance is computed, not stored. R7: the diff stays inside the plan. R8: the new pure helpers have unit tests.

### Blockers from review agents
None. `security-review.md` gives PASS with one 🟡, repeated below.

### Nits (do not block)
- 🟡 (from security-review.md, confirmed) `server/ai/creditsRoute.js:38`: `...dbLogFields(err)` is spread after `code: mapped.code`. So for a real Postgres error, the log's `code` holds the SQLSTATE (for example `57P01`) instead of the mapped code (`db_unavailable`). Nothing leaks. The plan prescribed this line order, so the implementer followed it. Suggested fix: `log({ event: "ai_credits", id, ...dbLogFields(err), code: mapped.code })`, plus a test that throws `{ code: "57P01" }`. This is cheap to fold into this branch before the PR, or into a follow-up.

### Follow-ups (out of scope)
- The log `code` ordering above, if it is not fixed on this branch.
