# Security review — F-706.6 (security-ai-generated-code-auditor)

## Attempt 1

**No blockers. I recommend PASS on security.**

I only had Read, Grep and Glob, so I couldn't run `git diff origin/main...HEAD`. Instead I read the files named in the brief directly: `src/data/aiAdmin.ts`, all of `src/features/admin/*.ts(x)`, and the admin wiring in `src/App.tsx` and `src/features/layout/Header.tsx`. I also read the server code they call, to check the contract and that access control is enforced there. If the diff touches anything outside those files, I did not review it.

### Findings

🟢 **The API key never stays in the client.**
- `KeysSection.tsx:66-69`: `save()` copies the trimmed value into a local and calls `setValue("")` and `setEditing(null)` before the request goes out. So the key leaves React state whether the call succeeds or fails.
- Cancelling the edit (`:184-187`) or cancelling the confirm dialog (`:213-217`) also clears it.
- The input is `type="password"`, `autoComplete="new-password"`, `spellCheck={false}` (`:153-162`).
- Values the browser autofilled are refused (`:19-25`, `:90-96`, `:164`).
- After a save, only the server-returned hint is kept and shown (`:73`, `:128-129`).
- `aiAdmin.ts:131` sends the key only in the PUT body and returns only `keyHint`.
- The client never stores the key anywhere: there is no `console.*`, `localStorage`, `sessionStorage`, toast, `VITE_` variable or `dangerouslySetInnerHTML` in `src/features/admin/**` or `src/data/aiAdmin.ts` (grep found none).

🟢 **Errors never show raw provider or server text.**
- `aiAdmin.ts:15-24`: `AiAdminError` carries only `status`, `code` and `requestId`, and its `message` is the code.
- `aiAdmin.ts:87-95`: a server code outside the allowlist (`isServerErrorCode` / `ADMIN_ERROR_CODES`) becomes `"internal"`.
- A response that isn't JSON, or has the wrong shape, also becomes `"internal"` (`:84-86`, `:54`).
- On screen, `copy.ts:57-61` turns codes into fixed Vietnamese strings. The only dynamic part is the request id, which `aiErrorMessage` (`features/settings/copy.ts:68-72`) appends for unknown or internal errors only.
- The test-failure text is the fixed `testFailed` prefix plus the mapped message (`KeysSection.tsx:86`). No server or provider text reaches the screen.

🟢 **Hiding the admin screen is cosmetic; the server does the real check.**
- `useIsOwner.ts:6-18` starts at `false` and ignores errors, so it fails closed.
- `App.tsx:146` and `App.tsx:347` show the button and modal only when `isOwner` is true.
- The server enforces access whatever the client does:
  - `server/ai/adminRoutes.js:46-49` returns 403 before any other work.
  - `server/me.js:5-7` (`isOwner`) is false when `ownerSub` is null.
  - The spend route is checked the same way (covered by `adminCreditRoutes.test.ts:285`).
- The client handles a 403 by showing the "owner only" message with no retry button (`KeysSection.tsx:112`, `SpendSection.tsx:42`).

🟢 **Requests are hardened, and the client matches the server.**
- `aiAdmin.ts:66-76` sends `cache: "no-store"`, `credentials: "same-origin"` and `redirect: "manual"`.
- The bearer token is added only for same-origin `/…` paths (`authFetch.ts:13`, `:41`).
- The provider allowlist is checked before the URL is built (`aiAdmin.ts:99-102`), so no path injection.
- Response shapes match the real server code: `{ok, keyHint}` (`adminRoutes.js:90`), `{keys:[{provider,keyHint,updatedAt}]}` (`appKeys.js:51`), and `{ok:true}` from test (`adminRoutes.js:122`).

💭 **Note: the hint is rendered twice** (`KeysSection.tsx:128`, `title={hint}`). It is the server's masked hint (`maskHint`), so this is fine. Just keep it masked on the server.

💭 **Note: password-manager prompts.** `autoComplete="new-password"` can make some password managers offer to save the field. The input isn't in a `<form>`, so this is unlikely, and the autofill guard covers the reverse case. If prompts show up in practice, the usual fix is `autoComplete="off"` plus a non-credential `name`. Not required.

### Follow-ups (out of scope)
- `server/README.md:57-60` documents an old admin contract (`hint`, `{ key: {...} }`, `{ status: "ok" }`). The real code returns `keyHint`, `{ ok, keyHint }` and `{ ok: true }`. Updating the doc would stop future client work from coding against the wrong shapes.

### What I checked and what I didn't
Covered: client code in the files listed above, plus the server checks they depend on (`server/ai/adminRoutes.js`, `server/me.js`, `server/ai/appKeys.js`, `server/ai/validate.js`). Not covered: any changed file outside that list, server-side logging beyond what `adminRoutes.js` shows (which logs fixed events only and never the key), and the checks. I didn't run typecheck, format, tests or build because I had no shell.
