# Pin worktrees and filter the sidebar (issue 848)

Run on Linux x86_64 with Bun 1.4.5 and Google Chrome 151.0.7922.137, against
the mock engine. No real repository and no desktop build were run.

## Which filters existed first

Before the change the sidebar had one filter: the typed "Filter worktrees"
box, which matches a row's label (`sidebarView` in
src/mainview/components/Sidebar.tsx). The issues board's quick filters are
another thing, on the board. So all four filters of the menu (Hide snoozed
worktrees, Hide the primary checkout, Only worktrees created with Timber,
Only detached HEAD) and Clear are new.

## Commands

- Before the change, `bun run test tests/layout.test.ts tests/saved-layout.test.ts tests/shortcuts.test.ts tests/worktree-menu.test.tsx tests/agent-worktree-rows.test.tsx tests/repository-order.test.ts tests/sidebar-arrangement.test.ts tests/working-agents.test.tsx tests/sidebar-picks.test.ts`:
  214 pass, 0 fail, across 9 files. `bunx --no-install fallow audit --base origin/main`: exit 0, no changed files.
- After the change, `bun run test tests/layout.test.ts tests/saved-layout.test.ts tests/shortcuts.test.ts tests/shortcuts-section.test.tsx tests/worktree-menu.test.tsx tests/worktree-menu-parts.test.ts tests/agent-worktree-rows.test.tsx tests/repository-order.test.ts tests/sidebar-arrangement.test.ts tests/working-agents.test.tsx tests/sidebar-picks.test.ts tests/palette.test.ts tests/palette-split.test.ts tests/command-palette.test.tsx tests/workspace-keys.test.ts tests/settings-search-format.test.ts tests/settings-search-view.test.tsx tests/repository-groups-sidebar.test.tsx tests/repository-section-parts.test.ts tests/worktree-row.test.tsx tests/worktree-row-parts.test.tsx tests/sidebar-look.test.ts tests/sidebar-reveal.test.tsx tests/shell.test.ts tests/preferences.test.ts tests/settings-parse.test.ts tests/window-memory.test.ts tests/repository-list.test.ts tests/force-pushes.test.ts tests/agent-worktrees-store.test.tsx tests/sidebar-parts.test.ts tests/store.test.ts tests/sidebar-pins.test.ts tests/sidebar-filters.test.ts tests/sidebar-filter-menu.test.tsx`:
  826 pass, 0 fail. After the review fixes below, the same command: 819 pass,
  0 fail, across 35 files (the first run also named a file that the second
  left out).
- The tests of other files that import a changed module, `bun run test tests/adopt-worktree.test.tsx tests/app-shell.test.tsx tests/bot-runner.test.ts tests/bots.test.ts tests/changes-panel.test.tsx tests/chop-options.test.ts tests/chop-run.test.tsx tests/chops-panel.test.tsx tests/custom-filters-board.test.tsx tests/editor.test.ts tests/event-hub.test.ts tests/files-panel.test.tsx tests/issue-board.test.tsx tests/issue-board-views.test.tsx tests/launch-listing.test.ts tests/phone-moves.test.ts tests/port-addresses-store.test.ts tests/port-addresses.test.ts tests/quick-filters-board.test.tsx tests/repository-agents.test.tsx tests/repository-menu.test.tsx tests/reviews-seen.test.ts tests/run-chop.test.tsx tests/saved-filters-board.test.tsx tests/settings-on-saved.test.ts tests/sidebar-icons-store.test.ts tests/sidebar-icons.test.ts tests/sidebar-state.test.ts tests/sidebar-tags.test.ts tests/slack-items.test.ts tests/terminal-redraw.test.ts tests/uninstall.test.ts tests/waiting.test.tsx tests/webkit-rendering.test.ts tests/worktree-tags.test.ts tests/worktree-tags-ui.test.tsx`:
  839 pass, 0 fail, across 36 files.
- `bun run test tests/sidebar-pointer-browser.test.ts tests/sidebar-row-width-browser.test.ts tests/sidebar-reveal-browser.test.ts`:
  16 pass, 0 fail. After the review fixes, with tests/screens-desktop-browser.test.ts
  added: 27 pass, 0 fail.
