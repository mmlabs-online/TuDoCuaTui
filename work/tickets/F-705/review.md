## Attempt 1 — 2026-12-11
Verdict: PASS

Scope used: acceptance criteria as amended by the dated lines under "Notes / answers from Ming" in `ticket.md` (Claude SVG only; redraw with spike-v1; extra demo of 5 items; OpenAI 3D try-on tests; Ming chose OpenAI 3D try-on; closed without blind scoring, so the gate was not applied). Where the feature list or D58 say something different, that is listed under "Needs Ming" below and does not block this review.

### Checks (run by reviewer)
- `pnpm format:check`: exit 0, "All matched files use the correct format", 407 files.
- `pnpm typecheck`: exit 0 (`tsc --noEmit && tsc -p tsconfig.server.json`).
- `pnpm test`: exit 0.
- `pnpm build`: exit 0, "built in 415ms".
- These match what impl-log.md reports for phase 2 (all four exit 0).

### Acceptance criteria (as amended)
- [x] AC1: the same 10 items were run with Claude SVG, and Gemini was not run (Ming, 2026-12-11 later). Evidence: the scratchpad `ledger.jsonl` (26 lines) has 10 v0 and 10 v1 Claude calls, all HTTP 200 with `end_turn`, plus 5 calls tagged `extra`. The only Gemini line is item 1, HTTP 429 at cost 0, which matches `result.md` "Scope note" and "Gemini". I recomputed every per-call cost as usage × $4/$20 per MTok and each one matches the tables in `result.md`. Totals: v0 $0.3038/0.3039, v1 $0.7906, extra $0.4255. The v1 thinking tokens add up to 7,902, which matches impl-log's "about 7.9k".
- [x] AC2: blind scoring was waived by Ming ("Chốt luôn, không chấm", 2026-12-11). The blind sheet was still built correctly: `blind-sheet.md` has codes S01–S10, text names only and no model names, and it is clearly marked "Not scored". The key stays in the scratchpad. The wording conflict is under Needs Ming.
- [x] AC3: score, cost and recommendation are recorded. There is no score, because scoring was waived (`result.md` "Scores"). For Claude, the cost comes from the live page: the scratchpad `pricing/cl-pricing.html.txt` shows "Opus 5.5 … $4 / MTok $20 / MTok", which matches `result.md` "Pricing". For OpenAI, the try-on usage in `tryon/{E4,A,B,C}.json` matches the try-on table exactly: image/text in 208/121, 208/200, 1770/253, 1798/255, and 1132 out each time. I recomputed the costs as 0.0362, 0.0366, 0.0494 and 0.0496, total about $0.172. Each JSON shows size 1024x1536, quality medium, background opaque, PNG. The summary spend adds up: 0.05 + 0.304 + 0.791 + 0.426 + 0.172 ≈ $1.74, written as "about $1.75". The recommendation is stated as Ming's choice, not as a measured gate result. The OpenAI rates are from 2026-12-08 and were not checked again today; `result.md` says so plainly (see Issue 1).
- [x] AC4: the gate is recorded as "not applied" with Ming's quote (`result.md` "Gate", "Summary"). Nothing was written to `work/decisions.md`.
- [x] AC5: transparency and size limits are recorded (`result.md` "Transparency", "Sizes", "F-708 / F-709 / F-710 and F-708.2 limits"). SVG is natively transparent, with corner alpha 0 on all 15 rasters. Try-on output is an opaque scene. Input long edge is at most 292 px and never upscaled. Output is 1024x1536 PNG of about 1.7 MB, and the need for compression is noted for F-708.4.
- [x] AC6: no spike code or key is committed. `git diff --name-only origin/main...HEAD` lists only `work/ming-todo.md` and six files under `work/tickets/F-705/`. There is no binary (numstat has no `-` rows), no package or lockfile change, and nothing in `server/`, `src/`, `db/` or `spikes/`. The secret grep (`sk-…`, `AIza…`, `x-goog-api-key:`, `x-api-key:`, `Bearer <token>`) over the branch diff finds only prose that names headers (plan.md and impl-log.md), with no values.

