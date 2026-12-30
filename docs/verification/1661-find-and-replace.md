# Find and replace like VS Code (issue 1661)

Run on Linux x86_64 with Bun 1.4.5, Git 2.56.1, Google Chrome 151 (the screen
tests on the pinned 159.0.8154.112), and
WebKitGTK:

- Before any change, the tests of search in files and of the editor's and
  diff's search (7 files): 130 pass, 0 fail.
- `bun run test tests/worktree-text-replace.test.ts`, on real temporary
  repositories: listed matches alone change, a byte order mark and CR LF
  endings stay, a changed file and a link are left alone, and the index
  bytes, refs, and HEAD are as before.
- `bun run test tests/find-replace-browser.test.ts`, over the mock engine:
  14 pass, 0 fail. Its first 13 passed three times in a row, and on WebKit
  with `bun run test:webkit`.
- `bun run test` on 131 test files covering the touched code: 2154 pass, 1
  skip, 5 fail. The failures expected the rail and Settings, Editor without
  their new entries. After updating them, those files pass.
- `bun run test tests/screens-settings-browser.test.ts`: 20 pass, 0 fail.
  The new group is below the fold, so the kept image of Settings, Editor
  is unchanged.
- `bun run test:change --quick`: 582 pass, 1 skip, 0 fail. It left 849
  files to CI.
- `bun run typecheck`, `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: warn, exit 0. No
  complexity, duplication, or dead code introduced. One styling note: a
  font size in styles.css that the new import moved down a line.
- `bun run check:build`: passes, with the window's chunk size limit raised
  from 3200 to 3250 kB. `origin/main` then built a 3189.75 kB chunk, and
  this change's own code adds about 21 kB.
- Not tried: the built desktop app, Windows, macOS, a paired phone, and the
  full suite.

After rebasing onto `origin/main` at issue 1636 (conflicts only in the two
platform gap lists, keeping both sides' rows):

- `bun run test` on 35 files (this change's tests, the engine contract,
  the store, the side panel's order and rail, the palette, Settings and its
  screens, and the diff's and editor's search): 1039 pass, 1 skip, 0 fail.
- `bun run typecheck`, `bun run typecheck:desktop`,
  `bun run check:fallow:quick`, the fallow audit (warn, exit 0, as above),
  and `bun run check:build`: pass. The window's chunk is 3212.86 kB.

A screenshot of the mock app then showed the find bar's Close wrapping to
its own line beside the arrow, and a preview's replacement cut off in the
side panel. Both fields beside the arrow are now narrower, and a preview
keeps 12 characters before its match instead of 24. After that,
`bun run test` on the Search view, find and replace browser, theme, phone
appearance, desktop stylesheets, and editor and diff search files (7): all
pass.

The pre-push audit, which measures coverage from the related tests without
the browser ones, then found new functions no such test ran, and one test of
the Workflows view that expected the rail without Search. Their logic moved
into pure functions, and `tests/search-view-panel.test.tsx` draws the view
and runs the store over the mock engine. After that `bun run check:audit`
passes.

After rebasing again, onto issue 1626 (conflicts in the Windows gap list and
in the engine contract's list of methods, keeping both sides):
`bun run test` on the engine contract, engine drift, this change's tests, and
the force push tests (12 files): 575 pass, 1 skip, 0 fail.
`bun run typecheck`, `bun run typecheck:desktop`, and `bun run check:build`
pass.

After rebasing onto issue 1618 (conflicts in the Windows gap list, the two
lists of methods beside the engine core, and the chunk size limit, which
`main` had set to 3220 kB): `bun run test` on 20 files (the engine contract
and core, this change's tests, the store, and the Remotes section's): 838
pass, 1 skip, 0 fail. `bun run typecheck` and `bun run typecheck:desktop`
pass. The window's chunk is 3223.35 kB, so the limit stays at 3250.


After rebasing onto issue 1668 (a conflict in the Windows gap list alone,
keeping both rows): `bun run test` on 9 files (the engine contract, this
change's tests, and the ones issue 1668 changed): 427 pass, 1 skip, 0 fail.
`bun run typecheck`, `bun run typecheck:desktop`, and `bun run check:build`
pass.

After rebasing onto issue 1674, with no conflicts, this change's two lines
of platform gaps moved into `docs/windows-gaps/` and `docs/macos-gaps/`.

After review comments on how it looked, and a picture of VS Code's widget to
match, the editor's find with Find and replace on became that widget: a box
over the top right of the text, with Match case, Whole word, regular
expression, Preserve case, and Find in selection, in the file tab and the
Uncommitted diff. Regular expressions were outside issue 1661 and are now in
the editor's find, not in the Search view. The Search view got its switches
inside the field, file icons, count badges, a diff's colors in the preview,
and row buttons that show on hover. With the setting off the bar and its
stylesheet are as on `main`. Two review rounds then fixed, among others: Find in selection staying on in
a new diff editor, so that Replace all changed the whole file; the editable
diff marking matches without the switches; single Replace repeating or
skipping a match; and a pattern taking line breaks it did not name. `bun run
test` on 55 files (this change's tests, the editor's and diff's, theme, phone
appearance, and desktop stylesheets): 1269 pass, 1 skip, 0 fail. `bun run
test tests/find-replace-browser.test.ts` and `bun run test:webkit` on it: 18
pass each. `bun run check:audit` and `bun run check:build` pass. Headless
Chrome reports no pointer that can hover, so screenshots add that rule by
hand, and hiding the row buttons is not covered by a test.

After rebasing onto issues 1607 and 1654 (conflicts in the engine's method
lists, the dialog names, and the preferences test, keeping both sides):
`bun run test` on 58 files: 1243 pass, 1 skip, 0 fail. Both type checks pass.
`main` alone builds a 3216.68 kB chunk and this branch 3251.08 kB, so the
limit is now 3270 kB.
