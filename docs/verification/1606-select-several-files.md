# Select several changed files and act on them together (issue 1606)

Run on Linux x86_64 with Bun 1.5.0 and Git 2.98.0. Browser tests ran over
the mock engine; the discard of several groups also ran on a real temporary
repository.

The issue asked for checkboxes and a bar. After a mock of those, its owner
chose VS Code's way instead: Ctrl+click and Shift+click, with the selected
rows keeping the list's highlight. The rules follow VS Code's own list
(`listWidget.ts` and `scmViewPane.ts` of its main branch).

## Commands

- `bun run test` with every `tests/changes*` and `tests/discard*` file,
  `stage-files`, `commit-box*`, `screens-desktop-browser`,
  `mock-file-changes`, `webkit-tests`, and `desktop-stylesheets`: 392 pass,
  1 fail, 32 files. The Rebase screen differs by 31 pixels, as the record of
  issue 1620 says it does on this machine without that change. No kept
  screen changed.
- `bun run test:webkit tests/changes-selection-browser.test.ts`: 7 pass, 0
  fail. `tests/discard-files-browser.test.ts` passed there too.
- `bun run typecheck`, `bun run check:fallow:quick`, and
  `bun run check:build`: exit 0.
- `bunx --no-install fallow audit --base origin/main`: exit 0. It first
  refused two functions as too complex; they are split.

## Seen

Screenshots of the browser with three files selected, their right-click menu,
and the dialog for files of three groups with its three commands.

## Not tried

The built desktop app, Windows, macOS, and the full suite, which CI runs.

## The first push

The hook's measured audit refused it: three functions that only browser tests
ran scored over its limit. Which files a key takes is a pure function now
(`rowKeyWrite`), and the menu's actions are tested without a window. Run again
after that: `bun run test` of `changes-selection`, `changes-selection-browser`,
`changes-list-parts`, `stage-files`, and the three discard files of the view:
92 pass, 0 fail.

A second push was refused for one of the three, still too complex; it is split
too, and the same files were run again: 92 pass, 0 fail.

## After rebasing onto the menu of a branch (issue 1613)

Uses its shared `openRowMenu` now. The same files, with `branch-menu` and
`branch-menu-browser`, `bun run typecheck`, `bun run check:build`, and the
audit ran again and pass.

CI then failed one test of `changes-selection-browser`: it switched worktrees
on a 100 ms timer, which a slow runner missed. It waits for each switch now.

## After rebasing onto dialogs that fit their content (issue 1485)

The Discard dialog says what happens to every group, and what else is lost,
above the lists, which have no height of their own now. Seen with 5 files and
with 45: the warnings stay in view and the body scrolls. 28 test files,
`dialog-fit-browser` with them: 368 pass, 1 fail, the Rebase screen as above.
In WebKit, `changes-selection-browser`, `discard-files-browser`, and
`dialog-fit-browser`: 23 pass. Typecheck, both Fallow checks, and
`check:build`: exit 0.
