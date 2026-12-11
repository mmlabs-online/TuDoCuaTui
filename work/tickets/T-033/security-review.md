# Security review — T-033 (security-ai-generated-code-auditor)

## Attempt 1
Verdict: no blockers (no 🔴). Files read in full: `server/ai/gemini.js`, `spendPrices.js`, `catalog.js`, `routes.js`, `appKeys.js` (L170-218), `shared.js`, `paidCall.js`; also `src/shared/ai/catalog.ts`, `validate.js`, `server/api.js`, DB CHECK constraints.

🟡 **1. D53 output ceiling rests on an unenforced, unverified thinking allowance** (`server/ai/gemini.js:14-32`, `server/ai/spendPrices.js:18-27`). `maxThinkingTokens: 2048` only sets `KIND_CEILINGS.outputTokens = 4096`; the request sends `thinkingLevel` (L140), not a token budget. Whether Gemini 3 `maxOutputTokens` caps thinking is unconfirmed (impl-log L5-12). `settle()` never reprices (`spend.js:100-123`), so a real overrun beyond the cap would be invisible. Higher risk for `gemini-3.8-flash` at `"low"` (no paid call uses it today; paid calls use `SHARED_TEXT.model`, `paidCall.js:133-158`). Fix: keep the release gated on AC5 recording `thoughtsTokenCount + candidatesTokenCount` vs 4096; follow-up: log usageMetadata numbers on settle (never text) and flag over-ceiling calls; do not make 3.8-flash the shared model until then.

🟡 **2. Prices and `PRICE_VERSION` not re-read at implementation time** (`server/ai/spendPrices.js:6`, `:31-49`). `"2026-12-08"` is the ticket's read date. Make the live price re-read a release precondition next to AC5.

🟢 **3. Unknown/unpriced models fail closed on both layers.** Retired id → `unpriced` → 503 `server_misconfigured` before any provider call (`spendPrices.js:74`, `paidCall.js:139`). Adapter checks `Object.hasOwn(GEMINI_PARAMS, model)` before fetch (`gemini.js:128`) → `model_unavailable` ∈ `NO_CHARGE_OUTCOMES` (`spendPrices.js:115`) → no-charge settle and refund (`paidCall.js:124-130,162-163`). Prototype keys covered.

🟢 **4. Secret handling/logging unchanged and clean.** Key only in `x-goog-api-key` to fixed `GEMINI_BASE`, `redirect: "error"` (`gemini.js:95-99,130-145`); capped error bodies, allowlisted reasons (`gemini.js:83-85`); `routes.js` logs fixed fields only (L48, L61, L82). Test keys are fakes; no `VITE_*` exposure.

🟢 **5. Settings route authorization unchanged.** Reached only after auth + forbidden-origin checks (`server/api.js:2,153-159`), own `userId` only; provider validated before `currentModelId`, normalised id checked against the catalog allowlist (`routes.js:67-69`); `catalog.test.ts:59-62` asserts alias targets are in the catalog.

🟢 **6. Admin "test shared key" check targets the shared model** (`appKeys.js:198-202`).

💭 Notes: `currentModelId` indexes `RETIRED_MODEL_ALIASES[provider]` without an own-key guard (`server/ai/catalog.js:78-81`, `src/shared/ai/catalog.ts:52-55`) — `"constructor"` would return `"Object"`; unreachable (provider validated first; DB check). `GEMINI_PARAMS` not frozen (`gemini.js:21-38`). `.db.test.ts` changes should be run where Postgres is available.

Follow-ups (out of scope): log per-call usageMetadata token counts; Claude check model hard-coded (`appKeys.js:195`); before release: AC5, live price/thinking-doc re-read, `.db` run.
