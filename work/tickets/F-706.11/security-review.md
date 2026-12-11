# Security review — F-706.11 (security-ai-generated-code-auditor)

## Attempt 1
Verdict: PASS — no 🔴, no 🟡. Validation is stricter, no user-API-key path returns, removed tests are covered elsewhere.

🟢 `src/shared/ai/validate.ts:30,50-52` — `save` is `{ action, provider, model }` only; `onlyKeys` rejects `apiKey` like `user_id`. `parseRequest` has no production caller; the server parser `server/ai/validate.js:36` already rejects `apiKey` (tests `server/ai/validate.test.ts:6-13`, `server/ai/routes.test.ts:185-189`).
🟢 `src/shared/ai/validate.test.ts:59-62,82-84` — string and non-string `apiKey` → `bad_request`; other cases unchanged.
🟢 `src/data/aiSettings.ts:31-40` — `call(method, path)` has no body and no Content-Type; public interface `get`/`deleteKey` only; hardening options unchanged. Only remaining client `apiKey` path is the owner-only admin `putKey` (`src/data/aiAdmin.ts:181-182`, D52, out of scope).
🟢 `server/ai/tagPhoto.test.ts:78-83`, `server/ai/suggestOutfits.test.ts:93-101` — the "AI calls never read a per-user key" property is still covered: structural guard `server/ai/cutover.test.ts:30-41`; behavioural DB test `server/isolation.db.test.ts:424-442`; shared-key header/appKeys assertions (`tagPhoto.test.ts:137-165`, `suggestOutfits.test.ts:199-211`); rate-limit-before-key tests (`tagPhoto.test.ts:403-411`, `suggestOutfits.test.ts:438-441`). `rg getSecret server src` → only the approved guard lines (Q7).

Notes: the behavioural BYOK-ignored check needs a DB (CI runs DB tests); `src/data/aiSettings.test.ts` does not assert GET/DELETE go without body/Content-Type (low priority).

Follow-ups (out of scope): delete dead `parseRequest` / `AiRequest` types in `src/shared/ai/validate.ts:26-57`; optional test asserting no body/Content-Type for `get`/`deleteKey`.
