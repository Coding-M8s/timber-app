# Pane layout survives a restart (issue 840)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, against temporary
`sessions.json` files and the mock engine.

## Commands

- `bun run test tests/saved-panes.test.ts tests/session-layout-panes.test.ts tests/pane-saves.test.ts tests/arena-sessions.test.ts tests/saved-chips.test.ts tests/saved-sessions-parse.test.ts tests/session-layout-running.test.ts tests/session-layout-split.test.ts tests/session-layout.test.ts tests/session-sleep.test.ts tests/terminal-sessions.test.ts tests/terminals-kept.test.ts tests/terminals.test.ts tests/tiling-keys.test.ts tests/tiling-layout.test.ts tests/tiling-parts.test.ts tests/doc-tabs.test.tsx tests/session-restore.test.tsx tests/sleeping-chip-window.test.tsx tests/sleeping-row-marks.test.tsx tests/sleep-window.test.tsx`:
  660 pass, 0 fail, across 21 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no finding
  in the changed files and none worse than on `origin/main`.

## What the tests check

- Reading a saved layout: a layout the app wrote reads back as it was;
  missing, malformed, or too deeply nested layouts read as none; a tab of a
  session that is not there leaves its pane, an empty pane closes, and the
  sizes still fill the area; a split left with one pane is that pane; a
  layout of one pane is not expanded (`tests/saved-panes.test.ts`).
- In `sessions.json`: tab indexes follow the sessions kept when one cannot be
  read; an unreadable layout is left out while the sessions are still read;
  a file from before has none; the layout is written on its own line and
  reads back.
- The save in the main process (`tests/session-layout-panes.test.ts`): the
  reported layout is written as indexes; an ended session leaves its pane; a
  layout the window has not reported is kept from the file, and a report
  replaces it; a forgotten worktree's layout is not saved again; a closed
  sleeping chip leaves its pane; an untrusted report is dropped with no
  warning; a moved worktree's layout goes along. A guest that took over keeps
  the layouts its window reported and the owner's for the rest
  (`tests/session-layout-running.test.ts`).
- The window (`tests/pane-saves.test.ts`): file and diff tabs are left out
  of a report; a restored layout's panes, tab order, pins, and expanded pane
  come back, following the chips there are; a worktree split in this run
  keeps its own panes; a pinned tab that wakes keeps its pin and place; a
  stale tab is not doubled by a rename; with the mock engine, a first run's
  split, pin, and expanded pane are saved at quit and come back on the next
  launch, a woken chip is saved again in its place, snoozing a worktree of
  three sessions keeps both panes, and a file without `panes` shows one pane
  with no message. A removed or lost worktree forgets its layout, and an
  arena winner on the move keeps it (`tests/terminal-sessions.test.ts`).

## Not tried

- The desktop build and a real restart of the app; Windows and macOS.
- The full test suite (CI runs it).
- `reportPanes` has no case in `tests/engine-contract/`: the saved sessions
  live in `createSessionLayout`, which `createEngineCore` does not include,
  as with `forgetSavedSessions`, `dropSavedSession`, and `setSnoozed`.
