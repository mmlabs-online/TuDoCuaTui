# Implementation log: F-1201.2

## Attempt 1
- Server contract (`server/ai/adminAiConfigRoutes.js`, `adminValidate.js`, `aiConfigRules.js`) checked against the plan: identical (view fields, 400 `invalid_input` with `field`/`reason`, 403 `forbidden` for a non-owner cap raise). No deviation.

### Files touched
| File | Required because |
|---|---|
| `src/data/aiAdmin.ts` | `AiConfigView/Input`, `getAiConfig/putAiConfig`, strict parser, `AiAdminError.field/reason` (AC1, AC5) |
| `src/data/aiAdmin.test.ts` | parser, exact PUT body, field/reason cases |
| `src/features/admin/aiConfig.ts` (+ `.test.ts`) | pure parsing, diff, zero-price, cap-raise logic (R8) |
| `src/features/admin/AiConfigSection.tsx` (+ `.test.tsx`) | the section: two-step confirmation, owner-only cap raise, errors keep input |
| `src/features/admin/AdminModal.tsx`, `AdminModal.test.tsx` | placement after spend; fake gains the two methods; placement test |
| `src/features/admin/copy.ts`, `copy.test.ts` | `aiConfig` copy block and `aiConfigErrorMessage` (R6) |
| `src/index.css` | `.admin-check` (44px row, tokens only; R9) |

### Tests added
All plan tests (data, pure module, section, modal placement, copy). Section tests: load/retry/403, Save disabled, old -> new confirm + single send, zero-price second confirm, try-on switch, canRaiseCap false/true, 400/403 keep input + reload, success shows returned view.

### Checks
- `pnpm typecheck`: exit 0. `pnpm format:check`: exit 0. `pnpm build`: exit 0.
- `src/features/admin` + `src/data/aiAdmin.test.ts`: 112 passed.
- `pnpm test` (full): 2802 passed, 45 failed; every failure is a `server/**/*.db.test.ts` or `migrate.cli` file with `connect ECONNREFUSED 127.0.0.1:55461` (the test Postgres from `dbb1.url` is not listening). Not caused by this change (client only). The one non-DB failure seen in that run was my own section test, fixed afterwards and re-run green.
- `pnpm install --frozen-lockfile --offline` was needed in this worktree (no node_modules).

### Out-of-plan files
None.

### Follow-ups
- A6 stays: try-on "off" state on the try-on screen (proposed F-1201.3b).
- Manual check at 390px and dark mode on a device is still to do (tokens only).

### Scope self-check
Only plan files touched; no server change; no direct fetch in components.
