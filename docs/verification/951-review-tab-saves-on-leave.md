# The Review tab saves a note or an answer when it is left (issue 951)

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and Google Chrome
151.0.7922.137 (the browser `tests/support/browser.ts` found), over the
mock engine.

## Commands

- `bun run test tests/app-shell.test.tsx tests/doc-tabs-restart.test.ts tests/file-viewer.test.tsx tests/quit-guard.test.ts tests/review-artifact-format.test.ts tests/review-link-store.test.tsx tests/review-mark-store.test.tsx tests/review-saves-browser.test.ts tests/review-tabs.test.ts tests/review-tab-view.test.tsx tests/review-tab-browser.test.ts tests/review-link-browser.test.ts tests/review-chip-click-browser.test.ts tests/session-restore.test.tsx tests/shutdown.test.ts tests/terminal-store.test.tsx tests/waiting.test.tsx tests/workspace-hooks.test.tsx tests/store.test.ts`:
  360 pass, 0 fail, across 19 files. After the final review's fixes, the
  same command: 363 pass, 0 fail, across 19 files.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0 (pass), no
  finding introduced and none made worse in the changed files. The first
  run warned that the store's `update` grew more complex; the check moved
  into `settleUnsaved`, and the next run was clean.

- After CI's fallow job (with coverage) scored the hook's `onBlur` CRAP 30
  at 0% tested, as browser tests give no coverage: the check moved into a
  pure `leavesGroup` with `tests/review-typed-text.test.ts`.
  `bun run test tests/review-typed-text.test.ts tests/review-saves-browser.test.ts tests/webkit-tests.test.ts`:
  11 pass, 0 fail. `bun run typecheck`: no errors.
  `bunx --no-install fallow audit --base origin/main`: no introduced issues.

## What the tests check

- `tests/review-saves-browser.test.ts`, real clicks and keys:
  - Leave, then Other, a note typed, and a click away saves Other with the
    note; typing ran nothing; leaving again with the same note runs
    nothing.
  - Other, a note typed, then Leave runs only Leave, on a finding with a
    fix and on one without; the note is dropped.
  - Other left with no note runs nothing and shows Leave, the saved
    choice, again.
  - A finding with no fix, and a question's answer, save when left.
  - Another tab, another worktree, and another round, each shown with no
    click, save what was typed.
  - A note over 20,000 characters is not run, and stays with the reason;
    a sync that brings another person's answer keeps the answer being
    typed, and its focus.
  - A press on the "Decision" label, inside the row but taking no focus,
    saves the note, as focus ends outside the row.
  - Tab from the answer to its Save runs nothing; Tab again, out of the
    field, saves it. A save Timber fails (the mock's
    `failReviewDecisions`) stays on the card with Retry and keeps the
    text; leaving again runs nothing more, and Retry saves it.
- `tests/review-tab-view.test.tsx`: text held makes quitting ask, the quit
  request saves it, the question says a decision is still being saved, and
  once it is saved the app quits by itself; a decision Timber did not save
  keeps the question, which says so; another round showing saves the text
  first.
- `tests/review-artifact-format.test.ts`: what leaving runs
  (`decisionOnLeave`), the count quitting asks about (saving, failed, and
  typed), and the quit question's review line after the files' line.

## Not tried

- macOS and Windows. `tests/review-saves-browser.test.ts` is listed in
  `WEBKIT_TESTS`, so CI's webkit job runs it on WebKitGTK; WebKitWebDriver
  is not installed here, so it was not run on WebKit locally. WebKitGTK
  focuses a clicked radio or button, so the guard for macOS WebKit, which
  does not, is not tested.
- Leaving the window for another app (no save) has no automated test, and
  `document.hasFocus()` is not checked in the Electrobun webview.
- The desktop build, and a real quit of the app.
- The full suite.
