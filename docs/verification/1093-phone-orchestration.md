# The phone's Orchestration row and board (issue 1093)

Run on Linux x64 with Bun 1.4.5 and Google Chrome, one worker:

- `bun run test tests/phone-orchestration.test.tsx
  tests/phone-workspace-reads.test.ts tests/phone-handlers.test.ts
  tests/phone-demo-engine.test.ts tests/phone-current-desktop.test.ts`: 131 pass, 0 fail.
- `bun run test tests/engine-drift.test.ts tests/phone-protocol.test.ts
  tests/phone-files-params.test.ts tests/desktop-requests.test.ts
  tests/store.test.ts`: 221 pass, 0 fail.
- `bun run test tests/engine-contract/bun.test.ts
  tests/engine-contract/mock.test.ts tests/phone-bridge.test.ts
  tests/phone-socket-engine.test.ts tests/phone-samples.test.ts`: 332 pass, 1 skip,
  0 fail.
- `bun run test tests/phone-orchestration-browser.test.ts`: 5 pass, 0 fail.
- `bun run test tests/webkit-tests.test.ts tests/phone-appearance.test.ts
  tests/phone-rows.test.tsx tests/phone-commit-screens.test.tsx
  tests/phone-badge-browser.test.ts`: 70 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: no introduced
  issues.

`tests/orchestration-board.test.tsx` fails 3 tests in a folder whose name
holds "orchestration-row", as this branch's does: they look for that text in
markup that holds the folder's path. With the path taken out they pass.

The browser test runs the page as it ships, paired through the real bridge with
a desktop that is the mock engine, upright at 390 by 844 and sideways at 844 by
390. It covers the switch, a reload, a fold, the desktop's own switch, a worker
that moves to Needs you with no refresh, Open and Back, the square cards, what
scrolls, the card kept through a turn, four agents followed at most, and a
connection made again. It also covers the board in the demo.

Not tried yet:

- A real phone. Turning it with the board open is not known to work: the
  home-screen app has been seen not to turn at all (issue 954).
- A desktop with real agents and a real queue.
- macOS, Windows, WebKit, and the full test suite, which CI runs.
