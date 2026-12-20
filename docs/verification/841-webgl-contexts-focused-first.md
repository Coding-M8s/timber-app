# The focused pane gets a WebGL context first (issue 841)

Run on Linux x86_64 (Ubuntu 24.04, 18 threads) with Bun 1.4.5, Git 2.43.0,
Chrome 151.0.7922.137 (headless), and WebKitGTK 2.52.6 (MiniBrowser through
WebKitWebDriver, under Xvfb), on 2026-12-20.

## Checks

- `bun run test tests/webgl-lender.test.ts tests/webgl-contexts-browser.test.ts tests/terminal-view-parts.test.ts tests/tiling-parts.test.ts tests/webkit-tests.test.ts tests/theme.test.ts tests/terminal-panel-parts.test.ts tests/terminal-lent-browser.test.ts tests/workspace-tab-keyboard-browser.test.ts`:
  124 pass, 0 fail (Chrome).
- `bun run test tests/webgl-contexts-browser.test.ts`, 10 times in a row:
  4 pass, 0 fail each time. An earlier version of its loss test read the
  first frame after `loseContext()` and failed 3 of 13 runs in review,
  because the web view reports the loss in a later task; it now waits for
  the terminal to draw with elements.
- `bun scripts/test-webkit.ts tests/webgl-contexts-browser.test.ts`, 3 times:
  4 pass, 0 fail each time. A copy of the file that fails instead of skipping when the browser
  has no WebGL 2 also passed there, so WebKit really drew with WebGL.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues
  in 9 changed files (exit 0). Its one duplication, between
  `ChildTasks.tsx:126` and `TerminalPanel.tsx:711`, was there before.

## Letting a context go

A page that makes WebGL 2 canvases, run in both browsers:

- 4 kept, 8 made and lost with `WEBGL_lose_context` and removed, 8 more
  made. Chrome: none of the 4 kept was taken. WebKitGTK: all 4 were taken,
  also after waiting 3 seconds before making the 8. Without
  `WEBGL_lose_context`, both took all 4.
- WebKitGTK, 12 made, the 4 oldest lost, 8 more made: none of the 8 live
  older ones or the new ones was taken. 12 live, then 20 rounds of losing the
  oldest and making a new one: none of the 12 live was taken.
- So Chrome frees a lost context's place at once, and WebKitGTK counts it
  until it is collected but takes the oldest first, lost ones included.
  This is why the budget is 12 of 16.

## Before and after

A script outside the repository put the given number of terminals in a
5-column grid in the WebKitGTK test window (1300 by 900), each attached as a
pane attaches one, clicked in the oldest (pane 0, the one the web view takes
from first), waited 4.5 seconds, and then measured:

- Contexts: for each pane, whether its WebGL canvas holds a live context,
  holds a lost one, or the pane draws with elements.
- Typing: 200 single characters written to the focused terminal 20 to 60 ms
  apart (spread at random; a fixed spacing locked onto the frame clock and
  gave 2 or 17 ms by chance), each timed from the write until the animation
  frame after xterm parsed it. Idle, and with every other pane printing 200
  coloured lines a second.
- CPU: the browser's processes (MiniBrowser, its web, network and GPU
  processes) over 10 seconds, idle and streaming, as percent of one core.

`before` is `origin/main` (ea25609c); `after` is this branch. Two runs each,
one after the other on the same machine (load average 2 to 5 in the final
runs). WebGL under Xvfb draws in software, so the times and CPU are this
machine's, not a GPU's.

| Panes | Code | WebGL / lost / elements | Focused pane | Typing idle p50 / p95 ms | Typing streaming p50 / p95 ms | CPU idle | CPU streaming |
|---|---|---|---|---|---|---|---|
| 20 | before | 16 / 0 / 4 | elements | 9.0 / 17.0, 11.0 / 17.0 | 9.0 / 17.0, 9.0 / 16.0 | 2%, 2% | 34%, 43% |
| 20 | after | 12 / 0 / 8 | WebGL | 10.0 / 17.0, 10.0 / 17.0 | 9.0 / 16.0, 9.0 / 17.0 | 3%, 2% | 36%, 34% |
| 4 | before | 4 / 0 / 0 | WebGL | 9.0 / 17.0, 9.0 / 17.0 | 10.0 / 16.0, 10.0 / 16.0 | 2%, 3% | 16%, 23% |
| 4 | after | 4 / 0 / 0 | WebGL | 10.0 / 16.0, 8.0 / 17.0 | 9.0 / 16.0, 9.0 / 16.0 | 2%, 1% | 16%, 17% |

- At 20 panes, before, the web view took the contexts of the 4 oldest
  panes, the focused one among them, which then drew with elements. After,
  12 panes hold a context, the focused one first, and none was taken.
- Typing and CPU are the same before and after within these runs' spread,
  at 4 and at 20 panes. Panes not on screen were not part of these runs:
  they hold no context and draw nothing, before and after.

## Not tried

- A pane that becomes the focused one by a click on its tab strip or a chip
  is put first in line (`prefer` in `TerminalScreen`); no test drives that
  through the Workspace's panes, only the lender's ordering in
  tests/webgl-lender.test.ts.
- Focusing many panes in turn past the 12 faster than WebKit collects the
  contexts let go of: reasoned from the findings above (WebKit then takes
  a live one, which draws with elements), not run.

- The desktop app itself; the runs above use WebKitGTK's MiniBrowser over
  the mock engine, with the terminals placed by the test, not by the
  Workspace's panes.
- A real GPU: Xvfb has none.
- macOS, Windows, the full suite.
