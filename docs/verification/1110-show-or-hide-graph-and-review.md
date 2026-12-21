# Show or hide Graph and Review in the Changes view (issue 1110)

Run on Linux x86_64 with Bun 1.4.5 and Git 2.56.1, Google Chrome 157.0.8103.78 for the browser tests. Every command went through `one-check.sh`, with one worker (`--parallel=1`) and one browser test file at a time.

- `bun run typecheck`: printed `tsc --noEmit` and no errors.
- `bun run test tests/changes-sections.test.tsx tests/preferences.test.ts tests/review-notes.test.tsx tests/changes-panel.test.tsx tests/settings-search-format.test.ts --parallel=1`: 146 pass, 0 fail. The restart is in `tests/preferences.test.ts`, on a settings file read again by a new holder.
- `bun run test tests/webkit-tests.test.ts tests/shell.test.ts tests/editor.test.ts tests/open-in-editor.test.tsx tests/commit-graph-store.test.ts --parallel=1`: 105 pass, 0 fail.
- `bun run test tests/changes-sections-browser.test.ts --parallel=1`: first 7 pass, 1 fail: the entry of a hidden Review was heard as "Review , 1 review note". The comma went, and then: 8 pass, 0 fail.
- `bun run test tests/changes-sections.test.tsx tests/review-notes.test.tsx --parallel=1`, after that fix and one more test of the diff's Review button: 60 pass, 0 fail.
- One file each: `tests/settings-layout-browser.test.ts` 10 pass, `tests/review-panel-browser.test.ts` 6 pass, `tests/settings-search-browser.test.ts` 10 pass, `tests/commit-graph-browser.test.ts` 4 pass, `tests/side-panel-rows-browser.test.ts` 5 pass, `tests/screens-desktop-browser.test.ts` 11 pass, `tests/chops-panel-browser.test.ts` 21 pass; 0 fail in each.
- `TIMBER_UPDATE_SCREENS=1 bun run test tests/screens-settings-browser.test.ts --parallel=1`: 19 pass. Only `tests/screens/settings-layout.png` changed, by the section's description; it was looked at.
- `bun run check:fallow:quick`: no issues found. `bunx --no-install fallow audit --base origin/main`: no introduced issues in 33 changed files.
- `gates.sh`: no SPLIT and no LIKELY line.

## Measured in the sample page

Heights in a window of 1400 by 900 pixels, in the feature worktree, with no notes:

| Shown | Files | Graph | Review |
|---|---|---|---|
| Graph and Review | 382 | 211 | 103 |
| Graph | 486 | 211 | none |
| Review | 594 | none | 102 |
| Neither | 697 | none | none |

With both shown the view is as it was: `tests/screens-desktop-browser.test.ts` compares it with the kept image `tests/screens/changes.png`, which did not change, and the new styles match only when a section is hidden.

The ⋯ menu was away from its button in this Chrome before this change: with the side panel on the left, the button ended at 319 pixels and its menu at 1355. Both now end at the same pixel, on either side.

## After the review

The headings' menu, and every other menu of its kind, now also opens at the pointer in an engine where the side panel holds fixed boxes, which the test imitates with `contain: layout` on the panel. Then:

- `bun run typecheck`: no errors.
- `bun run test tests/changes-sections-browser.test.ts --parallel=1`: 8 pass, 0 fail.
- On WebKitGTK 2.54.2, whose window is too small here for the sample page without a larger screen: with `weston --backend=headless --width=1920 --height=1200 --idle-time=0 --xwayland` running, `DISPLAY=:1 bun run test:webkit tests/changes-sections-browser.test.ts --parallel=1`: 8 pass, 0 fail.
- One at a time: `tests/chops-panel-browser.test.ts` 21 pass, `tests/folder-actions-browser.test.ts` 5 pass, `tests/worktree-tags-browser.test.ts` 14 pass; 0 fail in each.
- `bun run test tests/webkit-tests.test.ts tests/changes-sections.test.tsx --parallel=1`: 15 pass, 0 fail. `gates.sh`: no SPLIT and no LIKELY line.

## After the rebase on issue 838

- `bun run typecheck`: no errors.
- `bun run test tests/preferences.test.ts tests/editor.test.ts tests/open-in-editor.test.tsx tests/shell.test.ts tests/webkit-tests.test.ts --parallel=1`: 136 pass, 0 fail.
- `bun run test tests/changes-sections.test.tsx tests/review-notes.test.tsx tests/settings-search-format.test.ts tests/settings-layout-browser.test.ts --parallel=1`: 100 pass, 0 fail.
- `tests/changes-sections-browser.test.ts`: 8 pass, 0 fail. `tests/screens-settings-browser.test.ts`: 19 pass, 0 fail.

CI's desktop job failed once, on the commit before the rebase, in `tests/desktop-panes.test.ts`, "an asleep tab dragged to another pane": `undefined is not an object (evaluating 'chipOf(state, chip.id).box')`. From the code, the test could take the left shell's tab for the agent's: it looks asleep, under an id of its own, until the page has its session. The test now waits until only one tab in the left pane is asleep. A first version waited for one in both panes, which failed in CI, since the right shell stays asleep until it is shown. The test was not run here, as it needs `xvfb-run`; CI runs it.

## Not tried

Other platforms, the full suite, the desktop build, a hand run in the app, and a real screen reader. The roles, the checked state, and the names a screen reader gets were read from the page.
