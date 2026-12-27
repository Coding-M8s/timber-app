# 0003: Run the browser tests in WebKitGTK as well as Chrome?

Status: decided, yes, through WebKitWebDriver (issue 930). A spike on
2026-12-16 on Linux x64 (Pop!_OS 24.04) with WebKitGTK 2.52.6, the
webkit2gtk-driver package of the same version, and Xvfb 21.1.12.

## The question

`electrobun.config.ts` sets `bundleCEF: false`, so on Linux the app draws in
the system web view, WebKitGTK. Every browser test ran in Chrome, over
Chrome's debugging protocol, which WebKitGTK does not speak. Issues 889 and
902 were pointer and wheel faults seen only in the installed app. Which way
of driving WebKitGTK can run the existing tests?

## The three ways

**WebKitWebDriver.** The webkit2gtk-driver package's W3C WebDriver server.
It starts WebKitGTK's MiniBrowser in automation mode (`--automation`) and
drives it. Tried in the spike: script, sync and async; setting the window's
size; wheel actions (`scroll` at a point), which scrolled the box under the
point; pointer actions with the button held across calls, so a drag can be
split as the tests split it, and two quick presses counted as a double
click; keys with Ctrl and Shift held; `computedlabel` for an element's accessible name; and
screenshots. Its input goes into the web view as GTK events, through the
same WebKitGTK library and version the app loads. MiniBrowser is not the
app's window, though: Electrobun makes its own GTK window and web view, and
may set it up differently.

**The remote inspector.** `WEBKIT_INSPECTOR_HTTP_SERVER` makes WebKitGTK
serve Web Inspector's protocol. Runtime.evaluate and Page.snapshotRect
answered through Target.sendMessageToTarget, but Input.dispatchMouseEvent
answered "'Input' domain was not found": upstream WebKit's protocol has no
way to send input (Playwright patches WebKit to add one). The tests act out
clicks, drags, keys, and wheels, so this cannot run them.

**The app itself, through the desktop test's launcher (issue 926).** The
real window, with Electrobun's own web view. But the window shows the app
over the real engine, not the test pages over the mock engine that the
browser tests use; its test control channel (`src/bun/test-control.ts`) on
purpose runs only a fixed list of clicks and evaluates no script; and real
input would need a tool such as xdotool on the X display. Running the
browser tests there would mean the app loading test pages and running a
test's scripts in a dev build: production code that exists for tests, for
more than a hundred tests.

## Decision

WebKitWebDriver. It runs the existing tests nearly as they are, with real
input, in the engine and version the app ships on. The app's own window
stays the desktop test's: for what only that window shows, a desktop test is
the place, one at a time.

- `tests/support/browser.ts` has one `BrowserDriver` interface, with a
  Chrome driver over the debugging protocol in that file and a WebKit driver
  in `tests/support/webkit-driver.ts`. `TIMBER_APP_TEST_BROWSER=webkit`
  picks WebKit; chosen but not installed, a test fails instead of skipping.
- `tests/support/webkit-tests.ts` lists the browser tests that run on
  WebKit in CI, the tests of the wheel, of the window that never scrolls, and
  of the tests' own wait, and each other one with why not. `tests/webkit-tests.test.ts`
  checks that every browser test is on one of the two lists.
- `bun run test:webkit` (`scripts/test-webkit.ts`) runs the listed files on
  WebKit under xvfb, one at a time, or the files it is given. The `webkit`
  job in CI runs it on two ubuntu-24.04 runners, the files split between them,
  and `check` needs both.
- The phone page's tests stay on Chrome: they emulate a phone through
  Chrome's protocol, and the phone runs Safari, not WebKitGTK.

## What the spike found

- **WebKit scrolls on its own thread.** A wheel's scroll shows in the page
  a frame later; Chrome has it when the call returns. The WebKit driver waits
  two frames after each wheel.
- **WebKitWebDriver 2.52 replays a wheel.** Each scroll action on the same
  wheel source first sent the source's last delta back negated: two turns of
  100 down scrolled 100 down, then 100 up and 100 down. Each turn now has a
  source of its own.
- **Typing.** WebKit has nothing like Chrome's Input.insertText, and
  `document.execCommand("insertText")` left a text box scrolled where it
  was, where typing scrolls it to the line typed. The WebKit driver types
  key by key.
- **The overlay scroll bar takes the pointer.** WebKitGTK's overlay scroll
  bar of the sidebar's list takes no width, but takes the pointer over the
  right 14 to 20 pixels of the list. The middle of a repository's or group's
  More button is under it, so a click there goes to the list and opens no
  menu. Chrome's scroll bar does not cover the button. This is likely in the
  installed app too, as it uses the same library, but it has not been
  checked there: a follow-up.
- **Not reproduced: issue 889's latching.** With `routeWheels` turned off,
  the same two Settings tests failed on WebKit as on Chrome, and the test
  of a wheel still turning as Settings opens passed on both. Neither shows
  the engine holding a wheel to the sidebar. Bug 889 was seen on Wayland;
  this runs on X11 (Xvfb), with WebDriver's events, not a mouse's. So the
  check by hand in docs/decision-wheel-routing.md stays.
- **MiniBrowser's window is never narrower than 447 pixels** of page, so a
  test that lays the page out narrower does not run on WebKit.

## What it costs

- One more CI job: apt packages, Timber, and the listed files one at a
  time, as the WebKit windows share one display and its keyboard focus.
  Four at once failed 12 focus and drag tests that pass one at a time.
- Not every test that passes on WebKit here runs in CI. At first 99 files
  were listed, in four CI shards (18 minutes here one at a time). In four
  CI runs a different test of focus or of a drag failed each time
  (review-gutter, issue-moves, repository-groups' Tab order), each passing
  on the next run and here. So CI runs only the 17 files of the wheel and
  of the window that never scrolls, none of which failed there; the others
  are in `NOT_ON_WEBKIT_YET` as not steady in CI yet.
- A test that passes on Chrome can fail on WebKit for a reason that is
  WebKit's and not the app's. Such a test leaves the list with its reason.
- MiniBrowser under Xvfb is not the installed app on Wayland. A pass there
  does not verify Linux (AGENTS.md: no platform is verified yet).

## Left for later

- The tests listed in `NOT_ON_WEBKIT_YET` other than the phone's and the
  screenshot tests: each reason is what the spike saw, and several say "not
  looked into". Why focus and drag tests are not steady on CI's runner comes
  first: then the 79 that pass here can join the CI run.
- The More button under the overlay scroll bar, in the installed app.
- The wheel's latching and the pointer faults of issues 889 and 902 in the
  desktop window, through the desktop test's launcher.
