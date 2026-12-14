
## Attempt 1 (2026-12-14)

### Regression test (written first)
`server/ai/openai.test.ts` > "render prompt (BUG-019) > names each garment by its category", run on unchanged `openai.js`:
FAILED: `AssertionError: expected 'Image 2 shows undefined.' to be 'Image 2 shows a top (shirt, blouse, T…'`. Passes after the fix.

### Files touched
| File | Required because |
|---|---|
| `server/ai/openai.js` | `GARMENT_CATEGORIES`/`GARMENT_LABELS` replace slots; new base prompt and `buildRenderPrompt(categories)`; `category` in input checks/form/call; `RENDER_STYLE_VERSION` = 2 |
| `server/ai/renderPlan.js` | `SLOT_OF` removed; `planGarments` keeps the category; garment shape `{itemId, photoId, driveFileId, category}` |
| `server/ai/renderRoute.js` | passes `category` to the adapter |
| `server/ai/openai.test.ts` | regression, base-prompt, walk (2800 sequences), categories/accessory boundary, byte ceiling, no-user-text/refusal tests; fixtures slot -> category |
| `server/ai/renderPlan.test.ts` | category assertions, key-set test, style-version stale/cache-key test |
| `server/ai/renderRoute.db.test.ts` | prompt assertion in "a miss draws once"; new older-style-version stale test |
| `server/README.md` | one sentence on the category-labelled prompt |

### Checks (TEST_DATABASE_URL set, throwaway PG16, removed afterwards)
- pnpm format:check: exit 0
- pnpm typecheck: exit 0
- pnpm test: Test Files 235 passed (235), Tests 3515 passed (3515)
- pnpm build: exit 0

### Out-of-plan files
None.

### Follow-ups
- T-040 adds `accessory` to `GARMENT_CATEGORIES`/`GARMENT_LABELS`, changes the "without accessory" test, and must raise the render text ceiling (longest prompt now fits 1,000 bytes; a fifth line will not necessarily).

### Scope self-check
Only plan files changed; no live provider call; nothing committed.