- `bun run test tests/screens-desktop-browser.test.ts` failed on 10 screens
  that show the sidebar: the Filters button now sits between the filter box
  and Refresh, so the box is narrower. The difference images showed only
  that area. `bun run test:screens:update` then passed, 30 pass, 0 fail, and
  updated the 10 kept images.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues. A first run failed on a repeated body in the store's
  `moveWorktree` and `stepWorktree` and a higher complexity in the menu's
  entry; both were folded into helpers (`moveInBlock`, `entryRole`).

## Review fixes

A separate review found: a top-level row hidden by a menu filter but shown
for its agent worktrees kept its list folded, so nothing showed why it was
there; its list now opens on the rows that pass
(tests/agent-worktree-rows.test.tsx). The key and palette row of Hide
snoozed worktrees gained tests (tests/workspace-keys.test.ts). Pins are
now dropped against the rows shown after a full read, so a newer read of
one repository wins. Comments and design.md were brought in line.

## What the tests check

- tests/sidebar-pins.test.ts: pinned rows first, each block in its saved
  order; the end of the pinned block is before the first row that is not
  pinned; a place in the other block is refused; Alt+Up and Alt+Down stop
  at a block's edges.
- tests/store.test.ts, "pinned worktrees and the sidebar's filters": Pin and
  Unpin change the top-level order; a pinned row's move saves the whole
  order pinned first; moves across blocks and past their edges ask nothing;
  a read that lists a repository without a pinned worktree drops its pin,
  and a read Timber failed keeps them; the filters and the shortcut's
  toggle change the layout.
- tests/layout.test.ts: pins kept by repository, dropped on the last unpin,
  by `keepListedPins` and by `forgetRepository`; unreadable pins and filters
  fall back to none; tests/layout.test.ts and tests/saved-layout.test.ts
  round-trip pins and filters through the settings file and a restart.
- tests/sidebar-filters.test.ts: each filter's rule, their combination, the
  menu's entries and Clear, the button's name, the empty sidebar's words,
  and that a worktree hidden by a filter still counts among the title bar's
  working agents.
- tests/sidebar-filter-menu.test.tsx draws the app: the button's count, a
  filter hiding the primary checkout while the Issues row stays and rows
  stop saying they move, the note when every row is hidden, and a pinned
  row drawn first with its mark and "Pinned.".
- tests/repository-groups-sidebar.test.tsx: a menu filter hides a group with
  no match and leaves folded groups folded.
- tests/worktree-menu.test.tsx, tests/repository-section-parts.test.ts: Pin
  and Unpin in a row's menu only where the row can be pinned, acting at once.
- tests/shortcuts.test.ts, tests/shortcuts-section.test.tsx: the new
  shortcut has no key by default and shows in Settings, Shortcuts, Sidebar.

## Not tried

- The desktop build, a real repository, and any platform but Linux.
- Dragging a pinned row by hand in the app; the drop places are covered by
  the pure tests above and the existing pointer tests.
- The full suite, which CI runs.

## After CI

CI's first run failed four browser tests that list a row's menu or the
Shortcuts groups: tests/sync-action-browser.test.ts (Pin now sits before
Tag) and tests/settings-shortcuts-browser.test.ts (the new Sidebar group).
Their expectations were updated, and
`bun run test tests/sync-action-browser.test.ts tests/settings-shortcuts-browser.test.ts`
gave 16 pass, 0 fail.

The second run's fallow job, which measures coverage, found `menuOpener` in
Sidebar.tsx above the CRAP limit after its new Filters branch. It became a
table of one opener per kind of menu (`MENU_OPENERS`). `bunx --no-install
fallow audit --base origin/main` exit 0, and `bun run test
tests/repository-groups-sidebar.test.tsx tests/sidebar-filter-menu.test.tsx
tests/repository-menu.test.tsx` 53 pass, 0 fail. The same run's webkit job
failed on a WebDriver `ECONNRESET` in tests this change does not touch; it
had passed on the first run.
