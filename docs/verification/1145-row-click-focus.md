# Choosing a worktree's row shows its Workspace tab, with the keyboard in its session (issue 1145)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and headless Google Chrome
151.0.7922.137, over the mock engine.

## Commands

- `bun run test tests/focus-return-browser.test.ts
  tests/review-chip-click-browser.test.ts tests/review-mark-store.test.tsx
  tests/session-restore.test.tsx`: 84 pass, 0 fail.
- The rest that covers the row, the palette, and the store:
  `bun run test tests/adopt-worktree.test.tsx
  tests/agent-worktree-rows.test.tsx tests/app-shell.test.tsx
  tests/chop-run.test.tsx tests/chops-panel.test.tsx
  tests/command-palette.test.tsx tests/fetch-store.test.tsx
  tests/palette.test.ts tests/picked-worktrees.test.tsx
  tests/pull-request-markers.test.tsx tests/repository-groups-sidebar.test.tsx
  tests/row-activity-marks.test.tsx tests/row-progress.test.tsx
  tests/run-chop.test.tsx tests/sidebar-icons-ui.test.tsx
  tests/sidebar-reveal.test.tsx tests/sync-action-ui.test.tsx
  tests/terminal-redraw.test.ts tests/waiting.test.tsx
  tests/working-agents.test.tsx tests/worktree-menu.test.tsx
  tests/worktree-row-parts.test.tsx tests/worktree-row.test.tsx
  tests/store.test.ts tests/workspace-tab-keyboard-browser.test.ts
  tests/jump-focus-browser.test.ts tests/sidebar-reveal-browser.test.ts
  tests/sidebar-row-width-browser.test.ts tests/worktree-tags-browser.test.ts`:
  730 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no
  introduced issues.

After the review, a plain click on a row's second line puts the keyboard on
the row's button first, so a session started later in a worktree with none
does not find it free:

- `bun run test tests/focus-return-browser.test.ts
  tests/review-chip-click-browser.test.ts tests/worktree-row.test.tsx
  tests/worktree-row-parts.test.tsx tests/picked-worktrees.test.tsx
  tests/issue-board.test.tsx tests/sidebar-row-width-browser.test.ts
  tests/worktree-tags-browser.test.ts tests/sidebar-reveal-browser.test.ts
  tests/review-mark-store.test.tsx tests/session-restore.test.tsx`: 206 pass,
  0 fail.
- `bun run typecheck`, `bun run check:fallow:quick`, and the audit again: no
  errors, no issues, exit 0.
- Without that focus, the new test of a second-line click in a worktree with
  no session failed (23 pass, 1 fail in the focus file).

## That the tests catch it

- With the row's old `onSelect`, the two browser files gave 15 pass, 10 fail.
  The click on another row from the Workspace tab passed there: it already
  worked and had no test. The modified clicks passed there too.
- With `select` and then `showTab("workspace")` in place of the one update,
  the two tests that a review round is not seen on the way failed.
- With `showTab("workspace")` and then `select`, the test that the worktree
  left behind keeps its chip asleep failed.

## Not tried

- The built desktop app, WebKit, Windows, macOS, and the full suite.
