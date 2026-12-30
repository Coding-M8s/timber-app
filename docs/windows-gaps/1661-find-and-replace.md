# Find and replace like VS Code (issue 1661)

- **Try:** Ctrl+H and the replace row in a file with CR LF endings and a byte
  order mark, and in the Uncommitted diff. In the Search view, replace one
  match, one file, and all of them, with one file open with unsaved edits and
  one changed outside the app, which are both to be skipped.
- **Start at:** `src/bun/worktree-text-replace.ts`, [Design](../design.md)
- **Tests that skip Windows:** the real repository suite of
  `tests/worktree-text-replace.test.ts`, whose link and stand-in Git cases need
  a symbolic link and a shell script, and
  `tests/find-replace-browser.test.ts`.
