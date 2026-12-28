# Edit a file right in its Uncommitted diff (issue 1213)

Run on Linux x86_64 with Bun 1.5.0, Git 2.98.0, Chromium 159, and
WebKitGTK's MiniBrowser under Xvfb. The browser tests run the app over the
mock engine; saving and reading staged files run on real temporary
repositories.

## Commands

- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bun run check:audit` (the related tests with measured coverage, no browser
  tests), before the last review fixes: 11956 pass, 31 skip, 1 fail across 632
  files, and no finding in the changed source files; one warning, in a test's
  helper, which the audit does not gate. The one that failed, "one whose
  subfolder is gone comes back in the worktree, and says so (issue 953)" in
  `tests/terminals.test.ts`, failed the same way on a clean copy of
  `origin/main` here: `/bin/sh` is bash 5.3 on this machine, which ends
  bracketed paste before the folder it prints. The test no longer asks for the
  folder at the start of its line, and passes.
- `git push`, whose hook runs the same audit on the final code: 11957 pass, 0
  fail, and the audit passed.
- `bun run test` with the 39 browser test files that show a diff, a file tab,
  or the Changes view: 322 pass, 0 fail.
- The phone's diff, Changes, live changes, search, history, and sideways
  browser tests: 73 pass, 0 fail.
- The screenshot tests: 30 pass, 1 fail. "Rebase" differs by 31 pixels, as it
  does on a clean copy of `origin/main` here. The kept image of a diff opened
  from Changes was taken again: one bracket after a tab is drawn a fraction of
  a pixel over, and nothing else changed.
- `tests/diff-edit-browser.test.ts` on WebKit
  (`TIMBER_APP_TEST_BROWSER=webkit` under `xvfb-run`): 17 of 18 pass. Ctrl+F
  from the text fails there: MiniBrowser takes the key before the page hears
  it while the keyboard is in editable text, as it does in the file tab's own
  test. WebKit found a real fault, fixed here: "Save over it" left out what
  was typed in the last moment before the click, which stayed unsaved.
- `bun run test:webkit tests/diff-search-browser.test.ts`: 7 pass, 0 fail. In
  `tests/search-files-browser.test.ts` and `tests/review-panel-browser.test.ts`
  one test each failed on WebKit; the same two files have four failures
  between them on a clean copy of `origin/main` here.

## What the tests check

- `tests/diff-with-unstaged.test.ts`, on real repositories: an edit saved over
  a staged file leaves the index the same, byte for byte, is listed as
  unstaged, and shows in the staged file's diff; also before the first commit
  and for a staged rename.
- `tests/engine-contract/`: both engines answer a staged file's diff with its
  unstaged edits, and which lines are not staged.
- `tests/diff-draft.test.ts`: what can be edited and why not, which tabs hold
  a draft, and which steps would drop it.
- `tests/diff-plan.test.ts`, `tests/line-match.test.ts`,
  `tests/diff-editor-state.test.ts`, `tests/diff-editor-events.test.ts`, and
  `tests/two-editors.test.ts`: how the text is laid out in the diff, what is
  drawn, what a line number does, that an edit reaching lines not shown shows
  them, and that a file's tab and diff share one draft.
- `tests/diff-edit-browser.test.ts`, with real clicks and keys: click, type,
  and save in Unified and Split, undo after the save, live line numbers, a
  staged file in both views, a deleted file's reason, notes and a drag of the
  `+` while text is unsaved, Alt+Down and Escape, the question before the next
  file, Ctrl+F, search in files, copy on select, a change on disk, the file's
  tab beside its diff, a new file, a file that leaves the list while it is
  edited, Close and Compare with asking first, and that the window keeps its height.
- Typing in a diff of 19,000 lines, near its middle: 1 to 2 ms for each key in
  Chromium, and 33 ms for the longest frame when typing pauses and the whole
  file is laid out again.
- `tests/phone-changes-params.test.ts`: a phone never asks for a staged file's
  unstaged edits.

The tests of the read-only drawing (Split, colors, copy on select) now compare
with the base, where diffs are still drawn that way.

## Not tried

- The desktop build, macOS, and Windows. So Ctrl+F from the text has not been
  seen in the app's own window.
