# Security review: T-039 attempt 1

Agent: security-ai-generated-code-auditor (read-only). **Verdict: PASS**. No 🔴 and no 🟡 findings.

## Findings
- 🟢 **Fails closed in config.** `server/ai/config.js:40-45`
  - Unset gives false. Only the exact string "1" gives true.
  - Any other value raises `AiConfigError` with a fixed message, and the server exits with code 2 (`server/index.js:58-60`).
- 🟢 **Second layer.** `server/app.js:115-118` passes `claudeReady: ai.claudeSuggestReady === true`.
- 🟢 **Not ready means no Claude.** The suggestion chain is `[gemini]` only (`server/ai/shared.js:38-43`).
  - The Claude key is never opened (`server/ai/paidCall.js:129-130`).
  - `suggestWithClaude` is called only from `server/ai/suggestOutfits.js:158`.
- 🟢 **Nothing secret in output.** The startup line and the error message are fixed strings.
  - Tests: `server/ai/config.test.ts:145`, `server/index.cli.test.ts:220-242`.
- 🟢 **`.env.example`** lists names only.
- 💭 **Admin "Test key"** (`server/ai/appKeys.js:208-212`) still calls Anthropic `GET /v1/models` when the flag is unset. It sends no user data and spends no tokens, and D63 covers suggestions only, so this ticket is not affected.

## Follow-ups (out of scope)
- Show whether Claude suggestions are ready in the admin screen or in `/readyz`.
- Add a note on F-712.2 in `docs/feature-list.md` pointing to D63.
