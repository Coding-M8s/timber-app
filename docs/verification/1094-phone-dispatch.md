# Dispatch from the phone (issue 1094)

Run on Linux x64 with Bun 1.4.5 and Google Chrome, one worker (`--parallel=1`):

- `bun run test tests/phone-dispatch.test.tsx tests/phone-orchestration.test.tsx
  tests/dispatch-dialog.test.tsx`: 57 pass, 0 fail.
- `bun run test tests/phone-demo-engine.test.ts tests/phone-orchestration.test.tsx`:
  48 pass, 0 fail.
- `bun run test tests/engine-drift.test.ts tests/phone-protocol.test.ts
  tests/desktop-requests.test.ts tests/phone-dispatch.test.tsx
  tests/phone-dispatch-rules.test.ts`: 122 pass, 0 fail.
- `bun run test tests/engine-contract/bun.test.ts tests/phone-bridge.test.ts
  tests/phone-socket-engine.test.ts tests/phone-handlers.test.ts
  tests/phone-dispatch-rules.test.ts`: 327 pass, 1 fail, a list of the requests
  that write which lacked the two new ones. With them in it, `bun run test
  tests/phone-bridge.test.ts tests/phone-files-params.test.ts
  tests/webkit-tests.test.ts tests/phone-appearance.test.ts
  tests/phone-rows.test.tsx`: 228 pass, 0 fail.
- `bun run test tests/engine-contract/mock.test.ts tests/phone-issues.test.ts
  tests/phone-samples.test.ts tests/theme.test.ts
  tests/phone-write-params.test.ts`: 104 pass, 1 skip, 0 fail.
- `bun run test tests/phone-dispatch-browser.test.ts`: 4 pass, 0 fail.
- `bun run test tests/phone-orchestration-browser.test.ts`: 5 pass, 0 fail.
- `bun run test tests/phone-field-size-browser.test.ts`: 15 pass, 0 fail.
- `bun run test tests/phone-screens-browser.test.ts`: 16 pass, 0 fail.
- `bun run test tests/phone-actions-browser.test.ts`: 34 pass, 0 fail.
- `bun run test tests/phone-commit-browser.test.ts`: 5 pass, 0 fail.
- `bun run test tests/dispatch-dialog-browser.test.ts`: 4 pass, 0 fail.
- After the review, which asked that a phone removed or a switch turned off
  while the desktop reads its lists starts nothing: `bun run test
  tests/phone-bridge.test.ts tests/phone-dispatch-rules.test.ts
  tests/engine-drift.test.ts tests/phone-handlers.test.ts
  tests/engine-contract/bun.test.ts`: 374 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: passes, with no
  introduced issues.

The browser test runs the page as it ships, paired through the real bridge with
a desktop that is the mock engine behind the phone's own Dispatch rules. Three
issues with two workers at once: the commands shown are the ones the desktop
ran, each with `--assign`, and Start now and Remove change its queue. The same
issue dispatched by the desktop as well makes no second worktree. The connection
is dropped after the desktop took a Dispatch and before its answer: the board
says that the result is not known, one request was sent, and the worker shows
once the phone is connected again. The demo is measured at 390 by 844 and 844 by
390: everything to tap is at least 44px and the page does not scroll.

The engine contract suite asks the real handlers for a phone only what they
refuse, since its repository has no tracker to list an issue from.

Not tried yet:

- A real phone: its own pickers, a long list of issues scrolled over the
  buttons at the foot with the phone's safe areas, turning it with issues
  ticked, and locking it or losing Wi-Fi right after Dispatch.
- A desktop with a real tracker and real agents, so a real assignment.
- macOS, Windows, WebKit, and the full test suite, which CI runs.
