# Every section of the Changes view gets its own toggle (issue 1215)

Run on Linux x86_64 with Bun 1.5.0, Git 2.98.0, Timber 0.5.9, and WebKitGTK 2.54.6. Browser tests ran on Chrome unless said otherwise.

- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues found.
- `bun run test tests/changes-sections.test.tsx tests/changes-panel.test.tsx tests/review-notes.test.tsx tests/layout.test.ts tests/app-shell.test.tsx tests/store.test.ts tests/preferences.test.ts tests/settings-search-format.test.ts tests/webkit-tests.test.ts tests/shell.test.ts`: 407 pass, 0 fail.
- `bun run test tests/engine-contract tests/engine-drift.test.ts tests/commit-history.test.ts tests/commit-graph-store.test.ts tests/commit-graph-render.test.tsx tests/commit-graph-format.test.ts tests/base-refs.test.ts`: 423 pass, 1 skip, 0 fail. `tests/commit-history.test.ts` counts the Git runs of each section on a real repository: Stashes runs only `git stash list`.
- One file each: `tests/changes-sections-browser.test.ts` 11 pass, `tests/review-panel-browser.test.ts` 6 pass, `tests/commit-box-browser.test.ts` 8 pass, `tests/commit-graph-browser.test.ts` 12 pass, `tests/side-panel-rows-browser.test.ts` 5 pass, `tests/settings-layout-browser.test.ts` 10 pass, `tests/settings-search-browser.test.ts` 10 pass, `tests/chops-panel-browser.test.ts` 21 pass; 0 fail in each.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-desktop-browser.test.ts`: `changes.png` and `diff.png` changed, by the four new headings; both were looked at. The Rebase screen differs from its kept image by 31 pixels on this machine, and by the same 31 on `main` without this change, so its image was left as it was. `tests/screens-settings-browser.test.ts`: no image changed.
- On WebKitGTK, `xvfb-run -a -s "-screen 0 1920x1200x24" bun run test:webkit <file>`: `tests/commit-box-browser.test.ts` 8 pass, `tests/review-panel-browser.test.ts` 6 pass. `tests/changes-sections-browser.test.ts`: in its first run, started without `-a` beside the other two, the WebKit page ended in the middle (8 pass, 3 fail); then three runs with `-a`: 11 pass, 0 fail in each.

## Measured in the sample page

Heights in a window of 1400 by 900 pixels, in the feature worktree, with no notes: the footer is 385 pixels. With Graph and Review open, Graph has 161 and each folded heading 30. With all six open each has 51 to 75 pixels, heading included, and no heading is out of sight.

## Not tried

- The built desktop app, macOS, and Windows.
- The full test suite, which CI runs.
