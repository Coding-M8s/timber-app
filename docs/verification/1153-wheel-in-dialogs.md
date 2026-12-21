# The engine scrolls a dialog's panels (issue 1153)

The report: in Settings > Agents, after scrolling, a toggle takes a click only
below where it is drawn.

**Not reproduced.** The cause is suspected, not confirmed: the window scrolled
every panel in a dialog with `scrollBy`, which made WebKitGTK draw a panel
away from where the pointer acted in issues 902 and 948. The person who
reported it chose to have the change made and to check it afterwards.

Run on Pop!_OS 24.04 x86_64 (a COSMIC Wayland session, Intel graphics) with
Bun 1.4.5 and WebKitGTK 2.52.6.

## Tried before the change, none showing the fault

XTEST sends wheel notches only, so no touchpad scrolling was tried.

- The mock engine in WebKitGTK's MiniBrowser under Xvfb: 60 random turns of a
  real wheel, the toggles in a screenshot of the X display compared with
  their boxes in the layout. The sticky Save bar allowed for, they matched.
- The development build of the app under Xvfb, in a sandboxed home: a scroll
  and a click on a toggle by hand, then 8 random turns, each followed by a
  click. Every click flipped its toggle.
- The same build in a nested Xwayland window, with the web process using the
  GPU: 45 random turns, each followed by a click on a toggle. No misses.
- The mock engine in MiniBrowser at 1280 by 730, 1000 by 520, and 760 by 600:
  at every seventh pixel of scroll, `elementFromPoint` at each toggle's middle
  named the toggle. Nothing covers one.

## After the change

- `bun run test tests/wheel-routing.test.ts tests/wheel-routing-browser.test.ts`
  (headless Chrome): 47 pass, 0 fail.
- `bun run test:webkit tests/wheel-routing-browser.test.ts`: 10 pass, 0 fail.
- With the number field guard taken out, its browser test fails: the event is
  left to the engine.
- `bun run test tests/guard-app-files.test.ts tests/review-tab-browser.test.ts
  tests/sidebar-pointer-browser.test.ts tests/webkit-tests.test.ts`, with the
  two wheel files above: 74 pass, 0 fail.
- `bun run typecheck`: no errors.
- `bun run check:fallow:quick`: "No issues found".
- `bunx --no-install fallow audit --base origin/main`: exit 0, "No issues in 9
  changed files".

## Not checked

- By hand in the desktop window, which the issue asks for. To do, with a
  touchpad and with a mouse: scroll Settings > Agents down and up and click
  toggles where they are drawn; keep scrolling the sidebar while opening
  Settings with the keyboard, and see that the sidebar stops.
- macOS, Windows, and the installed build.
- The full test suite.
