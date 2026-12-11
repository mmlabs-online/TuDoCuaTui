# T-033: Move AI calls off the retired Gemini 2.5 models

| Field | Value |
|---|---|
| State | MERGED |
| Priority | P1 |
| Size | M |
| Areas | architecture, security, data |
| Gate | plan-approval |
| Depends on | — |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-12-08 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/130 |

## Goal
Keep AI photo fill and AI outfit suggestions working and correctly priced now that Google has shut down `gemini-2.5-flash` and `gemini-2.5-pro`, by moving the app and the shared key to current Gemini 3 models before the F-706.4 + F-706.7 release.

## Scope reference
Not a feature-list item (maintenance of F-701 / F-701.1 / F-704.3 / F-706.2 / F-706.4). Decisions D53 (pessimistic per-model price table, unpriced models refused) and D52 (shared key, Gemini by default). Ming, 2026-12-08: "Tạo ticket, làm trước release" after the M-45 check found the shutdown.

Facts from the live Gemini pages (read 2026-12-08, `ai.google.dev/gemini-api/docs/deprecations`, `/pricing`, `/whats-new-gemini-3.6`):
- `gemini-2.5-flash`: shut down 2026-12-01; requests route to `gemini-3.5-flash-lite` (paid Standard $0.30 in / $2.50 out per 1M tokens).
- `gemini-2.5-pro`: shut down 2026-12-01; requests route to `gemini-3.8-flash` ($0.75 / $3.75 until 2026-12-31, $1.50 / $7.50 from 2027-01-01).
- `gemini-2.5-flash-lite`: still listed ($0.10 / $0.40).
- Gemini 3 migration: remove `temperature`/`top_p`/`top_k` and `candidate_count`; replace `thinking_budget` with `thinking_level` (3.5 Flash-Lite default `"minimal"`).
- Ming reports AI features still work on production after 2026-12-01 (Google currently tolerates the old parameters).

## Scope
- Gemini model catalog (server and shared client copy): replace the retired ids with current models; default for the shared key is `gemini-3.5-flash-lite` unless the plan finds a reason otherwise.
- `server/ai/gemini.js`: per-model thinking settings use `thinkingLevel` for Gemini 3 models; no `temperature` sent to Gemini 3.
- Shared-key model constant (`server/ai/appKeys.js` and wherever F-706.4 pinned `gemini-2.5-flash`).
- Price table `server/ai/spendPrices.js`: rows for the new models from the live page (use the 2027 price where a scheduled increase exists, D53 pessimistic), remove retired rows, bump `PRICE_VERSION`.
- Stored data that names a retired model (per-user `ai_settings.model`, shared key rows, suggestion cache keys) keeps working: map or migrate so no user is left on an unpriced model.

## Out of scope
- Image generation models for stickers (F-705 / F-708.2).
- Claude models (prices verified 2026-12-08, unchanged).

## Acceptance criteria
- [ ] No request is sent to `gemini-2.5-flash` or `gemini-2.5-pro`; the catalog offers only models listed on the live page (test).
- [ ] Gemini 3 requests carry no `temperature` and use `thinkingLevel` instead of `thinkingBudget` (test of the request body).
- [ ] Every catalog model has a price row; `PRICE_VERSION` is bumped; an unpriced model is still refused (test).
- [ ] Users or shared-key rows stored with a retired model id keep working after the change (test).
- [ ] A one-off real call with a test Gemini key (photo fill and suggest) returns schema-valid JSON on the new default model, recorded in impl-log (key entered via the secure credential form, never committed).
- [ ] All checks pass (format, typecheck, test, build).

## Technical notes
- High tier: `server/**` (and `db/migrations/**` if stored ids are migrated) — plan approval required.
- Hotspots: `server/ai/catalog.js`, `src/shared/ai/catalog.ts` (parity-tested), `server/ai/gemini.js`, `server/ai/appKeys.js`, `server/ai/spendPrices.js`, suggestion cache key.
- Release rule: the F-706.4 + F-706.7 (+ F-706.8, T-031) release waits for this ticket (Ming 2026-12-08).

## Test plan
- Unit: catalog/price parity, request-body tests per model, stored-id mapping.
- Manual: one real call per AI route with a test key (impl-log).

## Notes / answers from Ming
- 2026-12-08 — Ming: AI photo fill and AI suggestions still work on production since 2026-12-01; create this ticket and do it before the release; default shared-key model `gemini-3.5-flash-lite` (recommended option).
- 2026-12-11 — Ming: "duyệt hết, theo mặc định". Plan approved (2026-12-11, batch 2026-12-11-1). Q1–Q6 take the plan defaults.

## Handoff

### 2026-12-11 — claude — DONE
- Agent calls: 5 + 1 web-fetch, tokens ~383k total (software-architect×1 59k, planner×1 91k, implementer×1 89k, reviewer×1 70k, security-ai-generated-code-auditor×1 63k, web-fetch×1 10k; models: agent defaults).
- Done: consult, plan (approved by Ming 2026-12-11, batch 2026-12-11-1, all defaults), implement attempt 1, review PASS (no 🔴), PR https://github.com/mmlabs-online/TuDoCuaTui/pull/130.
- In progress / next: Ming merges (High). Before the release: AC5 real call and live-doc re-read (see PR "Needs Ming's decision").
- Gotchas: ai.google.dev is not reachable from the cloud session and no Gemini key is set, so live-doc facts use the approved pessimistic defaults. DB tests ran on a local Postgres 16 (`/usr/lib/postgresql/16/bin`, trust auth → `migrate.cli` wrong-password test fails locally only).
