# The assignee button keeps the keyboard while it assigns (issue 1013)

## Cause

The app was at fault. Enter in the Assign to menu gave the keyboard back to
the assignee button, and the assignment then set `disabled` on that button.
A browser takes the keyboard off a disabled button and does not give it back
when the button is enabled again. The row and its button were not replaced.
The details panel's Priority, Sprint, Milestone, and Labels chips did the
same.

How soon the browser does it differs. On a page with one focused button that
is then disabled:

- Chrome 151: `document.activeElement` is already `body` on the next line.
- Chrome 158: it is still the button after a microtask and a timeout, and
  `body` two animation frames later.

CI passed because its Chrome is 158 and the mock engine answers at once: the
test read the focus before a frame had taken it away. A real `timber` update
runs far longer than a frame, so the keyboard was lost there in both.

## Machine

Linux x86_64 (Pop!_OS 24.04), Bun 1.4.5, Git 2.43.0, Timber 0.5.6.

Browsers: Google Chrome 151.0.7922.137, Chrome for Testing 158.0.8127.88
(the version of Google Chrome on the `ubuntu-24.04` image 20261129.29 that
[this CI run](https://github.com/Coding-M8s/timber-app/actions/runs/51965693989)
used, and where the old test passed), and WebKitGTK 2.52.6.

## Before the fix

- `bun run test tests/issue-assign-browser.test.ts`, the test as it was:
  Chrome 151, 1 pass and 1 fail in each of 3 runs (the focused element had no
  `data-test`); Chrome 158 (`CHROME_BIN`), 2 pass and 0 fail.
- `tests/issue-assign-browser.test.ts` and `tests/issue-fields-browser.test.ts`
  with the new checks, which hold the update: 2 pass and 3 fail on Chrome
  151, on Chrome 158, and with `bun run test:webkit`. The 3 failures are the
  focus on the List's button, the details panel's button, and the Milestone
  chip.

## After the fix

- `bun run test tests/issue-assign-browser.test.ts tests/issue-fields-browser.test.ts`:
  5 pass and 0 fail, in each of 3 runs on Chrome 151 and once on Chrome 158.
- `bun run test:webkit tests/issue-assign-browser.test.ts tests/issue-fields-browser.test.ts`:
  5 pass, 0 fail. CI does not run these two files on WebKit.
- `bun run test tests/issue-assign-view.test.tsx tests/issue-fields-view.test.tsx tests/issue-fields-format.test.ts tests/issue-details-browser.test.ts tests/issue-labels-more-browser.test.ts tests/issue-moves-browser.test.ts tests/issues-board-views-browser.test.ts tests/webkit-tests.test.ts`:
  55 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main --coverage coverage/coverage-final.json`,
  with the coverage of the three view and format files above: no introduced
  issues, exit 0.

Not tried: macOS, Windows, the built desktop app, a screen reader, the full
suite. Not covered: a card's "Assign to me" is still `disabled` while it
assigns, so after a failed assignment it probably loses the keyboard too.
