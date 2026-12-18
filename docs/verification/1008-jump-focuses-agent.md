# Jumping to an agent puts the keyboard in its terminal (issue 1008)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, and headless Google Chrome
151.0.7922.137, over the mock engine.

## What was found

A browser probe started each jump with the keyboard in another worktree's
terminal, on the sidebar, in another pane, or on the Pull request tab. Before
the change, two paths failed:

- The palette's agent entry, "Show the next working agent", and "Show the
  next session that needs you", when the agent's terminal was already on
  screen: the terminal took the wish while the palette, a modal dialog, held
  the keyboard, so its focus did nothing, and the keyboard ended on the page
  once the palette closed.
- A sleeping agent's mark on a sidebar row, clicked from the Pull request
  tab: the chip was chosen but neither started nor shown.

The other paths already worked and are now covered by tests: a desktop
notification, the working agents menu (Enter and click), Ctrl+Shift+M and
Ctrl+Shift+J, the palette from another worktree, an agent's mark on the
sidebar, an arena tile's Open (click and Enter) and screen, a sleeping chip
from the Workspace tab, and several panes.

## Commands

- `bun run test tests/jump-focus-browser.test.ts`: 11 pass, 0 fail.
- `bun run test tests/focus-return-browser.test.ts`: 11 pass, 0 fail. Its new
  palette test failed (0 pass, 1 fail) with the change to
  `src/mainview/components/TerminalPanel.tsx` taken out, and passed with it.
- `bun run test tests/session-restore.test.tsx -t revealing`: 2 pass, 0 fail.
- `bun run test tests/terminal-focus.test.ts`: 7 pass, 0 fail.
- `bun run test` with the test files that use `revealSession`,
  `showSession`, `terminal-focus`, `RepositorySection`, or the dialogs'
  focus return, plus the browser tests above, `tests/agent-marks-browser.test.ts`,
  `tests/sleeping-row-marks.test.tsx`, and `tests/sleeping-chip-window.test.tsx`
  (34 files): 657 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: pass, nothing
  introduced.

## Not tried

- The desktop app (WebKitGTK on Linux): the palette jump with the agent
  already on screen, and a notification clicked over a dialog, rely on the
  dialog's `close` event, checked only in Chrome.
- Windows, macOS, WebKit browser tests, and the full suite.

## After the review

A terminal that takes the keyboard only because it was free no longer keeps
a wish under a dialog, the dialog is looked for with `dialog:modal`, and
revealing a chip that stays asleep asks for no keyboard.

- `bun run test tests/jump-focus-browser.test.ts tests/focus-return-browser.test.ts tests/working-agents-browser.test.ts tests/terminal-focus.test.ts tests/session-restore.test.tsx tests/agent-marks-browser.test.ts tests/sleeping-chip-window.test.tsx tests/app-shell.test.tsx tests/waiting.test.tsx tests/working-agents.test.tsx tests/agent-status.test.tsx`: 197 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: exit 0.
- `bunx --no-install fallow audit --base origin/main`: exit 0.
- Not tried: a terminal mounting under a dialog with no wish has no browser
  test of its own.

## After CI

CI's test jobs failed `tests/webkit-tests.test.ts`: the new
`tests/jump-focus-browser.test.ts` was in neither WebKit list. It is now in
`NOT_ON_WEBKIT_YET`, as the other focus tests are. Running it on WebKit
here failed to start: "TIMBER_APP_TEST_BROWSER is webkit, but
WebKitWebDriver or WebKitGTK's MiniBrowser is not installed".

- `bun test tests/webkit-tests.test.ts`: 2 pass, 0 fail.

CI's fallow job, with measured coverage, then found `keyboardOnShow` and the
terminal's drawing effect in `TerminalPanel.tsx` over the CRAP limit (30.0,
untested by unit tests). The free-keyboard check moved to `keyboardIsFree`
in `terminal-panel-parts.ts`, with a unit test, and the choice on showing to
`focusOnShow`.

- `bun test tests/terminal-panel-parts.test.ts`: 23 pass, 0 fail.
- `bun run test tests/jump-focus-browser.test.ts tests/focus-return-browser.test.ts tests/working-agents-browser.test.ts tests/workspace-tab-keyboard-browser.test.ts tests/session-chips-wrap-browser.test.ts`: 48 pass, 0 fail.
- `bun run typecheck`: no errors.
