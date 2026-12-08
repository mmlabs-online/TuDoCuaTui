# F-706.10: Drop the legacy BYOK columns and retire the BYOK key endpoint

| Field | Value |
|---|---|
| State | BACKLOG |
| Priority | P2 |
| Size | S |
| Areas | db, security |
| Gate | plan-approval |
| Depends on | F-706.8 |
| Needs Ming | M-53 (F-706.8 released and the post-deploy count is 0) |
| Attempts | 0 |
| Created | 2026-12-08 |
| Claimed by | — |
| PR | — |

## Goal
Finish removing bring-your-own-key storage: once F-706.8 has emptied the BYOK columns in production, drop them and the endpoint and error code that only exist for them, so no code path or column can hold a user's AI key again.

## Scope reference
`docs/feature-list.md` E7 → F-706, "Legacy BYOK: stop using immediately; keep ciphertext until the admin key works; delete only after Ming confirms (irreversible)" (line 276). Decision D52 (shared key; `DELETE /api/ai-settings/key` kept only until the ciphertext is deleted). Deferred by F-706.8 batch Q7 ("defer DROP COLUMN and retiring DELETE /api/ai-settings/key — follow-up tickets"); Ming chose this follow-up on 2026-12-08.

## Scope
- New migration (contract step): drop `ai_settings.key_ciphertext`, `key_hint`, `key_updated_at` and the `ai_settings_key_pair_chk` constraint; RLS stays forced on `ai_settings`.
- Remove `DELETE /api/ai-settings/key`, `store.clearKey`, `hasKey`/`keyHint` from the `ai_settings` view, and the client's "Xoá key cũ" row and `deleteKey`.
- Retire the `key_required` error code where only BYOK used it (keep any code the admin key routes still use, e.g. `invalid_key_format`).

## Out of scope
- Shared app keys (`ai_app_keys`), credits and spend tables.
- KEK rotation (M-54 follow-up).

## Acceptance criteria
- [ ] The migration drops the three BYOK columns and the pair check; `ai_settings` still has FORCE RLS and its per-user policies (DB test).
- [ ] `DELETE /api/ai-settings/key` returns 404 (or is absent from routing) and no server code references `key_ciphertext`, `key_hint` or `key_updated_at` (structural test).
- [ ] `GET /api/ai-settings` no longer returns `hasKey`/`keyHint`; the settings panel shows no "Xoá key cũ" row.
- [ ] `key_required` is removed from the server and client error catalogs only if nothing else uses it (parity test stays green).
- [ ] Shared-key, credit and spend data are unchanged by the migration (DB test).
- [ ] All checks pass (format, typecheck, test, build).

## Technical notes
- High tier: `db/migrations/**` and `server/**` (plan approval required). Irreversible: the release pipeline backup is the only rollback.
- Run only after the F-706.8 release is live and M-53's count query returned 0; the previous image must tolerate the dropped columns during the deploy window (expand/contract order).
- Files: `db/migrations/`, `server/ai/{store,routes,validate}.js`, `server/ai/catalog.js`, `src/shared/ai/errors.ts`, `src/data/aiSettings.ts`, `src/features/settings/AiCreditsPanel.tsx`, tests.

## Test plan
- Unit/DB: migration test (columns gone, RLS forced, other tables identical); route test for the removed endpoint; client panel test.
- Manual: none (Ming's post-deploy check stays in M-53).

## Notes / answers from Ming

## Handoff