Scope: all changed files are either in the plan's file list or are workflow files. `ticket.md` and `work/ming-todo.md` were changed by orchestrator commits (86aecc9, 62506e6, eb7e5e6). `consult-software-architect.md` is the reused consult. No High path was touched, so Gate `none` holds.

### Issues
#### Issue 1 — 🟡 should-fix — cost evidence for the recommended provider
- **Where**: `work/tickets/F-705/result.md:125`, `result.md:139`
- **Expected**: AC3 says "cost per image from the live pricing page" for the recommended provider.
- **Actual**: the OpenAI rates ($8 image in / $5 text in / $30 out per MTok) were read on 2026-12-08 and not re-read today. This is disclosed, and it is listed as Needs Ming item 4.
- **Fix instruction**: no rework needed for this ticket. Ming confirms the live OpenAI price, together with the training-exclusion terms, before the new decision that replaces D58. Keep Needs Ming item 4 in the PR body.

#### Issue 2 — 🟡 should-fix (orchestrator, not the implementer) — stale Ming todo
- **Where**: `work/ming-todo.md` M-41 line: "blind scoring still pending".
- **Expected**: after "close without blind scoring", M-41 should say that scoring was waived, or be ticked as closed by Ming.
- **Actual**: it still says scoring is pending.
- **Fix instruction**: the orchestrator updates the M-41 note when it records the PR (for example "2026-12-11: closed without blind scoring; gate not applied"), or leaves it to Ming as listed in Needs Ming item 3.

### Rules (CLAUDE.md)
No violations found. R7: only ticket files and workflow files changed. R3 and secrets: no key values in the diff. R8: checks green, and no pure logic was added to the repo. R1, R2, R4, R5, R6 and R9 do not apply (no app code).

### Blockers from review agents
None. No review trigger path was changed.

### Needs Ming (wording conflicts; flagged, not blocking)
1. `docs/feature-list.md:294-297` (F-705) still says "Gemini and OpenAI" and has the 8/10 blind gate. D58 (`work/decisions.md:67`) says Gemini + Claude SVG with OpenAI dropped, and that the gate applies to each. The ticket Goal and AC1 say "both Gemini and Claude". The outcome is Claude SVG only, unscored, followed by OpenAI 3D try-on. A new decision is needed to replace or amend D58.
2. The dependency lines `docs/feature-list.md:465-468` ("F-705 pass → F-708/F-709; fail → F-710") are now undefined, because the gate was not applied. Ming needs to say explicitly what happens to F-708, F-709 and F-710. F-708 (sticker pipeline, transparency) and F-709 (avatar plus layered compositor) were designed around stickers and need a re-plan for per-outfit full-scene renders. The M4 milestone wording (`docs/feature-list.md:60`, "chibi viewing") also changes.
3. D53 credits ("draw or redraw a sticker 10") were priced per sticker. A try-on render costs about $0.036–0.050 per outfit, and reference-image calls cost more (`result.md:126-132`). The credit unit needs a decision.
4. D54: photos (blurred, at most 292 px) went to Anthropic and OpenAI on test keys whose training-exclusion terms this spike did not verify. There were also no idempotency keys on these calls (`result.md:151`). Ming should confirm the account terms before any real user photo is sent.

### Nits (do not block)
- `result.md:98` ("Cumulative spike spend about $1.14") and `result.md:155` ("about $1.57") are intermediate cumulative figures. Next to the Summary's $1.75 they read as inconsistent; labelling them "at that point" would help.
- `result.md:13` "OpenAI was dropped (D58)" reads oddly next to the OpenAI recommendation; prefix it with "At the time,".
- `result.md:124`: the per-call garment instructions for try-on A/B/C were not saved, so the renders cannot be reproduced exactly. The F-708 re-plan should save prompts verbatim.
- The Ming note and summary call these "3 outfits", while the try-on section counts 4 paid calls (E4 test + A/B/C). Both are correct, but the difference is easy to misread.

### Follow-ups (out of scope)
- In the F-708 re-plan, define the try-on storage format and size (WebP/JPEG compression of the ~1.7 MB PNG), the footwear handling, and how the character reference is stored per user.
- If Claude SVG stays as a fallback, apply the composite findings (`result.md:160-163`): a border-free variant, one garment per sticker, fixed canvas anchors, and honoured translucency.
