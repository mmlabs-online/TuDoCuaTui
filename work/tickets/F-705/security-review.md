# Security review — F-705

## Attempt 1
Verdict: PASS, no blockers (no 🔴).

Changed files (orchestrator ran `git diff --name-only origin/main...HEAD`): work/ming-todo.md and work/tickets/F-705/{blind-sheet,consult-software-architect,impl-log,plan,result,ticket}.md — markdown only.

- 🟢 No secret values committed; keys appear only by name (`F705_ANTHROPIC_KEY`) or as proxy-injected network secrets (ticket.md:62,66,74; plan.md:13,32,64,67,178; consult:18). ming-todo.md hits at :85, :221 are older tickets with placeholders.
- 🟢 No raw provider responses, images or request headers committed; artifacts referenced by scratchpad path only; blind-sheet.md has text names only.
- 🟢 No personal data committed (garment descriptions only; generated character).
- 💭 result.md:57-66 lists short SHA-256 prefixes of prepared images (not reversible); ticket.md:66 / plan.md:13 include the scratchpad path with the session id.
- 🟡 D54 training exclusion unverified for Anthropic and OpenAI, both of which received item photos (result.md:52,139,151). M-42 covered "the shared provider account", not the spike test keys. Fix: make it a hard pre-condition in the decision replacing D58 — no user photo to OpenAI until Ming confirms data-use/retention terms (incl. abuse-monitoring retention on /v1/images/edits) and a spend cap.
- 🟡 The try-on direction sends more data than D54 assumed (risks for the re-plan, not defects here): (1) faces — production has no blur step; decide browser crop/blur, garment-only rule, or an explicit notice; (2) several photos + a character reference per call — define the per-outfit cache key, per-user scope and render storage; (3) a user-uploaded self reference would be likeness/biometric data — needs its own decision; (4) D54/D56 notice must name OpenAI and the outfit-render flow; (5) no idempotency key on these calls — confirm for /v1/images/edits or plan a server-side dedupe/ledger guard.
- 🟡 Spike keys and photos outlive the spike: the OpenAI and Gemini network secrets and `F705_ANTHROPIC_KEY` remain usable by any session on the TuDoCuaTui environment; Ming's photos and raw responses remain in the session scratchpad (not committed). Fix: Ming-todo to revoke/rotate the three spike keys unless promoted under the new decision; delete scratchpad inputs*, prepared*, raw/ when no longer needed.
- 💭 The 2026-12-08 OpenAI call (pre-D58 order slip) is disclosed (impl-log.md:13, result.md:151).

Follow-ups: new decision replacing D58 (provider, terms verified, face handling, per-outfit cache key, notice wording); rotate/revoke spike keys and clean the scratchpad; update feature-list F-705 and ticket Goal/AC1.
