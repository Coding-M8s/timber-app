# The WebGL canvas at its device size at fractional scales (issue 1350)

Run on Pop!_OS 24.04 x64 with Bun 1.4.5, WebKitGTK 2.52.6, Google Chrome, and
xterm.js 6.0.0 with addon-webgl 0.19.0.

## Tests

- `bun run test:webkit tests/terminal-canvas-size-browser.test.ts` before the
  fix: 2 pass, 3 fail (canvases shown 0.25 and 0.5 device pixels off). The
  scale check and the double click pass without it; the double click guards
  against a regression.
- `bun run test:webkit tests/terminal-canvas-size-browser.test.ts
  tests/webgl-contexts-browser.test.ts` with the fix: 9 pass, 0 fail.
- `bun run test tests/webgl-canvas-size.test.ts
  tests/webgl-contexts-browser.test.ts
  tests/terminal-canvas-size-browser.test.ts tests/webkit-tests.test.ts
  tests/webgl-lender.test.ts tests/terminal-widths-browser.test.ts
  tests/terminal-find-browser.test.ts tests/terminal-web-links-browser.test.ts
  tests/copy-on-select-browser.test.ts`: 77 pass, 7 skip, 0 fail. The new
  browser test's 5 are among the skips: on Chrome it is not run.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: no issues.
- `bunx --no-install fallow audit --base origin/main`: no issues.

## The built app

Development builds of `main` (e9b2fa14) and of this branch
(`bunx electrobun build --env=dev`), started by scratch scripts over
`tests/support/desktop-app.ts` under `xvfb-run`, with the scale set by
`GDK_DPI_SCALE`. The terminal was filled with a checkerboard of two flat greys
(55 and 68), printed again before each capture (`import -window root`), and
the greys between the two, which only resampling makes, were counted per
thousand pixels of the pane. The pane's size changed with the X screen's.

| Scale | Screen | `main` | This branch |
| --- | --- | --- | --- |
| 125% | 1280x800 | 37.21 | 0.00 |
| 125% | 1281x803 | 36.16 | 0.00 |
| 125% | 1300x811 | 0.00 | 0.00 |
| 125% | 1333x857 | 0.00 | 0.00 |
| 125% | 1366x768 | 35.90 | 0.00 |
| 150% | 1280x800 | 29.13 | 0.00 |
| 150% | 1281x803 | 29.13 | 0.00 |
| 150% | 1300x811 | 0.00 | 0.00 |
| 150% | 1333x857 | 0.01 | 0.01 |
| 150% | 1366x768 | 0.00 | 0.00 |
| 160% | 1280x800, 1281x803, 1300x811, 1333x857 | 0.00 | 0.00 |
| 160% | 1366x768 | 28.37 | 0.00 |
| 175% | 1280x800, 1281x803, 1300x811 | 25.74 | 0.00 |
| 175% | 1333x857 | 25.72 | 0.00 |
| 175% | 1366x768 | 0.00 | 0.00 |

Captures of both builds at 150% (screen 1280x800), of text and of the
checkerboard, are on the pull request.

The few grey pixels left (1 or 2 in the pane, 0.01 at most) are there on both.

- 100% (1920x1200): the pane's pixels are the same on both, none differing.
- 200% (2600x1700, with a saved window of 2560x1640 and of 2546x1626, as the
  usual window is too narrow there to show a terminal): the rows 500 to 1600
  pixels down, the terminal among them, are the same on both, none differing.
- App zoom changed with a terminal open, by Ctrl+= to 150% and Ctrl+0 back,
  at a pane size blurred on `main` (screen 1150x700): at 150%, 27.78 on `main`
  and 0.00 here; back at 100%, no blur on either.
- Text size changed in Settings to 15, 16, and 17 at 150%: 0.00. (`main` was
  not blurred at these sizes either; the WebKit test covers a size that is.)
- At 150%, on this branch: the underline of a hovered link spans the link;
  find's highlights sit on the three words found; a double click selected the
  word and copy on select put it on the X clipboard; with mouse reporting on,
  a click 1 device pixel inside each corner of a marked cell reported that
  cell, and 2 device pixels outside each side reported the cell beside it.

## Not tried

- A switch between elements and WebGL in the built app (the WebKit test does
  it).
- A change of the display's own scale while the app runs, a real display or
  GPU (all of this is Xvfb), macOS, Windows, and the full test suite.
- Monitors at different scales, which soften the whole window and are not this
  issue.

## Left as it is

At 200% an odd number of device pixels would still be rounded by xterm.js to a
whole CSS pixel and resampled by half a CSS pixel. The issue asks that nothing
change at 100% and 200%, so whole scales are left alone.
