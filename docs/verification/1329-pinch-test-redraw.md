# The pinch test waits for the redraw (issue 1329)

Cause: the test's timing. The phone keeps the place.

A pinch that changes the size wraps the lines anew: xterm is reset, which empties
its rows at once, and fills them in a later frame. The test waited for the size
to be kept in `localStorage` (set before the redraw, and already there on the
second pinch) and a few frames. A read of the top line in between found no line,
and `null - 225` matches the `Received: 225` seen in CI. The test now waits until
the rows were emptied and filled again. The within-1-line check is unchanged.

Run on Linux x86_64 with Bun 1.4.5, Git 2.43.0, and headless Chrome
151.0.7922.137:

- A temporary probe read the top line every frame after each pinch, on 300
  lines: empty rows and no top line for one frame, then the same line again (226
  to 226, and 225 to 224).
- The same probe, reading right after each paint, saw no empty rows in 12
  pinches. A review's probe saw none painted on 9000 lines either, in 2 pinches.
- `bun run test tests/phone-pinch-browser.test.ts`: 15 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues.

Under load, with 36 `yes` processes on 18 cores (load average about 64), each run
being `bun test --timeout=60000 <file> -t "up in the history a pinch"`:

- The test as it was: 50 of 50 runs passed. The CI failure did not show here.
- The test with the fix: 9 of 9 runs passed. The runs were stopped there, as the
  load was too much for the machine.

So the issue's 50 runs in a row on a loaded machine were not reached. Also not
tried: the whole file under load, a real phone, iOS or WebKit, macOS, Windows,
the full suite.
