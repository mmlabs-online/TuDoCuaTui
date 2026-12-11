
## Attempt 1
Files touched (all per plan): server/ai/tagPhoto.test.ts, server/ai/suggestOutfits.test.ts (getSecret stubs, counters, assertions, "BYOK row present" test removed), src/shared/ai/validate.ts and validate.test.ts (apiKey dropped from parseRequest; save with apiKey now rejected), src/data/aiSettings.ts (unused body arg of call removed).
Checks: format:check ok; typecheck ok; build ok; pnpm test: 2616 passed, 1 failed (server/migrate.cli.test.ts wrong password, local trust auth, known).
`rg getSecret server src`: only the cutover.test.ts guard lines (allowed).
Out-of-plan files: none. Follow-ups: none.
Scope self-check: pure removal, no behaviour change.
