# Security review: F-711.2

## Attempt 1

Agent: security-ai-generated-code-auditor (read-only). **Verdict: PASS. No 🔴 and no 🟡 findings.**

Limitation: the auditor had no shell, so it read the working-tree files instead of running `git show f96f80a`. The orchestrator confirmed that the working tree under `server/` and `db/` is identical to commit f96f80a (`git diff f96f80a -- server db` is empty).

### 🟢 Verified
1. **Key handling:** the key is sent only in `Authorization: Bearer` (`server/ai/openai.js:187`), never in the form, logs or return values. A bare `catch {}` (`openai.js:199`) drops any error that could carry header text. `paidCall.js` passes `k.key` only to `s.call` (`paidCall.js:169-174`), and its logs carry only the event, id and code.
2. **Pinned host, no redirects:** `OPENAI_EDITS_URL` is a constant (`openai.js:39`) and the request uses `redirect: "error"` (`openai.js:189`). The model comes from the frozen `KIND_TARGET` (`shared.js:12-22`).
3. **No user free text reaches OpenAI:** the prompt is a fixed base plus allowlisted slot labels (`openai.js:57-76, 102`). Filenames are fixed, the reference MIME type is allowlisted (`renderFiles.js:31`), and every other field is a constant.
4. **Inputs are checked before any request:** 1–4 garments, each ≤ 2 MiB with JPEG magic bytes and an allowed slot (`openai.js:86-106`). The reference is ≤ 400 KiB with magic bytes checked. A bad input returns `bad_request` with zero fetches (`openai.js:179-180`).
5. **Responses are capped in order:**
   - body ≤ 640 KiB while streaming (`readCapped.js:16-24`);
   - exactly one `data` entry (`openai.js:140`);
   - base64 length cap and anchored regex before `Buffer.from` (`openai.js:142-144`);
   - size and RIFF/WEBP magic (`openai.js:146`);
   - exactly 1024×1536 (`openai.js:151-152`).
   Nothing is stored inside the adapter.
6. **The header parser is robust against hostile bytes** (`server/ai/imageHeader.js`): the JPEG loop always advances and stays in bounds (lines 20-36), the WebP length guards cover every read (lines 43-54), and the whole parser sits in a try/catch that returns null (lines 64-70).
7. **Exactly one request, no retry:** one `fetch`, no loop (`openai.js:185`). A 120 s timeout is combined with the caller's signal. A render is not aborted when the client disconnects (`paidCall.js:19-23, 168`), as the plan says.
8. **Error mapping:** the error body is capped at 8 KiB. Only `error.code` is read, with `insufficient_quota` allowlisted, and `message` is never read (`providerErrors.js:75-95`). Every returned code exists in `AI_ERROR_STATUS`.
9. **Pricing fails closed:**
   - `estimateMicroUsd` returns null unless all three image price fields are present (`spendPrices.js:92-100`), and text kinds cannot price against the image row.
   - An unpriced model gives `unpriced` → `server_misconfigured`, with credits refunded before any provider call (`spend.js:100-103`, `paidCall.js:146-155`).
   - An unknown kind throws before any I/O (`paidCall.js:103`).
   - The estimate is 133,000 micro-USD.
10. **The migration is safe:** it drops and re-adds `<table>_kind_check` as a strict superset of `('photo_fill','suggest','sticker')`. `drop constraint` without `IF EXISTS` fails loudly on a wrong name. It runs inside the migrator's transaction, and RLS on `credit_ops` and `ai_spend_ops` is unchanged.

### 💭 Notes (no change needed in this ticket)
- **Cost ceiling is an assumption** (`spendPrices.js:31-35`). Garments are sent as stored (≤ 2 MiB) with no dimension cap. If OpenAI bills more than about 2,000 tokens per large garment, the estimate is too low. This is on Ming's pre-key checklist. Later, F-711.4 could cap dimensions or log `usage`.
- **Only the image header is checked** (D48). Whoever serves renders must send the exact `Content-Type` and `nosniff`. The VP8 branch does not check the `9d 01 2a` start code, which mirrors `src/data/imageHeader.ts`.
- **No concurrency limit yet:** each render holds about 1 MiB of heap and up to 120 s. Credits and the spend cap bound the exposure, and the limit is a follow-up for F-711.4.
- **`USER_KINDS` stays text-only** (`spend.js:49`), as the plan intends. The render path still checks the cap through `reserve`.
- **400 responses, including moderation blocks,** map to `provider_unavailable` and are charged (A7).

### Follow-ups
- F-711.3/4: serve renders with `nosniff` and the exact Content-Type; add a render concurrency limit; log `usage` tokens to check the 2,000-tokens-per-image assumption.
- Ming, before setting the key: verify the image-token formula and rates, the 1,600 output-token ceiling, and the `insufficient_quota` code string.
