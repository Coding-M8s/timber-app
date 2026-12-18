# Phone: a plus button to start a terminal, an agent, or a typed command (issue 950)

Run on Linux x64 with Bun 1.4.5, Git 2.43.0, Timber 0.5.3, and Fallow 3.51.0.
The browser tests ran in headless Chrome at a phone's size.

- `bun run test tests/open-request.test.ts tests/phone-action-params.test.ts tests/phone-bridge.test.ts tests/phone-handlers.test.ts tests/phone-protocol.test.ts tests/phone-demo-engine.test.ts tests/phone-action-plan.test.ts tests/phone-action-screens.test.tsx tests/phone-actions-browser.test.ts tests/phone-terminal-browser.test.ts tests/phone-sideways-browser.test.ts tests/phone-field-size-browser.test.ts tests/phone-page-browser.test.ts tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/mock-terminals.test.ts tests/terminals.test.ts tests/store.test.ts tests/phone-socket-engine.test.ts tests/phone-writes.test.ts tests/phone-screens-browser.test.ts tests/phone-new-worktree-browser.test.ts tests/phone-new-worktree-sources-browser.test.ts tests/phone-live-changes-browser.test.ts`:
  831 pass, 0 fail, across 24 files.
- `bun test tests/engine-contract/bun.test.ts -t "issue 950"`: 2 pass. The
  main process's cases ran on a real repository with the installed Timber,
  not skipped.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: exit 0, "No introduced
  issues in 43 changed files". No suppression was added.
- No U+2014 in the diff or in the new files.

What the tests check: the plus and the start sheet's rows, icons, and sizes;
a typed command opening a terminal named after it with its field focused; a
multiplexer's row; the large plus in the middle of an empty tab with the page
not scrolling; Run setup apart, its terminal not focused; what did not start
said in the sheet with the command kept; the back gesture closing the sheet,
and refused while a start runs; the sheet clear of the notch sideways; the
field at 16px; bad shapes of `openTerminal` refused before any handler; a
removed phone refused `openTerminal` with a command or a multiplexer and
`listSessionStarts`; and `command` and `listSessionStarts` on both engines.

Not tried: a real phone (iPhone or Android), so the iPhone keyboard after the
focus, smart punctuation in the command field, and the gesture timing were not
checked; a real alias in a real login setup (the command goes through the
existing command chop path, which its own tests cover); Windows, macOS; the
full suite.

## After rebasing onto issue 817 (5b8b94da)

The rebase conflicted in docs/architecture.md, src/bun/engine-core.ts,
src/phone/screens/WorktreeScreen.tsx, tests/engine-contract/engines.ts, and
tests/support/phone.ts; each kept both sides. The audit then counted one more
hook in `WorktreeScreen` (cognitive 16), so `useOpenSession` and the focused
session moved into one hook, `useShownSession`.

- `bun run typecheck`: no errors.
- `bun run test tests/engine-contract/bun.test.ts tests/engine-contract/mock.test.ts tests/phone-actions-browser.test.ts tests/phone-terminal-browser.test.ts tests/phone-handlers.test.ts tests/phone-bridge.test.ts tests/phone-protocol.test.ts`: 279 pass, 0 fail.
- `bun run test tests/phone-actions-browser.test.ts tests/phone-terminal-browser.test.ts tests/phone-screens-browser.test.ts tests/phone-sideways-browser.test.ts`, after the hook change: 108 pass, 0 fail.
- `bunx --no-install fallow audit --base origin/main`: exit 0, no introduced issues.
- `bun run check:fallow:quick`: no issues.
