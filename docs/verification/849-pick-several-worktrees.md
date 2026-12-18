# Select several worktrees and act on all (issue 849)

Run on Linux x86_64 (kernel 7.2) with Bun 1.4.5, Git 2.43.0, and Google
Chrome 151.0.7922.137 for the browser tests. Nothing was run on macOS or
Windows; the browser tests skip Windows, and Cmd-click on macOS is covered
only by the pure test of `pickModeOf`.

## Tests

- `bun run test` with these files and `tests/webkit-tests.test.ts`, after the final review's and CI's fixes: 649 pass,
  0 fail, across 39 files.
  - `tests/sidebar-picks.test.ts`
  - `tests/picked-worktrees.test.tsx`
  - `tests/picked-worktrees-browser.test.ts`
  - `tests/adopt-worktree.test.tsx`
  - `tests/agent-worktree-rows.test.tsx`
  - `tests/app-shell.test.tsx`
  - `tests/backups-store.test.tsx`
  - `tests/clean-up-merged-group.test.tsx`
  - `tests/clean-up-merged.test.tsx`
  - `tests/clean-up-merged-browser.test.ts`
  - `tests/clean-up-merged-group-browser.test.ts`
  - `tests/dialogs-parts.test.tsx`
  - `tests/done.test.ts`
  - `tests/fetch-store.test.tsx`
  - `tests/phone-rows.test.tsx`
  - `tests/pull-request-markers.test.tsx`
  - `tests/repository-groups-sidebar.test.tsx`
  - `tests/row-activity-marks.test.tsx`
  - `tests/row-agents-fit.test.tsx`
  - `tests/row-progress.test.tsx`
  - `tests/sync-action-ui.test.tsx`
  - `tests/terminal-sessions.test.ts`
  - `tests/worktree-menu.test.tsx`
  - `tests/worktree-menu-parts.test.ts`
  - `tests/worktree-row-parts.test.tsx`
  - `tests/worktree-row.test.tsx`
  - `tests/worktree-tags.test.ts`
  - `tests/session-sleep.test.ts`
  - `tests/sleep-window.test.tsx`
  - `tests/sleeping-row-marks.test.tsx`
  - `tests/pane-saves.test.ts`
  - `tests/sidebar-pointer-browser.test.ts`
  - `tests/sidebar-row-width-browser.test.ts`
  - `tests/sidebar-look.test.ts`
  - `tests/worktree-order-browser.test.ts`
  - `tests/worktree-order-mock.test.ts`
  - `tests/menu-tooltips-browser.test.ts`
  - `tests/desktop-stylesheets.test.ts`

New: `tests/sidebar-picks.test.ts` (picking rules, menu, words),
`tests/picked-worktrees.test.tsx` (Done with losses and a refusal, nested
rows, Snooze and Wake with one failure each, the picked row's look), and
`tests/picked-worktrees-browser.test.ts` (Ctrl-click, Shift-click, Escape,
plain click, Ctrl+Enter, the picked menu, drag with picks, the Delete key's
confirm with the page at the window's height, and Delete while rows are
picked).

## WebKit

- `bun run test:webkit tests/picked-worktrees-browser.test.ts`: 6 pass,
  0 fail, on WebKitGTK here. It is listed in `NOT_ON_WEBKIT_YET` with
  `NOT_STEADY_IN_CI`, as the other tests of focus and drag are.
- `bun run test tests/webkit-tests.test.ts`: 2 pass, 0 fail.

## Checks

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: exit 0, no dead code.
- `bunx --no-install fallow audit --base origin/main`: exit 0. The new
  dialog is routed in `dialogFor`, not as one more case of `otherDialog`,
  whose CRAP score CI's `check:fallow` had found over the limit with it.
- The audit as CI runs it, with the coverage CI's test shards measured
  (`gh run download`, `bun scripts/lcov-to-istanbul.ts`, then
  `bunx --no-install fallow audit --base origin/main --coverage coverage/coverage-final.json`):
  no finding introduced by this change. Its first run flagged the row's key
  handler and the Delete key's, which browser tests alone covered; their
  decisions moved into `rowKeyHandler` and `runDeleteKey`, tested in
  `tests/sidebar-picks.test.ts`. `coverage/` was deleted after.
- No em dash (U+2014) in the added lines of `git diff`: a count of 0.

## Not checked

- The desktop build was not run, so Escape and Delete reaching the sidebar
  after a pick in WebKitGTK is checked only through the Chrome browser test.
