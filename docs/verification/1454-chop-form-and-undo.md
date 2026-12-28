# The chop form's own view, and Undo for a delete (issue 1454)

Run on Linux x64 (7.3.11-1-omarchy) with Bun 1.5.0. The browser tests run over the
mock engine.

- `bun run test tests/chop-undo.test.ts tests/chop-editor-parts.test.ts
  tests/chops-panel*.test.ts tests/chops-panel*.test.tsx tests/chop-sounds.test.tsx
  tests/chop-card.test.tsx tests/chops-section.test.tsx tests/worktree-menu*.test.ts*
  tests/new-workflow.test.tsx tests/desktop-stylesheets.test.ts
  tests/side-panel-format.test.ts tests/bots-panel.test.tsx
  tests/changes-panel.test.tsx tests/files-panel.test.tsx`: 359 pass, 0 fail.
  `tests/chop-undo.test.ts` is new: Undo puts back the chop's text, place, star, sound, and place in Recent, and
  keeps what changed in between.
- `bun run test tests/chops-panel-browser.test.ts tests/chops-groups-browser.test.ts
  tests/chops-search-browser.test.ts tests/chops-order-browser.test.ts
  tests/chops-card-browser.test.ts tests/settings-chops-browser.test.ts`: 72 pass,
  0 fail. New here: from the last of twelve chops in a low window, the back button,
  Cancel, and Escape each return to the same scroll position with the keyboard on the
  chop, and the page stays the window's height; More options stays as it was left
  while the panel is hidden; a half typed form survives another repository and saves
  for its own; Undo brings a deleted chop back in its place; a delete that cannot be
  saved says why; and the panel's rail covers neither the toast nor the menu.
- `bun scripts/test-webkit.ts tests/chops-panel-browser.test.ts`, on WebKitGTK under
  xvfb: 27 pass, 0 fail. One run beside a build had failed: the list came back at its
  place, and WebKit then scrolled it to its top. Going in and out of the form for 40
  seconds with the browser held to two cores (`taskset -c 0,1`) showed it 11 times of
  235. With a body of its own for the form, 0 times of 232.
- `bun run check:build`, `bun run typecheck`, `bun run check:fallow:quick`, and
  `bunx --no-install fallow audit --base origin/main`: pass.
- `bun run test tests/bots-browser.test.ts tests/workflows-browser.test.ts
  tests/side-panel-rail-browser.test.ts tests/side-panel-rows-browser.test.ts
  tests/menu-tooltips-browser.test.ts tests/screens-desktop-browser.test.ts
  tests/run-chop-browser.test.ts`: 65 pass, 2 fail. One expected the old "Asks first."
  text; updated, `tests/menu-tooltips-browser.test.ts` is 7 pass, 0 fail. The other is
  the Rebase screen, 31 pixels off its kept image, as recorded for an unchanged `main`
  on this machine in 1451-chop-card.md.
- After a last change to the panel's Escape key and one more test (Undo brings a starred
  chop back as a tile in its slot, with its sound): `bun run test
  tests/chops-panel-browser.test.ts tests/side-panel-rail-browser.test.ts
  tests/bots-browser.test.ts tests/commit-graph-browser.test.ts`, 69 pass, 0 fail, and
  `bun scripts/test-webkit.ts tests/chops-panel-browser.test.ts`, 28 pass, 0 fail.
- `bun run test tests/screens-settings-browser.test.ts
  tests/screens-phone-browser.test.ts tests/phone-chops-browser.test.ts`: 27 pass,
  0 fail.
- The form, the menu, and the Undo toast were compared by eye with the mock's, with 12
  chops, in the dark and light themes. No desktop build was run.
- `bun run check:audit`, after moving three decisions of the panel to pure functions with
  unit tests: passes, 4751 tests of the related files. On that code the chops panel's five
  browser test files are 70 pass, 0 fail, and WebKit is 28 pass, 0 fail.
