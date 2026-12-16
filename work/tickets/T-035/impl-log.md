## Attempt 1 — 2026-12-16

### Files touched
| File | Required because |
|---|---|
| `src/index.css` | Added `.dark .outfit-color-swatch, .dark .choice-chips i, .dark .dots i { border-color: color-mix(in srgb, var(--text) 45%, transparent); }` after `.outfit-color-swatch` (color-mix is already used in the file). Light mode untouched (all selectors `.dark`-scoped). |

### Tests added / changed
- None (CSS only; jsdom cannot see CSS). One-off Playwright check, not committed.

### Playwright check (one-off)
The picker needs the Node API (R1), so I used the fallback from the plan: static pages with the exact markup of ColorPicker, Editor colour chip and ItemCard dots, loading the old CSS (`git show HEAD:src/index.css`) and the new built CSS (`pnpm build`). Viewport 390x844, deviceScaleFactor 1. Script and output in `/tmp/claude-0/s/667705193634/scratchpad/t035/` (`run.js`, `{old,new}-{light,dark}-{on,off}.{html,png}`), e.g. `/tmp/claude-0/s/667705193634/scratchpad/t035/new-dark-on.png`.

Computed `border-color` (1px) of the Đen swatch; chip background in parentheses:
| State | old | new |
|---|---|---|
| light, unchecked | rgb(232,224,210) (chip rgb(255,253,248)) | same |
| light, checked | rgb(232,224,210) | same |
| dark, unchecked | rgb(52,72,63) (chip rgb(28,42,36)) | rgb(255 248 235 / 0.45) |
| dark, checked | rgb(52,72,63) | rgb(255 248 235 / 0.45) |

`.choice-chips i` and `.dots i`: light unchanged (rgba(0,0,0,.15) and .14, in both old and new); dark old rgba(0,0,0,.14-.15), dark new rgb(255 248 235 / 0.45).
Contrast (dark): the 0.45 border blends to about rgb(130,135,126) on chip bg rgb(28,42,36), ratio about 4.1:1 (needs 3:1); about 4.3:1 against the Đen fill #242321. Old border was about 1.5:1. Visual check of the dark screenshot: outline clearly visible on the Đen swatch, editor chip and card dot.

### Checks (actual output summary)
- typecheck: pass (tsc app + server)
- format:check: pass ("All matched files use the correct format")
- test: first run 1 failed | 3009 passed | 515 skipped; the failure was the known flake TryOnPanel.test.tsx "slow note"; re-run of that file passes (see summary)
- build: pass

### Out-of-plan files
None.

### Follow-ups (noticed, not done)
- None.

### Scope self-check
- Could the diff be smaller? No.
- Diff size: +5 / -0 lines (src/index.css)
