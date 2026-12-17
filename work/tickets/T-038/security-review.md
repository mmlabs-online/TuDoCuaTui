# Security review — T-038 attempt 1

Agent: security-ai-generated-code-auditor (read-only).

**Verdict: PASS.** No 🔴 and no 🟡 findings.

## 🟢 Checked
- **Strict server check.** `server/validate.js:90-100` and `:159` match colours exactly with `COLOR_IDS.includes`.
  - Prototype keys, case, whitespace and lookalike forms are all rejected.
  - Non-strings get `invalidType`.
  - More than 50 entries get `tooMany`.
  - Tests: `server/validate.test.ts:139-171`.
- **No echo of user input.** Error responses carry only `field` and `reason` (`server/api.js:408`).
- **Backup restore uses the same allow-list.** Restore goes through `parseItemInput` (`validate.js:310-311`) and is all-or-nothing. Test: `validate.test.ts:343`.
- **Authorization unchanged.** A rejected PUT leaves the row unchanged (DB test).
- **Existing rows still load.** Reads are unchanged.
  - Unknown stored colours are dropped on the next save (A1).
  - An old backup with unknown colours can no longer be restored (A3).
- **Client mapper is safe.** It uses own-property checks (`src/data/mappers.ts:97`, `:195-197`).

## 💭 Notes (not blocking)
1. **Older mapper lines (before T-038).**
   - `src/data/mappers.ts:151-152` (`COLOR_FROM_DB[c] ?? c`, `SEASON_FROM_DB[s] ?? s`) and `:198` (`SEASON_TO_DB[s]`) do not use own-property checks.
   - A stored value such as `constructor` would resolve to a function.
   - Nothing is exposed, because the server stores only strings.
2. **Optional test.** A server case for `["constructor"]` and `["__proto__"]`.

## Follow-ups (out of scope)
- Use own-property checks in the lookups at `mappers.ts:151-152` and `:198`.
- Before relying on A1 and A3, Ming runs the read-only production query in `plan.md:43` to find any stored unknown colours.
