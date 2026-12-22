# Deleting several of your reviews together (issue 1184)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and the installed Chrome or
Chromium the test helper picks, against the mock engine.

## Commands

- `bun run test tests/reviews-group.test.tsx tests/reviews-group-browser.test.ts tests/settings-buttons-browser.test.ts tests/settings-buttons-dark-browser.test.ts tests/settings-buttons-dark-wide-browser.test.ts tests/settings-buttons-light-browser.test.ts tests/settings-buttons-light-wide-browser.test.ts tests/settings-timber-browser.test.ts tests/settings-search-browser.test.ts tests/store.test.ts tests/mock.test.ts tests/desktop-stylesheets.test.ts tests/screens-settings-browser.test.ts`:
  244 pass, 0 fail, across 13 files.
- `bun run typecheck` and `bun run check:fallow:quick`: no errors, no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0. It warns that
  two blocks of `ReviewsGroup.css` repeat declarations of other groups.

After the review's small fixes (the toast's words when the repository left
the list, and a test of a late answer):

- `bun run test tests/reviews-group.test.tsx tests/reviews-group-browser.test.ts tests/store.test.ts`:
  146 pass, 0 fail, across 3 files.
- Typecheck, `check:fallow:quick`, and the audit again: the same results.

CI's first run failed `tests/webkit-tests.test.ts`: the new browser test was
in neither of the WebKit lists.

- `bun run test:webkit tests/reviews-group-browser.test.ts`: 2 pass, 1 fail.
  The failure is the page laid out 360 pixels wide, which MiniBrowser's
  window does not go down to, so the file is in `NOT_ON_WEBKIT_YET` with
  that reason.
- `bun run test tests/webkit-tests.test.ts`: passes with the file listed.

## What the tests check

- `tests/reviews-group.test.tsx`: no box ticked at first and the button off
  at none; the question names each ticked branch and its command and no
  other; progress, with ticks and delete buttons off, also in a reopened
  Settings; each problem's branch and reason. Over the mock, one run with a
  refused, a failed, and a deleted review; one deletion at a time; an answer
  that never came; and a repository removed during a run.
- `tests/reviews-group-browser.test.ts`: in a real browser, only the ticked
  reviews are deleted and the list is read once after; closing Settings
  during a run does not stop it, and a toast reports it; the question fits a
  window 360 pixels wide.

## By hand

Looked at screenshots of the question and of a run that ended with a failure,
900 pixels wide in the dark theme.

## Not tried

- A real Timber, review remote, or pull request host.
- The desktop build, Windows, macOS, and the full suite.
