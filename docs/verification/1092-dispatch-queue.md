# Workers at once, and the queue (issue 1092)

Run on Linux x64 with Bun 1.4.5 and Google Chrome, one worker:

- `bun run test tests/dispatch-queue.test.ts tests/dispatch-runner.test.ts
  tests/dispatched-workers.test.ts tests/worker-groups.test.ts
  tests/orchestration-board.test.tsx`: 88 pass, 0 fail.
- `bun run test tests/dispatch-dialog.test.tsx`: 22 pass, 0 fail.
- `bun run test tests/engine-contract/bun.test.ts
  tests/engine-contract/mock.test.ts tests/dispatch-dialog-browser.test.ts`
  (with two files above): these three passed, 1 skipped.
- `bun run test tests/dispatch-queue.test.ts tests/engine-core.test.ts
  tests/engine-drift.test.ts tests/desktop-requests.test.ts
  tests/store.test.ts`: 239 pass, 0 fail.
- `bun run test tests/settings.test.ts tests/desktop-stylesheets.test.ts
  tests/button-look.test.ts tests/engine-events.test.ts
  tests/orchestration-board-browser.test.ts`: 31 pass, 0 fail.
- `bun run typecheck` and `bun run typecheck:desktop`: no errors.
- `bun run check:fallow:quick`: no issues found.
- `bunx --no-install fallow audit --base origin/main`: warnings only.

After the review's fixes (a quit during setup or `timber new`, a listing
that ends beside the app's own `timber new`, and the switch turned off after
Start now):

- `bun run test tests/dispatch-queue.test.ts tests/dispatch-runner.test.ts
  tests/dispatched-workers.test.ts tests/dispatch-dialog.test.tsx
  tests/engine-contract/mock.test.ts`: 126 pass, 1 skip, 0 fail.
- `bun run typecheck`: no errors.

Seen in Chrome over the mock engine, in screenshots: the board with one
worker and two queued lines, one that waits for a blocker, and the dialog
with ticked, blocked, and left out issues and Workers at once.

The queue's tests hear events and wait on no real time. They cover the
limit, places, blockers, Start now, Remove, a restart, a quit, the switch,
and a second running copy of the app, over recorded parts.

Not tried yet:

- A queue with a real tracker, real agents, and the desktop app itself,
  quit and opened again.
- macOS, Windows, and the full test suite, which CI runs.
