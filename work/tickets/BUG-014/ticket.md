# BUG-014: "−1" wear button is enabled at 0 wears and still sends a request

| Field | Value |
|---|---|
| Type | bug |
| State | MERGED |
| Severity | S3 |
| Priority | P2 |
| Size | XS |
| Areas | ui |
| Gate | none |
| Found in | v0.3.1 (production) |
| Introduced in | unknown |
| Depends on | — |
| Needs Ming | — |
| Attempts | 1 |
| Created | 2026-11-20 |
| Claimed by | — |
| PR | https://github.com/mmlabs-online/TuDoCuaTui/pull/123 |

## Report
UAT of production v0.3.1 (2026-11-20, `work/uat/2026-11-20-uat-v0.3.1.md`, UAT-5). On a test item with
"Đã mặc 0 lần", "−1" was enabled. Each click sent a request to `/api/items/:id/wear` (seen in the resource timing) and
nothing changed. The count correctly never went below 0.

## Environment
- Production v0.3.1, Chrome desktop.

## Steps to reproduce
1. Open an item with "Đã mặc 0 lần".
2. Click "−1".

## Expected
- "−1" is disabled when the wear count is 0, and no request is sent.

## Actual
- Enabled; a no-op request is sent.

## Root cause
**Confirmed**: `src/features/items/Editor.tsx:328` renders `<Btn onClick={() => onWorn(-1)}>−1</Btn>` with no
`disabled` condition.

## Scope
- Disable "−1" when `item.wearCount === 0`.

## Out of scope
- The server-side wear endpoint.

## Acceptance criteria
- [ ] A regression test reproduces the bug: it fails on `main` before the fix and passes after
      (e.g. `Editor.test.tsx` › "−1 is disabled at 0 wears").
- [ ] The expected behaviour above holds.
- [ ] All checks pass.

## Technical notes
- Files: `src/features/items/Editor.tsx`, its test. Hotspot: BUG-015 edits the same wear box.

## Notes / answers from Ming

## Handoff
- 2026-11-20 — claude — recorded from the v0.3.1 UAT; record branch `bug/BUG-010`, record PR opened by Ming (no `gh` on this device)

### 2026-11-23 — claude — DONE
- Done: consult (frontend-developer), plan, implement (attempt 1): `disabled={item.wearCount <= 0}` on "−1" + 3 tests; regression test failed on main before the fix; reviewer PASS. Branch `ticket/BUG-014` pushed.
- In progress / next: no GitHub CLI or MCP on this machine; Ming opens the PR from `ticket/BUG-014` with the body in `work/tickets/BUG-014/pr.md`, then the PR URL goes into this ticket.
- Gotchas: BUG-015 / BUG-016 edit the same Editor files; rebase them onto this.

### 2026-12-03 — claude (PR opened on request)
- Done: merged latest main into the branch; checks re-run green (Postgres included); PR https://github.com/mmlabs-online/TuDoCuaTui/pull/123 opened by the agent.
- Next: Ming reviews and merges.
