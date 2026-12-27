# A sleeping chip chosen during another start wakes (issue 1400)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and Google Chrome 151:

- Before the fix, `bun run test tests/session-restore.test.tsx` with the new
  tests: 52 pass, 3 fail. The chip did not wake after a chop, after a review
  agent, or after a new terminal.
- `bun run test` with `tests/agent-marks-browser.test.ts`,
  `tests/arena-sessions.test.ts`, `tests/chop-run.test.tsx`,
  `tests/doc-restore.test.ts`, `tests/phone-arenas-real.test.ts`,
  `tests/rebase-dialog.test.tsx`, `tests/repository-agents.test.tsx`,
  `tests/review-notes.test.tsx`, `tests/saved-chips.test.ts`,
  `tests/session-restore.test.tsx`, `tests/sleeping-chip-browser.test.ts`,
  `tests/sleeping-chip-window.test.tsx`, `tests/sleeping-row-marks.test.tsx`,
  `tests/sleep-window.test.tsx`, `tests/terminal-panel-parts.test.ts`,
  `tests/terminal-sessions.test.ts`, `tests/terminal-store.test.tsx`,
  `tests/terminal-view-parts.test.ts`, and `tests/tiling-parts.test.ts`: 447
  pass, 0 fail.
- The browser test for this issue fails when the Workspace tab does not count a
  waiting wake as starting: no terminal takes the keyboard.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: passes with warnings.
- Not tried: a desktop build, Windows, macOS, the full suite.

After rebasing onto the doc tabs module (issue 1401), which conflicted on one
import line in `store.ts`:

- `bun run test tests/session-restore.test.tsx tests/terminal-sessions.test.ts tests/chop-run.test.tsx tests/review-notes.test.tsx tests/sleeping-chip-browser.test.ts tests/doc-restore.test.ts tests/doc-tabs-module.test.ts`:
  229 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bunx --no-install fallow audit --base origin/main`: passes with warnings.
