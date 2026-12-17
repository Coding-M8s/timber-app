# Open file and diff tabs come back after a restart (issue 909)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.43.0, against in-memory
`sessions.json` text and the mock engine, and against temporary
`sessions.json` files through the main process's `createSessionLayout`.

## Commands

- `bun run test tests/doc-restore.test.ts tests/doc-tabs-restart.test.ts tests/file-image-browser.test.ts tests/file-viewer-module.test.ts tests/file-viewer-parts.test.ts tests/file-viewer.test.tsx tests/focus-rings.test.ts tests/line-blame-browser.test.ts tests/markdown-tables-browser.test.ts tests/mock-terminals.test.ts tests/new-file-browser.test.ts tests/outside-file-browser.test.ts tests/pane-saves.test.ts tests/saved-chips.test.ts tests/saved-doc-tabs.test.ts tests/saved-panes.test.ts tests/saved-sessions-parse.test.ts tests/session-layout-panes.test.ts tests/session-layout-running.test.ts tests/session-layout-split.test.ts tests/session-layout.test.ts tests/session-naming.test.ts tests/session-restore.test.tsx tests/session-sleep.test.ts tests/sleeping-chip-window.test.tsx tests/sleeping-row-marks.test.tsx tests/sleep-window.test.tsx tests/store.test.ts tests/terminal-sessions.test.ts tests/terminals-kept.test.ts tests/terminals.test.ts tests/text-editor-browser.test.ts tests/text-editor-keyboard-browser.test.ts tests/doc-tabs.test.tsx tests/tiling-layout.test.ts tests/changes-tab.test.tsx`:
  895 pass, 0 fail, across 36 files.
- After the review fixes, `bun run test tests/saved-doc-tabs.test.ts tests/doc-restore.test.ts tests/doc-tabs-restart.test.ts tests/pane-saves.test.ts tests/saved-panes.test.ts tests/session-layout-panes.test.ts tests/saved-sessions-parse.test.ts tests/terminal-sessions.test.ts tests/session-layout.test.ts tests/mock-terminals.test.ts tests/arena-sessions.test.ts`:
  314 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced
  issues in the changed files.

## What the tests check

- `tests/saved-doc-tabs.test.ts`: a kept file tab, a file outside the
  worktree, and a diff tab read back as written, and untrusted ones (empty,
  multi-line, NUL, too long, unknown change area) are none; two file tabs in
  one pane stay two tabs; a worktree with only file tabs is kept with no
  sessions; a shown tab that is gone is not shown; a pane of 50 sessions and
  50 file tabs keeps its layout, and file tabs past the limit are left out;
  the save writes file and diff tabs beside session indexes, and a
  worktree whose session ended keeps its file tab; a forgotten worktree, or
  one the window reports with no tab, leaves the save; a save that would
  pass the file size limit is written without file and diff tabs and keeps
  all 200 worktrees' sessions.
- `tests/session-layout-panes.test.ts`, the main process: kept file and
  diff tabs are written with the layout, a worktree with only them is kept
  across a load, and a forgotten one loses them; a moved worktree's layout
  goes along without its file and diff tabs.
- `tests/doc-restore.test.ts`: a kept path opens through the same checks
  as a file opened by name, and one that steps out, or is not where it was
  kept as leading, opens no tab; the tabs open as kept tabs in layout order,
  the one that showed shows, unless the person already chose a tab there; a
  tab open already (after a hand-over) is not opened twice; a restored
  worktree whose tabs did not open is reported with no layout.
- `tests/doc-tabs-restart.test.ts`, quit to launch through the mock engine:
  kept file tabs are saved by path in their panes with the tab that
  showed, and a preview tab is not; after a restart they come back in their
  panes and places, the same tab shows, and the files are read; a file that
  is gone is left out with no message and the next save forgets it; a gone
  file that showed gives way to another tab; a diff tab comes back in its
  pane and closes with no message once its change is not listed, also
  when the change was gone before the launch (at the first read of the
  changes); a
  missing, damaged, or newer save opens no tab and says nothing; a
  worktree with only file tabs is saved, and its saved tabs go when the
  worktree is gone at the next launch.

## Not tried

- A desktop build, and a real quit and restart of the desktop app.
- Windows and macOS.
- The full test suite (CI runs it).
