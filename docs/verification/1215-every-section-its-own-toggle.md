# Every section of the Changes view gets its own toggle (issue 1215)

Run on Linux x86_64 with Bun 1.5.0, Git 2.98.0, Timber 0.5.9, and WebKitGTK 2.54.6. Browser tests ran on Chrome unless said otherwise.

- `bun run typecheck`: no errors. `bun run check:fallow:quick`: no issues found.
- `bun run test tests/changes-sections.test.tsx tests/changes-panel.test.tsx tests/review-notes.test.tsx tests/layout.test.ts tests/app-shell.test.tsx tests/store.test.ts tests/preferences.test.ts tests/settings-search-format.test.ts tests/webkit-tests.test.ts tests/shell.test.ts`: 407 pass, 0 fail.
- `bun run test tests/engine-contract tests/engine-drift.test.ts tests/commit-history.test.ts tests/commit-graph-store.test.ts tests/commit-graph-render.test.tsx tests/commit-graph-format.test.ts tests/base-refs.test.ts`: 423 pass, 1 skip, 0 fail. `tests/commit-history.test.ts` counts the Git runs of each section on a real repository: Stashes runs only `git stash list`.
- One file each: `tests/changes-sections-browser.test.ts` 11 pass, `tests/review-panel-browser.test.ts` 6 pass, `tests/commit-box-browser.test.ts` 8 pass, `tests/commit-graph-browser.test.ts` 12 pass, `tests/side-panel-rows-browser.test.ts` 5 pass, `tests/settings-layout-browser.test.ts` 10 pass, `tests/settings-search-browser.test.ts` 10 pass, `tests/chops-panel-browser.test.ts` 21 pass; 0 fail in each.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-desktop-browser.test.ts`: `changes.png` and `diff.png` changed, by the four new headings; both were looked at. The Rebase screen differs from its kept image by 31 pixels on this machine, and by the same 31 on `main` without this change, so its image was left as it was. `tests/screens-settings-browser.test.ts`: no image changed.
- On WebKitGTK, `xvfb-run -a -s "-screen 0 1920x1200x24" bun run test:webkit <file>`: `tests/commit-box-browser.test.ts` 8 pass, `tests/review-panel-browser.test.ts` 6 pass. `tests/changes-sections-browser.test.ts`: in its first run, started without `-a` beside the other two, the WebKit page ended in the middle (8 pass, 3 fail); then three runs with `-a`: 11 pass, 0 fail in each.

## After the audit and a second look

- `bunx --no-install fallow audit --base origin/main`: first exit 1, for one introduced finding, the complexity of `WorktreeChanges`; after the footer's count moved into `changesFooter`, exit 0.
- An open section kept two rows from 800 pixels of window down, which pushed headings out of sight where all six still fit. It now does so from 690 pixels down. New cases: all six open at 768 and 700 pixels, and the mouse wheel over a heading and over rows at 600.
- `bun run test tests/changes-sections-browser.test.ts`: 12 pass, 0 fail, on Chrome and on WebKitGTK. Again on Chrome: `tests/review-panel-browser.test.ts` 6 pass, `tests/commit-box-browser.test.ts` 8 pass, `tests/commit-graph-browser.test.ts` 12 pass; 0 fail in each. On WebKitGTK `tests/commit-box-browser.test.ts` 8 pass, 0 fail.
- `tests/review-panel-browser.test.ts` on WebKitGTK failed at times with "the note was kept", a step in the diff, while other tests ran beside it. Three runs here and three on `main` without this change, one of each at a time, gave the same: 4 pass and 2 fail in the first, then 6 pass, 0 fail twice.
- The Layout section's description in Settings no longer says it chooses what the Changes view shows, so `tests/screens/settings-layout.png` changed too. It, `changes.png`, and `diff.png` were taken again and looked at.

- `bun run check:audit`, as the pre-push hook runs it: first 8054 pass, 12 skip, 1 fail. `tests/theme.test.ts` lists the custom properties the stylesheet may use, and the footer's three were not in it. With them added, `bun run test tests/theme.test.ts` passes.

## Measured in the sample page

Heights in pixels in a window 1400 wide, in the feature worktree, with no notes and an empty commit box. Each section's height includes its heading (29 to 36).

| Window | Files | Footer | First start: Graph, Review | All six open, each | Footer scrolls |
|---|---|---|---|---|---|
| 900 | 169 | 385 | 161, 103 | 51 to 75 | no |
| 768 | 160 | 262 | 67, 74 | 42 to 49 | no |
| 700 | 130 | 224 | 48, 55 | 35 to 42 | no |
| 600 | 130 | 124 | 78, 36 | 36 to 78 | yes |
| 420 | 74 | 66 | 78, 36 | 36 to 78 | yes |

## The ⋯ menu stays open, after a rebase onto issue 1451

Showing or hiding a section in the ⋯ menu now leaves it open, with the keyboard on that entry. Rebased onto `417b8ab4`; the conflicts were in `docs/design.md` and the props of `SidePanel.tsx`.

- `bun run test tests/changes-sections-browser.test.ts`: 13 pass, 0 fail, on Chrome and on WebKitGTK. A new case clicks several sections in one open menu, then closes it with ⋯, a press outside, and Change base….
- `bun run test tests/changes-sections.test.tsx tests/changes-panel.test.tsx tests/bots-panel.test.tsx tests/theme.test.ts tests/commit-graph-render.test.tsx`: 111 pass, 0 fail.
- `bun run typecheck`: no errors.

Rebased again onto `816e3993` (issue 1213). `tests/screens/diff.png` was taken again and looked at, and `tests/theme.test.ts` lists both changes' properties. On Chrome, one file each: `tests/changes-sections-browser.test.ts` 13 pass, `tests/review-panel-browser.test.ts` 6 pass, `tests/commit-box-browser.test.ts` 8 pass, `tests/commit-graph-browser.test.ts` 12 pass, `tests/diff-edit-browser.test.ts` 18 pass; 0 fail in each.

## Not tried

- The built desktop app, macOS, and Windows.
- The full test suite, which CI runs.
