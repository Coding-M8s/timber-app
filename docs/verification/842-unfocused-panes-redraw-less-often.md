# Unfocused panes redraw less often (issue 842)

Run on Linux x86_64 (Intel Core Ultra 5 125H, 18 threads) with Bun 1.4.5, Git 2.43.0, Google Chrome
151.0.7922.137 (headless), and WebKitGTK 2.52.6 with webkit2gtk-driver 2.52.6 under `xvfb-run`.

## Measurement: typing delay with panes streaming beside it

`bun scripts/measure-pane-typing.ts` opens one worktree split into 1, 4, and 8 panes, each with its own mock
session. Every pane but the focused one gets 40 colored lines of about 100 characters, each followed by a spinner
line drawn over, every 16 ms. Then 60 presses are typed in the focused pane, 120 ms apart. A press's delay runs from
its key event to the second frame after its echo reached the window, a stand-in for when xterm drew it, which is
not read directly. The mock engine echoes at once, so the delay is
the window's own work only: no pseudo terminal or main process round trip is in it. This is a browser over the mock
engine, not the desktop app.

"Before" is the same branch with the `pace` option taken out of `createView` in `src/mainview/terminal-view.ts`,
which draws exactly as `main` does (`createShownDraws` without `pace` is unchanged), then put back.

Commands:

- `bun scripts/measure-pane-typing.ts`
- `env -u WAYLAND_DISPLAY TIMBER_APP_TEST_BROWSER=webkit xvfb-run -a bun scripts/measure-pane-typing.ts`

| Browser | Panes (streaming) | Before: median, p90, max | After (250 ms): median, p90, max |
| --- | --- | --- | --- |
| Chrome | 1 (0) | 11.1, 15.9, 18.7 ms | 11.7, 17.4, 43.8 ms |
| Chrome | 4 (3) | 51.6, 64.4, 88.7 ms | 17.8, 30.9, 32.7 ms |
| Chrome | 8 (7) | 63.3, 84.6, 113.3 ms | 17.0, 33.3, 53.6 ms |
| WebKitGTK | 1 (0) | 26.0, 32.0, 39.0 ms | 26.0, 32.0, 37.0 ms |
| WebKitGTK | 4 (3) | 26.0, 32.0, 70.0 ms | 25.0, 33.0, 40.0 ms |
| WebKitGTK | 8 (7) | 28.0, 32.0, 82.0 ms | 27.0, 33.0, 53.0 ms |

Choosing the rate, Chrome, with an earlier version of the script (the same flood, delay from the `input` event)
and `UNFOCUSED_DRAW_MILLISECONDS` set to each value in turn (median, p90):

| Rest | 4 panes | 8 panes |
| --- | --- | --- |
| 0 ms (draws as before) | 50.4, 72.4 ms | 56.4, 74.4 ms |
| 50 ms | 39.9, 55.8 ms | 22.5, 60.6 ms |
| 100 ms | 18.9, 40.9 ms | 23.3, 41.4 ms |
| 250 ms | 16.3, 30.0 ms | 23.2, 31.1 ms |
| 500 ms | 15.8, 31.7 ms | 16.1, 37.5 ms |

250 ms brings the p90 to within about 15 ms of a lone pane at both pane counts; 500 ms gains little more and makes
the other panes visibly choppier. The rate is 250 ms, four draws a second.

In WebKitGTK the median hardly moves: its typing delay with streaming panes was already near a lone pane's in this
setup, and only the worst presses improve (max 70 to 40 ms at 4 panes, 82 to 53 ms at 8). Chrome draws with
software WebGL here, which makes each draw dearer than on a real GPU.

## Checks

- `bun run test tests/unfocused-panes-browser.test.ts tests/phone-terminal-feed.test.ts tests/terminal-parse.test.ts tests/terminal-view-parts.test.ts tests/tiling-parts.test.ts tests/terminal-store.test.tsx tests/terminal-lent-browser.test.ts tests/copy-on-select-browser.test.ts tests/terminal-web-links-browser.test.ts` plus every browser test that holds panes (`grep -l "tiling-group\|data-pane" tests/*browser*.ts`: `jump-focus`, `session-chips-wrap`, and the phone tests `phone-bots`, `phone-changes`, `phone-chops`, `phone-colors`, `phone-conflicts`, `phone-diff`, `phone-field-size`, `phone-files`, `phone-files-search`, `phone-history`, `phone-live-changes`, `phone-places`, `phone-pull-request`, `phone-sideways`, `phone-workflows`): 308 pass, 0 fail, 26 files.
- `tests/unfocused-panes-browser.test.ts` with the `pace` option taken out of `createView` (drawing as `main` does): 0 pass, 3 fail, so it sees the pacing; put back, 3 pass.
- `bun scripts/test-webkit.ts tests/unfocused-panes-browser.test.ts`: 3 pass, 0 fail. It is listed in
  `NOT_ON_WEBKIT_YET` as `NOT_STEADY_IN_CI` (`tests/support/webkit-tests.ts`), as other focus tests are.
- `bun run test tests/webkit-tests.test.ts`: 2 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no introduced issues in the changed files.

The draw-rate rule is covered by "a terminal in a pane that is not focused (issue 842)" in
`tests/terminal-parse.test.ts`: a part after a rest drawn at once, parts during a rest held and drawn in one part,
acknowledged only once drawn, the focused pane drawing every part with no rest, focusing drawing what is held at
once, taking the terminal off screen drawing it first, a part that starts afresh or asks a question drawn at once,
stop dropping what is held, and no pacing without `pace`. The same file checks `asksTerminal` against
`muteReplies`, so both agree on what a question is. `tests/unfocused-panes-browser.test.ts` checks the wiring in a
browser with two panes: the focused pane keeps up with a session printing every 40 ms, the other falls behind
between draws and catches up, a pane that is not focused keeps up while the keyboard is in its terminal, and
clicking a pane moves the full rate to it.

Needs you, the chip marks, and the status sounds do not go through xterm: the main process reads agent status from
the output, and the store hears every part through `watchTerminal` before any drawing (`terminalOutput` in
`src/mainview/store/terminal-sessions.ts`). The app has no xterm bell handler. Pacing changes only when xterm draws,
so these update at once in a pane that is not focused, as before.

Not tried: the desktop app, macOS, Windows, a real agent and pseudo terminal (the mock echoes at once), the full
suite. After this lands, check again whether typing lags in the desktop app while another session floods output, as
the issue asks.
