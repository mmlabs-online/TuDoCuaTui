# Security review — T-040

## Attempt 1

**Overall: PASS.** No blockers and nothing to fix before merge. I found no security regression in T-040 attempt 1. I only had read tools, so I did not run git diff or the checks myself. The green check run is the one recorded in impl-log.md (235 files, 3525 tests, with TEST_DATABASE_URL set).

### Findings

**🟢 Migration is safe and widens only the check.** `db/migrations/20261214140000_tryon_renders_five_photos.sql:8-10`
- It drops and re-adds `tryon_renders_photo_ids_check`. That is the default Postgres name of the inline column check at `20261212120000_tryon_renders.sql:18`, so the drop matches the real constraint. It uses no `if exists`, so a wrong name would fail loudly.
- The predicate is the same except for `between 1 and 5`. The null-element guard is kept.
- It has no `disable`/`no force row level security`, no policy statement and no DML. RLS, FORCE and the `owner_only` policy (`20261212120000_tryon_renders.sql:41-45`) are unchanged.
- The migrator wraps each file in begin/commit (`server/migrator.js:239-256`), so the drop and add are atomic.
- The manual rollback in the header is correct, and it says that 5-id rows must be deleted first.
- `rls.db.test.ts` still covers `tryon_renders`. `renders.db.test.ts:300-301` rejects 6 ids and accepts 5.

**🟢 No user text reaches the prompt.** `server/ai/openai.js:77-98, 121-145`
- The prompt is built only from `RENDER_PROMPT_BASE` and the frozen `GARMENT_LABELS[c]`.
- `c` is the DB category. It is filtered by `SUGGEST_CATEGORIES` in SQL (`renders.js:217`), by `GARMENT_CATEGORIES` in `planGarments` (`renderPlan.js:104`) and again in `checkRenderInputs` (`openai.js:127`).
- The exhaustive walk (37,448 prompts, `openai.test.ts:236-239`) and the accessory-name test (`openai.test.ts:289-296`, "Túi tote sọc xám" absent) lock this in.
- The call has no tools or function calling, so there is no excessive-agency path. The only remaining channel is text printed on an item photo, and the base prompt tells the model to ignore text in the photos.

**🟢 Request-size caps still hold.**
- Garments are limited three times: `arrange` allows at most main pieces + 1 outer + 1 shoes + 1 accessory, which is 5 (`outfitSuggest.js:291-298`); `MAX_GARMENTS = 5` (`openai.js:53, 111`); and `MAX_ITEMS = 5` in the body parser (`renderPlan.js:18, 32`).
- Each Drive read is capped at `GARMENT_MAX_BYTES` (`renderRoute.js:191`) and checked again in `checkRenderInputs` (`openai.js:125`).
- The largest outgoing body is 400 KiB + 5 × 2 MiB, about 10.4 MiB, asserted at `openai.test.ts:304-306, 606-615`.
- The response cap is unchanged.
- Whether the provider accepts 6 images and a body of about 10.4 MiB is still unconfirmed (plan A3). It is correctly listed as Ming's pre-release step 1.

**🟢 Ownership checks on garment photos are unchanged.** `server/ai/renders.js:208-241`
- `loadRenderSources` still runs under `withUser` (RLS).
- It filters on `i.user_id = $1` and `p.user_id = $1`, primary photos only, active items only.
- The diff only adds `RENDER_MAX_PHOTOS` (`renders.js:17-18, 33`), which is pinned to `MAX_GARMENTS` by `renders.test.ts:18-19`.

**🟢 Cache and stale behaviour are correct after the version bump.**
- `RENDER_STYLE_VERSION = 3` (`openai.js:43`) feeds both `renderCacheKey` and `isStaleRender` (`renderPlan.js:115-144`).
- Outfits without an accessory hit their old row as `stale: true`, priced 0.
- Outfits with a photographed accessory now have a different photo set, so the lookup misses and prices a new draw at 13. This matches D59(4) and OQ-22, and the plan has tests for both cases.
- Nothing in the key comes from the client except the item ids, which go through ownership checks.

**🟢 Spend ceiling covers the code-visible worst case, but the per-image figure is still an assumption.** `server/ai/spendPrices.js:28-34`
- 12,000 image tokens equals (1 reference + 5 garments) × 2,000. The longest prompt is 1,042 bytes, against a 1,500-token ceiling; a byte count is always at least the token count, so the test at `openai.test.ts:269-278` is conservative. The estimate comes to 151,500 micro-USD.
- The 2,000-tokens-per-image figure comes from F-705 measurements (at most about 1,350). It is not a provable bound for a 2 MiB garment photo of any size. This assumption predates this ticket; T-040 only multiplies it by one more image.
- Ming's step 4 (console cost ≤ $0.1515) is the right check. If a live 6-image render goes over, raise the per-image figure.

**🟢 Deploy-order failure does not cost money.**
- If the new image runs before the migration, a 5-photo render fails at the pending-row insert, which happens before the provider call (`renders.js:4-5`; pending rows carry `photo_ids`). The 23514 error comes before any OpenAI spend.
- The plan still requires migrate-before-serve, which is correct.

**🟢 Minor test gap.**
- Plan line 65 promised an assertion that exactly one check constraint mentions `photo_ids` cardinality. I could not find it in `renders.db.test.ts:294-308`.
- Behaviour is still covered by the 5-accepted and 6-rejected inserts.

### Follow-ups (out of scope)
- There is no process-wide limit on how many renders run at once in `renderRoute.js`. The garment bytes held per render grow from about 8 MiB to about 10 MiB. Per-user claims and credits limit this today; consider a global cap if renders become common.
- The 2,000-tokens-per-image ceiling should be re-derived from live usage once 6-image renders run.
